/**
 * GET /api/sucursales/transferencias/articulos?q=&sucursalDestinoId= (SPEC-STOCK-001, C3): artículos
 * transferibles, con el disponible de la sucursal activa y el stock del destino.
 */
import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { buscarArticulos } from "@/lib/stock/transferenciasConsultas";
import { exigirSucursalActiva } from "@/lib/sucursal/sucursalActiva";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.TRANSFERENCIAS,
    });
    exigirSucursalActiva(sucursalId);
    const destino = req.nextUrl.searchParams.get("sucursalDestinoId") ?? "";
    if (!/^\d{1,18}$/.test(destino)) throw createError.validation("Elegí la sucursal de destino");
    const data = await buscarArticulos(prisma, { tenantId, sucursalId, sucursalDestinoId: BigInt(destino), q: req.nextUrl.searchParams.get("q") ?? "" });
    return NextResponse.json({ data });
  } catch (error) {
    return handleError(error);
  }
}
