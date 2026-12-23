/**
 * GET /api/marketplace/sucursales — sucursales activas de la tienda para elegir
 * la de entrega (SPEC-PROV-003, D1, R8).
 *
 * Existe para que quien tiene `marketplace` pueda elegir la sucursal sin
 * necesitar el permiso de Sucursales. Devuelve solo `{ id, nombre, direccion }`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const sucursales = await prisma.sucursal.findMany({
      where: { TenantId: tenantId, EstaActiva: true, EstaEliminado: false },
      select: { Id: true, Nombre: true, Direccion: true },
      orderBy: [{ EsPrincipal: "desc" }, { Nombre: "asc" }],
    });

    return NextResponse.json({
      data: sucursales.map((s) => ({
        id: Number(s.Id),
        nombre: s.Nombre,
        direccion: s.Direccion ?? null,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
