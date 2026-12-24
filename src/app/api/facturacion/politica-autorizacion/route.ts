import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { plazoDeReferencia } from "@/lib/facturacion/politicaAutorizacion";
import { resolverOportunidad } from "@/lib/facturacion/politicaAutorizacion.db";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { consultaOportunidadSchema } from "@/lib/validations/politicaAutorizacion.schema";

/**
 * GET ?operacion=nota-credito|nota-debito&facturaId= (`ventas:set`, el permiso de emitir la nota)
 *
 * Dice si se ofrece "Solicitar autorización en ARCA" y con qué valor inicial. No escribe
 * nada; al confirmar la nota se vuelve a evaluar.
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.VENTAS });
    const { operacion, facturaId } = consultaOportunidadSchema.parse(
      Object.fromEntries(new URL(req.url).searchParams),
    );
    const tenantId = BigInt(ctx.tenantId);
    const usuarioId = BigInt(ctx.usuarioId);

    // La misma sucursal con la que se emite la nota: la del header o la predeterminada
    let sucursalId = ctx.sucursalId ? BigInt(ctx.sucursalId) : null;
    if (!sucursalId) {
      const asignada = await prisma.usuarioSucursal.findFirst({
        where: { UsuarioId: usuarioId, TenantId: tenantId, EsDefault: true },
        select: { SucursalId: true },
      });
      sucursalId = asignada?.SucursalId ?? null;
    }
    if (!sucursalId) throw createError.validation("No tenés una sucursal asignada");

    const o = await resolverOportunidad({
      tenantId,
      usuarioId,
      sucursalId,
      operacion,
      facturaId: BigInt(facturaId),
    });
    return NextResponse.json({
      ofrecer: o.ofrecer,
      valorInicial: o.valorInicial,
      plazoReferencia: o.ofrecer ? plazoDeReferencia(fechaArgentina(new Date())) : null,
    });
  } catch (error) {
    return handleError(error);
  }
}
