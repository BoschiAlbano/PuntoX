import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  bajaRubroSchema,
  cambiaVisibilidad,
  darDeBajaRubro,
  leerImpactoRubro,
} from "@/lib/proveedor/bajaRubro";

/*
 * Baja de un rubro con productos activos (SPEC-PROV-011 T07B). Solo proveedores.
 * GET ?rubroId= devuelve el impacto; POST resuelve todos los productos y da de baja el rubro,
 * todo o nada. Si el rubro ya estaba dado de baja y tiene activos heredados, solo los resuelve. El comercio sale siempre de la sesión.
 */

/** GET ?rubroId=: productos activos del rubro con visibilidad, stock, reservas, combo y huella. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PRODUCTOS,
      tipoComercio: "PROVEEDOR",
    });
    const rubroId = Number(req.nextUrl.searchParams.get("rubroId"));
    if (!Number.isInteger(rubroId) || rubroId <= 0) {
      throw createError.validation("Id de rubro inválido");
    }
    return NextResponse.json(await leerImpactoRubro(prisma, tenantId, rubroId));
  } catch (error) {
    return handleError(error);
  }
}

/** POST { rubroId, grupos, idsConfirmados }: mueve o da de baja cada producto y baja el rubro. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS,
      tipoComercio: "PROVEEDOR",
    });
    const body = await req.json().catch(() => null);
    const input = bajaRubroSchema.parse(body);

    // Pasar productos públicos a solo clientes exige además publicaciones:set
    if (cambiaVisibilidad(input.grupos)) {
      const puede =
        ctx.isAdministrador ||
        ctx.isSuperAdmin ||
        ctx.permissions.includes("*") ||
        ctx.permissions.includes(SET_PERMISSIONS.PUBLICACIONES);
      if (!puede) {
        throw createError.forbidden(
          `Permiso denegado: ${SET_PERMISSIONS.PUBLICACIONES} (para pasar productos a solo clientes)`,
        );
      }
    }

    const resultado = await darDeBajaRubro(ctx.tenantId, input);

    // Después del commit: auditoría diferenciada (mejor esfuerzo, no cambia la respuesta)
    const movidos = resultado.movidos.reduce((s, m) => s + m.cantidad, 0);
    const pasaronASoloClientes = resultado.movidos.reduce((s, m) => s + m.pasaronASoloClientes, 0);
    try {
      await registrarAuditoria({
        tenantId: ctx.tenantId,
        usuarioId: ctx.usuarioId,
        accion: "BAJA_RUBRO",
        detalle: resultado.rubroYaDadoDeBaja
          ? `Resolvió los productos heredados del rubro ya dado de baja ${resultado.rubroId}: ${movidos} movido(s) y ${resultado.dadosDeBaja} dado(s) de baja`
          : `Dio de baja el rubro ${resultado.rubroId}: ${movidos} producto(s) movido(s) y ${resultado.dadosDeBaja} dado(s) de baja`,
        valorAnterior: { rubroId: resultado.rubroId, estaEliminado: resultado.rubroYaDadoDeBaja },
        valorNuevo: {
          rubroId: resultado.rubroId,
          estaEliminado: true,
          rubroYaDadoDeBaja: resultado.rubroYaDadoDeBaja,
          productosMovidos: movidos,
          productosDadosDeBaja: resultado.dadosDeBaja,
          destinos: resultado.movidos.map((m) => ({
            rubroDestinoId: m.rubroDestinoId,
            cantidad: m.cantidad,
            pasaronASoloClientes: m.pasaronASoloClientes,
          })),
          cambioVisibilidad: pasaronASoloClientes > 0 || cambiaVisibilidad(input.grupos),
          publicacionesPasadasASoloClientes: pasaronASoloClientes,
        },
        req,
      });
    } catch (e) {
      console.error("[baja-rubro] No se pudo registrar la auditoría:", e);
    }
    return NextResponse.json({ success: true, ...resultado });
  } catch (error) {
    return handleError(error);
  }
}
