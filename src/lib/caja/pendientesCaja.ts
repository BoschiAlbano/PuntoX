import type { Prisma } from "../../../prisma/generated/prisma";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";

/**
 * Cobros pendientes que bloquean el cierre de una sucursal (SPEC-CAJA-001 T12).
 *
 * Una venta diferida (`PuestoCajaSeparado`) deja una Factura A/B/C con
 * `Comprobante_Factura.Estado = PENDIENTE`, sin caja y sin formas de pago hasta
 * que se cobra. Bloquea el cierre de SU sucursal:
 *
 * - filtra por `TenantId` y `SucursalId` de la caja (nunca todo el comercio);
 * - NO usa `FacturaElectronica.Estado`: el cierre se decide por el cobro, no por ARCA;
 * - la cuenta corriente no entra: una venta a crédito queda `CONFIRMADO`;
 * - los pendientes históricos con sucursal nula no bloquean ninguna sucursal ni se
 *   atribuyen a una: se informan aparte como "no asignados".
 *
 * Tiene que correr dentro de la transacción del cierre, con el lock de sucursal
 * tomado: el alta y el cobro de pendientes comparten ese lock, así que el cierre o
 * ve la pendiente o precede a su alta, nunca la omite por una carrera.
 */

type Id = bigint | number;

const FACTURAS_A_B_C = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

/** Filtro base de un cobro pendiente; la sucursal la agrega cada consulta. */
function filtroPendiente(tenantId: Id) {
  return {
    TenantId: BigInt(tenantId),
    EstaEliminado: false,
    TipoComprobante: { in: FACTURAS_A_B_C },
    Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE },
  } satisfies Prisma.ComprobanteWhereInput;
}

/** Cantidad de cobros pendientes de ESA sucursal. */
export async function contarPendientesSucursal(
  tx: Prisma.TransactionClient,
  params: { tenantId: Id; sucursalId: Id },
): Promise<number> {
  return tx.comprobante.count({
    where: {
      ...filtroPendiente(params.tenantId),
      SucursalId: BigInt(params.sucursalId),
    },
  });
}

/** Cobros pendientes históricos sin sucursal: se informan, no bloquean ni se atribuyen. */
export async function contarPendientesNoAsignados(
  tx: Prisma.TransactionClient,
  params: { tenantId: Id },
): Promise<number> {
  return tx.comprobante.count({
    where: { ...filtroPendiente(params.tenantId), SucursalId: null },
  });
}

export interface PendientesCaja {
  /** Pendientes de la sucursal: bloquean el cierre. */
  pendientes: number;
  /** Pendientes históricos sin sucursal: solo informativo. */
  noAsignados: number;
}

export async function consultarPendientesCaja(
  tx: Prisma.TransactionClient,
  params: { tenantId: Id; sucursalId: Id },
): Promise<PendientesCaja> {
  const pendientes = await contarPendientesSucursal(tx, params);
  const noAsignados = await contarPendientesNoAsignados(tx, params);
  return { pendientes, noAsignados };
}

/** Mensaje del bloqueo, en singular o plural. */
export function mensajePendientes(cantidad: number): string {
  const plural = cantidad > 1;
  return `No se puede cerrar la caja: hay ${cantidad} comprobante${plural ? "s" : ""} pendiente${plural ? "s" : ""} de cobro. Completá los cobros desde Caja › Cobros antes de cerrar.`;
}

/** 409 si la sucursal tiene cobros pendientes. Devuelve el conteo para informar los no asignados. */
export async function exigirSinPendientes(
  tx: Prisma.TransactionClient,
  params: { tenantId: Id; sucursalId: Id },
): Promise<PendientesCaja> {
  const resultado = await consultarPendientesCaja(tx, params);
  if (resultado.pendientes > 0) {
    throw createError.conflict(mensajePendientes(resultado.pendientes), {
      codigo: "COBROS_PENDIENTES",
      pendientesCount: resultado.pendientes,
    });
  }
  return resultado;
}
