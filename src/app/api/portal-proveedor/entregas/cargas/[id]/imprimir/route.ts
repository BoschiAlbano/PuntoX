/**
 * GET /api/portal-proveedor/entregas/cargas/[id]/imprimir (SPEC-PROV-008, T10, D4 y PD11):
 * la hoja de carga para imprimir: PDF en A4 o página HTML de ticket de 80 mm (como el ticket de
 * comprobantes: se imprime desde el navegador, porque la tira no tiene alto fijo).
 *
 * Query: `formato=a4|ticket` (por defecto a4) y `orden=rubro|ubicacion` (por defecto rubro; ordena
 * el total por artículo). El comercio sale de la sesión: una carga de otro comercio responde 404 (R8).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { datosHojaDeCarga } from "@/lib/entregas/hoja";
import { generarPdfHoja } from "@/lib/entregas/pdf/generarPdfHoja";
import { htmlTicketHoja } from "@/lib/entregas/pdf/htmlTicketHoja";
import { nombreArchivoHoja } from "@/lib/entregas/pdf/textos";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";

// @react-pdf/renderer necesita Node
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  formato: z.enum(["a4", "ticket"]).default("a4"),
  orden: z.enum(["rubro", "ubicacion"]).default("rubro"),
});

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });

    const { id } = await params;
    if (!/^\d+$/.test(id)) throw createError.notFound("Carga no encontrada");

    // Los parámetros vacíos cuentan como no enviados
    const { formato, orden } = querySchema.parse(
      Object.fromEntries([...req.nextUrl.searchParams].filter(([, valor]) => valor.trim() !== "")),
    );

    const datos = await datosHojaDeCarga(prisma, { tenantId, repartoId: BigInt(id), orden });

    if (formato === "ticket") {
      return new NextResponse(htmlTicketHoja(datos), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "private, no-store",
        },
      });
    }

    const pdf = await generarPdfHoja(datos);

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": `inline; filename="${nombreArchivoHoja(datos.carga.numero)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
