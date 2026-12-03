/**
 * GET /api/publico/comprobantes/[token]/pdf — PDF A4 de un comprobante a partir
 * del link para compartir (SPEC-COMP-002, R1, R3, R5).
 *
 * Es pública: no usa sesión. El comercio sale del link (R1), el límite por IP
 * va primero (R5) y un link inexistente, anulado o de un comprobante dado de
 * baja responde el mismo 404 genérico (R3). Las aperturas las cuenta la página,
 * no esta ruta (R6).
 */
import { NextResponse, type NextRequest } from "next/server";
import { handleError } from "@/lib/errors/handler";
import { AppErrorClass } from "@/lib/errors/types";
import {
  LIMITES_PUBLICO,
  aplicarLimites,
  ipDelCliente,
} from "@/lib/rateLimit";
import { buscarEnlacePorToken } from "@/lib/comprobantes/enlaces";
import {
  armarRepresentacion,
  type RepresentacionComprobante,
} from "@/lib/comprobantes/representacion";
import { generarPdfComprobante } from "@/lib/comprobantes/pdf/generarPdf";

// @react-pdf/renderer y sharp necesitan Node
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mismo mensaje para cualquier link que no se pueda usar (R3). */
const MENSAJE_NO_DISPONIBLE = "Este link no está disponible";

/** 404 genérico: igual para inexistente, anulado o dado de baja (R3). */
function respuestaNoDisponible() {
  return NextResponse.json(
    { error: MENSAJE_NO_DISPONIBLE },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

/** "NOTA DE CRÉDITO" → "Nota-de-Credito": sin tildes ni espacios. */
function nombreDelTipo(tipo: string): string {
  const limpio = tipo
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // Cada palabra con mayúscula inicial, menos "de"
  return limpio
    .split("-")
    .map((w, i) => (i > 0 && w === "de" ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("-");
}

/**
 * Nombre del archivo: `Factura-B-0001-00000123.pdf`, `Presupuesto-00000078.pdf`.
 * Solo letras, números y guiones, así va sin comillas escapadas en el header.
 */
function nombreArchivoPdf(
  r: Pick<RepresentacionComprobante, "tipo" | "letra" | "numeroCompleto">,
): string {
  const partes = [nombreDelTipo(r.tipo), r.letra, r.numeroCompleto].filter(
    (p): p is string => !!p,
  );
  return `${partes.join("-")}.pdf`;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const limitado = await aplicarLimites([
      { regla: LIMITES_PUBLICO.comprobante, valor: ipDelCliente(req) },
    ]);
    if (limitado) return limitado;

    const { token } = await params;
    const enlace = await buscarEnlacePorToken(token);
    if (!enlace) return respuestaNoDisponible();

    // El comercio es el del link, nunca otro (R1)
    let representacion: RepresentacionComprobante;
    try {
      representacion = await armarRepresentacion(
        enlace.comprobanteId,
        enlace.tenantId,
      );
    } catch (error) {
      // Un comprobante que ya no se puede representar tampoco se distingue (R3)
      if (error instanceof AppErrorClass && error.statusCode === 404) {
        return respuestaNoDisponible();
      }
      throw error;
    }
    const pdf = await generarPdfComprobante(representacion);

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": `attachment; filename="${nombreArchivoPdf(representacion)}"`,
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
