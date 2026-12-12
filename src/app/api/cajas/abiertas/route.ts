import { NextRequest, NextResponse } from "next/server";
import { handleError } from "@/lib/errors/handler";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import {
  consultaMonitorSchema,
  listarCajasAbiertas,
  resolverAlcanceSupervision,
} from "@/lib/caja/consolidadoCaja";

/**
 * Monitor de cajas abiertas (SPEC-CAJA-002 T08).
 *
 * Las cajas abiertas de las sucursales que el usuario puede supervisar: titular,
 * sucursal, modalidad, apertura, fondo, entradas y salidas de efectivo, efectivo
 * esperado, totales por medio, última actividad y estado `ACTIVA`/`SUSPENDIDA`
 * (titular sin `caja:set` o sin acceso). Una sola lectura de filas para todas.
 *
 * Permiso: `caja_supervision:get` en `getAuthContext`, y además se relee de la base
 * (page+get, ADMINISTRADOR o SUPERADMIN). ADMINISTRADOR y SUPERADMIN ven todo el
 * comercio; el resto, sus sucursales asignadas (403 si pide otra). Con sólo
 * `caja:get` no se ven cajas ajenas. Sólo lectura: no toma locks ni opera.
 *
 * Filtros: `sucursalId` y `responsableId` (usuario que abrió la caja).
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA_SUPERVISION,
    });

    const sp = req.nextUrl.searchParams;
    const filtros = consultaMonitorSchema.parse({
      sucursalId: sp.get("sucursalId"),
      responsableId: sp.get("responsableId"),
    });

    const alcance = await resolverAlcanceSupervision(prisma, {
      tenantId,
      usuarioId,
      sucursalSolicitada: filtros.sucursalId,
    });

    const data = await listarCajasAbiertas(prisma, {
      tenantId,
      sucursales: alcance.sucursales,
      responsableId: filtros.responsableId,
    });

    return NextResponse.json({
      data,
      total: data.length,
      permisos: { cierreExcepcional: alcance.cierreExcepcional },
    });
  } catch (error) {
    return handleError(error);
  }
}
