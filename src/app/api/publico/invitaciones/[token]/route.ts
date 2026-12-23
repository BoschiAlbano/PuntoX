/**
 * GET /api/publico/invitaciones/[token] — datos mínimos de una invitación para
 * la página pública `/invitacion/[token]` (SPEC-PROV-003, D5, R9).
 *
 * Es pública: no usa sesión y el límite por IP va primero. Responde siempre 200
 * con exactamente `{ proveedor: { nombre, logo } | null, vigente }`:
 * - token inexistente (o proveedor que ya no es válido): `{ proveedor: null, vigente: false }`,
 *   sin distinguir un caso de otro;
 * - existe pero está usada, revocada o vencida: `{ proveedor, vigente: false }`.
 * Nunca devuelve nada del cliente invitado.
 */
import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { LIMITES_PUBLICO, aplicarLimites, ipDelCliente } from "@/lib/rateLimit";
import { esValida } from "@/lib/vinculos/invitacion";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Los tokens miden 22 caracteres: uno mucho más largo no puede existir. */
const LARGO_MAXIMO_TOKEN = 64;

const CABECERAS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Mismo cuerpo para cualquier token que no se reconozca. */
const respuestaDesconocida = () =>
  NextResponse.json({ proveedor: null, vigente: false }, { headers: CABECERAS });

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const limitado = await aplicarLimites([
      { regla: LIMITES_PUBLICO.invitacion, valor: ipDelCliente(req) },
    ]);
    if (limitado) return limitado;

    const { token } = await params;
    if (!token || token.length > LARGO_MAXIMO_TOKEN) return respuestaDesconocida();

    const invitacion = await prisma.invitacionVinculo.findUnique({
      where: { Token: token },
      select: { ProveedorTenantId: true, UsadaEn: true, Revocada: true, VenceEn: true },
    });
    if (!invitacion) return respuestaDesconocida();

    // Solo nombre y logo del proveedor (R9); null si ya no es un proveedor activo
    const proveedor = await nombrePublicoProveedor(prisma, invitacion.ProveedorTenantId);
    if (!proveedor) return respuestaDesconocida();

    return NextResponse.json(
      { proveedor, vigente: esValida(invitacion, new Date()) },
      { headers: CABECERAS },
    );
  } catch (error) {
    return handleError(error);
  }
}
