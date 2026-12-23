/**
 * GET /api/sucursales/transferencias/destinos (SPEC-STOCK-001, C3): sucursales activas a las
 * que se puede enviar desde la actual, sin pedir el permiso de Sucursales.
 */
import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { destinosPosibles } from "@/lib/stock/transferenciasConsultas";
import { exigirSucursalActiva } from "@/lib/sucursal/sucursalActiva";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.TRANSFERENCIAS,
    });
    exigirSucursalActiva(sucursalId);
    return NextResponse.json({ data: await destinosPosibles(prisma, { tenantId, sucursalId }) });
  } catch (error) {
    return handleError(error);
  }
}
