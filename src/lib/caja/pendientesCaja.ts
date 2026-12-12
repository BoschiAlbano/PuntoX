import type { Prisma } from "../../../prisma/generated/prisma";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { resolverAutorizacionCaja } from "./autorizacionCaja";
import type { ModalidadCaja } from "./configuracionModalidad";
import { sinLocks } from "./sesionCaja";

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
 *
 * POR_USUARIO (SPEC-CAJA-002, CAJA2-RN-07): con varias cajas en la sucursal, los
 * pendientes sólo bloquean el cierre ordinario de la ÚLTIMA caja operativa (ver
 * `resolverPendientesCierre`); si quedan otras, se informan y se cierra igual.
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

/**
 * Cuántas cajas abiertas de la sucursal, distintas de la que se cierra, siguen
 * operativas: su titular conserva `operarCaja` (caja:set + acceso vigente a una
 * sucursal activa). Las suspendidas (titular revocado, bloqueado o sin acceso) no
 * cuentan (CAJA2-RN-07). Sólo tiene sentido en POR_USUARIO: en TURNO_UNICO y
 * COMPARTIDA hay una sola caja por sucursal.
 *
 * El estado de cada titular se lee sin sus locks (informativo): la revocación que
 * confirma antes se ve (READ COMMITTED) y la que confirma después queda ordenada
 * por el lock de sucursal que el cierre ya tiene exclusivo (escenarios 43 y 44).
 */
export async function contarOtrasCajasOperativas(
  tx: Prisma.TransactionClient,
  params: { tenantId: Id; sucursalId: Id; cajaId: Id },
): Promise<number> {
  const tenantId = BigInt(params.tenantId);
  const sucursalId = BigInt(params.sucursalId);
  const otras = await tx.caja.findMany({
    where: {
      TenantId: tenantId,
      SucursalId: sucursalId,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
      Id: { not: BigInt(params.cajaId) },
    },
    select: { UsuarioAperturaId: true },
  });

  const lectura = sinLocks(tx);
  const titulares = Array.from(new Set(otras.map((c) => c.UsuarioAperturaId)));
  const habilitados = new Set<bigint>();
  for (const usuarioId of titulares) {
    const autorizacion = await resolverAutorizacionCaja(lectura, {
      tenantId,
      usuarioId,
      sucursalId,
    });
    if (autorizacion.operarCaja) habilitados.add(usuarioId);
  }
  return otras.filter((c) => habilitados.has(c.UsuarioAperturaId)).length;
}

/** Mensaje del bloqueo cuando es la última caja operativa de la sucursal. */
export function mensajeUltimaCajaConPendientes(cantidad: number): string {
  const plural = cantidad > 1;
  return `No se puede cerrar la caja: es la última caja operativa de la sucursal y hay ${cantidad} comprobante${plural ? "s" : ""} pendiente${plural ? "s" : ""} de cobro. Completá los cobros desde Caja › Cobros o pedí un cierre excepcional a supervisión.`;
}

export interface PendientesCierre extends PendientesCaja {
  /**
   * Pendientes de la sucursal que el cierre ordinario dejó sin tocar porque quedan
   * otras cajas operativas (POR_USUARIO). 0 si no había o si bloquearon (409).
   */
  pendientesInformados: number;
}

/**
 * Regla de pendientes del cierre (V11 y CAJA2-RN-07). Correr dentro de la
 * transacción del cierre, con el lock exclusivo de sucursal ya tomado.
 *
 * - Excepcional: los exceptúa (se leen para informarlos; no bloquean).
 * - Ordinario en TURNO_UNICO/COMPARTIDA: cualquier pendiente de la sucursal bloquea.
 * - Ordinario en POR_USUARIO: bloquean sólo si no quedan OTRAS cajas operativas; si
 *   quedan, se permite el cierre y se informan en `pendientesInformados`.
 *
 * Los bloqueos son 409 con `codigo: "COBROS_PENDIENTES"`.
 */
export async function resolverPendientesCierre(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: Id;
    sucursalId: Id;
    cajaId: Id;
    modalidad: ModalidadCaja;
    excepcional: boolean;
  },
): Promise<PendientesCierre> {
  const { tenantId, sucursalId } = params;

  if (params.excepcional) {
    const r = await consultarPendientesCaja(tx, { tenantId, sucursalId });
    return { ...r, pendientesInformados: 0 };
  }
  if (params.modalidad !== "POR_USUARIO") {
    const r = await exigirSinPendientes(tx, { tenantId, sucursalId });
    return { ...r, pendientesInformados: 0 };
  }

  const r = await consultarPendientesCaja(tx, { tenantId, sucursalId });
  if (r.pendientes === 0) return { ...r, pendientesInformados: 0 };

  const otras = await contarOtrasCajasOperativas(tx, {
    tenantId,
    sucursalId,
    cajaId: params.cajaId,
  });
  if (otras === 0) {
    throw createError.conflict(mensajeUltimaCajaConPendientes(r.pendientes), {
      codigo: "COBROS_PENDIENTES",
      pendientesCount: r.pendientes,
      ultimaCajaOperativa: true,
    });
  }
  return { ...r, pendientesInformados: r.pendientes };
}
