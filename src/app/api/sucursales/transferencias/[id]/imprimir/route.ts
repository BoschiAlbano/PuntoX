/**
 * GET /api/sucursales/transferencias/[id]/imprimir (SPEC-STOCK-001, D12): la hoja en PDF A4.
 *
 * Se abre en una pestaña nueva, que no manda el header de la sucursal activa: el empleado la
 * ve si tiene asignado el origen o el destino; el administrador, siempre.
 */
import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { generarPdfTransferencia } from "@/lib/stock/pdf/generarPdfTransferencia";
import { MENSAJE_NO_ENCONTRADA } from "@/lib/stock/transferencias";
import { detalleTransferencia, type AlcanceTransferencia } from "@/lib/stock/transferenciasConsultas";

// @react-pdf/renderer necesita Node
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.TRANSFERENCIAS,
    });
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id)) throw createError.notFound(MENSAJE_NO_ENCONTRADA);

    let alcance: AlcanceTransferencia = { todas: true };
    if (!isAdministrador && !isSuperAdmin) {
      const asignadas = await prisma.usuarioSucursal.findMany({
        where: { UsuarioId: BigInt(usuarioId), TenantId: BigInt(tenantId) },
        select: { SucursalId: true },
      });
      if (asignadas.length === 0) throw createError.notFound(MENSAJE_NO_ENCONTRADA);
      alcance = { sucursalIds: asignadas.map((a) => a.SucursalId) };
    }
    const datos = await detalleTransferencia(prisma, { tenantId, id: BigInt(id), alcance });
    const pdf = await generarPdfTransferencia(datos);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.length),
        "Content-Disposition": `inline; filename="transferencia-${datos.numero}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
