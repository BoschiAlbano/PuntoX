import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { alcanceComprobantes, contarPorEstado, whereAlcance, whereListado } from "@/lib/comprobantes/listado";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { listadoComprobantesSchema } from "@/lib/validations/listadoComprobantes.schema";

/**
 * GET /api/comprobantes/resumen (`comprobantes:get`)
 *
 * Cuántos comprobantes hay en cada estado fiscal, con los mismos filtros y el mismo alcance
 * que el listado (el filtro de estado se ignora: los contadores son para elegirlo). También
 * los usuarios que emitieron alguno, para el filtro.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    const filtros = listadoComprobantesSchema.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    const [alcance, arcaActiva] = await Promise.all([
      alcanceComprobantes(prisma, { tenantId, usuarioId, isAdministrador, isSuperAdmin }),
      isFacturacionElectronicaHabilitada(BigInt(tenantId)),
    ]);
    const ctx = { arcaActiva, ahora: new Date() };
    const [porEstado, usuarios] = await Promise.all([
      contarPorEstado(prisma, whereListado(alcance, filtros, ctx, { sinEstado: true }), ctx),
      prisma.usuario.findMany({
        where: { Comprobante: { some: whereAlcance(alcance) } },
        select: { Id: true, Nombre: true },
        orderBy: { Nombre: "asc" },
      }),
    ]);
    return NextResponse.json({
      porEstado,
      total: Object.values(porEstado).reduce((a, b) => a + b, 0),
      arcaActiva,
      usuarios: usuarios.map((u) => ({ id: Number(u.Id), nombre: u.Nombre })),
    });
  } catch (error) {
    return handleError(error);
  }
}
