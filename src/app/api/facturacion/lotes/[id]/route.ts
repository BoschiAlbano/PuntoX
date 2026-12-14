import { NextRequest, NextResponse } from "next/server";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  cancelarLote,
  leerLote,
  origenInterno,
  programarTramoLote,
  type LoteLeido,
} from "@/lib/facturacion/lotes";
import { accionLoteFiscalSchema } from "@/lib/validations/loteFiscal.schema";

/** Un tramo retomado desde la consulta corre con `after()` dentro del tiempo de esta función. */
export const maxDuration = 60;

/** `[id]` de la URL a BigInt; 400 si no es un entero positivo. */
function parsearLoteId(id: string): bigint {
  if (!/^\d{1,18}$/.test(id) || BigInt(id) <= BigInt(0)) {
    throw createError.validation("Id de lote inválido");
  }
  return BigInt(id);
}

/** Forma de respuesta del lote (ids como número, fechas ISO). */
function serializarLote({ lote, progreso, items }: LoteLeido) {
  return {
    lote: {
      id: Number(lote.id),
      tipoAccion: lote.tipoAccion,
      estadoGeneral: lote.estadoGeneral,
      usuarioIniciadorId: lote.usuarioIniciadorId != null ? Number(lote.usuarioIniciadorId) : null,
      fechaCreacion: lote.fechaCreacion.toISOString(),
      fechaFinalizacion: lote.fechaFinalizacion?.toISOString() ?? null,
    },
    progreso,
    items: items.map((item) => ({
      comprobanteId: Number(item.comprobanteId),
      numero: item.numero,
      tipoComprobante: item.tipoComprobante,
      sucursalId: item.sucursalId != null ? Number(item.sucursalId) : null,
      orden: item.orden,
      estado: item.estado,
      motivo: item.motivo,
      intentoId: item.intentoId != null ? Number(item.intentoId) : null,
      fechaProcesado: item.fechaProcesado?.toISOString() ?? null,
    })),
  };
}

/**
 * GET /api/facturacion/lotes/[id] (`comprobantes:get`)
 *
 * Progreso del lote (totales por estado) y detalle por ítem. Sólo lotes del comercio y, del
 * detalle, ítems de las sucursales a las que el usuario tiene acceso (sin acceso a ninguna:
 * 404). Si el lote quedó frenado (lease vencido y pendientes) lo retoma disparando un tramo
 * con `after()`: la respuesta no espera.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    const { id } = await params;
    const loteId = parsearLoteId(id);

    const leido = await leerLote(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      loteId,
    );
    if (!leido) throw createError.notFound("Lote no encontrado");

    let retomado = false;
    if (leido.frenado) {
      retomado = programarTramoLote(loteId, origenInterno(req));
    }

    return NextResponse.json({ ...serializarLote(leido), retomado }, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PATCH /api/facturacion/lotes/[id] (`comprobantes:set`) — body `{ "accion": "cancelar" }`
 *
 * Cancela los ítems todavía `PENDIENTE` de las sucursales que el usuario gestiona. Lo que ya
 * se está procesando o tiene resultado no se toca: una solicitud fiscal iniciada sigue su curso.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPROBANTES,
    });
    const { id } = await params;
    const loteId = parsearLoteId(id);
    accionLoteFiscalSchema.parse(await req.json().catch(() => ({})));

    const sesion = { tenantId, usuarioId, isAdministrador, isSuperAdmin };
    const cancelacion = await cancelarLote(sesion, loteId);
    if (!cancelacion.encontrado) throw createError.notFound("Lote no encontrado");

    const leido = await leerLote(sesion, loteId);
    if (!leido) throw createError.notFound("Lote no encontrado");

    return NextResponse.json(
      { ...serializarLote(leido), canceladas: cancelacion.cancelados },
      { status: 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}
