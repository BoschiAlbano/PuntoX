import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { alcanceComprobantes, whereAlcance } from "@/lib/comprobantes/listado";
import { listarLotes } from "@/lib/facturacion/lotes";
import { listaLotesSchema } from "@/lib/validations/loteFiscal.schema";

/**
 * GET /api/facturacion/lotes (`comprobantes:get`)
 *
 * Lotes fiscales del comercio (autorizaciones y verificaciones), del más nuevo al más viejo,
 * con su desglose. Solo cuenta los comprobantes de las sucursales del usuario.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    const { page, limit } = listaLotesSchema.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    const alcance = await alcanceComprobantes(prisma, {
      tenantId,
      usuarioId,
      isAdministrador,
      isSuperAdmin,
    });
    const { data, total } = await listarLotes(alcance.tenantId, whereAlcance(alcance), {
      page,
      limit,
    });
    return NextResponse.json({
      data,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return handleError(error);
  }
}
