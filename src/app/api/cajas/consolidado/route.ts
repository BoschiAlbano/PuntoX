import { NextRequest, NextResponse } from "next/server";
import { handleError } from "@/lib/errors/handler";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import {
  construirConsolidado,
  consultaConsolidadoSchema,
  resolverAlcanceSupervision,
  resolverPeriodo,
} from "@/lib/caja/consolidadoCaja";

/**
 * Consolidado de cajas, por sucursal y por comercio (SPEC-CAJA-002 T08).
 *
 * Sólo lectura (CAJA2-RN-08): sin fondo propio, sin arqueo y sin movimientos. Tres
 * bloques que nunca se mezclan (CAJA2-RN-09):
 * - `cajasAbiertas` (A): las cajas abiertas ahora, por sesión y en suma.
 * - `flujosPeriodo` (B): los flujos del período por `Movimiento.Fecha`/`Gasto.Fecha`
 *   en hora Argentina, sin fondo inicial, cada `FormaPago.Id` una sola vez.
 * - `arqueosCerrados` (C): los arqueos guardados de las cajas cerradas en el período
 *   (los cierres anteriores al snapshot van marcados `legacy`).
 *
 * Filtros: `sucursalId` (sin ella, todas las sucursales autorizadas) y `desde` /
 * `hasta` (`YYYY-MM-DD` en hora Argentina; `hasta` incluye todo ese día; por defecto
 * hoy; máximo 366 días). Mismo permiso y alcance que `/api/cajas/abiertas`.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA_SUPERVISION,
    });

    const sp = req.nextUrl.searchParams;
    const filtros = consultaConsolidadoSchema.parse({
      sucursalId: sp.get("sucursalId"),
      desde: sp.get("desde"),
      hasta: sp.get("hasta"),
    });
    const periodo = resolverPeriodo({ desde: filtros.desde, hasta: filtros.hasta });

    const alcance = await resolverAlcanceSupervision(prisma, {
      tenantId,
      usuarioId,
      sucursalSolicitada: filtros.sucursalId,
    });

    const data = await construirConsolidado(prisma, {
      tenantId,
      sucursales: alcance.sucursales,
      periodo,
      sucursalPedida: filtros.sucursalId !== undefined,
    });

    return NextResponse.json({ data });
  } catch (error) {
    return handleError(error);
  }
}
