/**
 * Pagos y notas de crédito por registrar en la tienda (SPEC-PROV-009, PD9, D16, D21, D24, R11,
 * `TIENDA-5`, `TIENDA-6`).
 *
 * Después de confirmar la recepción, el proveedor puede registrar un cobro de la factura o emitir
 * una NC (parcial, diferencia aceptada, anulación). El núcleo del proveedor no le avisa nada a la
 * tienda (`SIS-4`): al abrir el pedido se calcula, leyendo por `lectura.ts`, lo que el proveedor
 * registró contra lo que la tienda ya registró para esa compra.
 *
 * - **Pago** (D21): por montos. Cobrado por el proveedor y aplicado a la factura, menos lo que la
 *   tienda ya pagó por esa compra (formas de pago que no son cuenta corriente al confirmar, más los
 *   pagos al proveedor, tipo 9, con ese `PedidoB2BId`). Lo cobrado sin aplicar a la factura no cuenta.
 * - **NC**: las NC emitidas del pedido menos las que la tienda ya registró. La tienda marca cada NC
 *   registrada con la convención de `observacionNcProveedor()` (`[nc:{id}]` al final de la
 *   observación de la compra tipo 13). Registrar una NC no mueve plata: pide permisos, no caja (D24).
 * - Se registra con el pedido bloqueado (`FOR UPDATE`) y se recalcula adentro: si ya no queda
 *   pendiente, 409. Funciona con el vínculo bloqueado o cancelado (`VINC-3`: el vínculo no se mira).
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../prisma/generated/prisma";
import { TIPO_PAGO, TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";
import { crearNotaCreditoProveedor } from "@/lib/compras/notaCreditoProveedor";
import { registrarPagoProveedor } from "@/lib/compras/registrarPagoProveedor";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import type { LineaPago } from "@/lib/pagos/medios";
import { formatearPesos } from "@/lib/pedidos/numero";
import { resolverProveedorLocal } from "@/lib/vinculos/proveedorLocal";
import { redondear2 } from "../importes";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { repartirTotal } from "./calculos";
import {
  leerObservacionesNcDelPedido,
  leerPagadoEnLaCompra,
  leerPagosAlProveedorDelPedido,
} from "./comprasTienda";
import {
  leerFacturaDelPedido,
  type CobroLeido,
  type DbRecepcion,
  type LecturaFactura,
  type NotaCreditoLeida,
} from "./lectura";

/** Cliente de Prisma (o de una transacción) con lo que usa el cálculo de pendientes. */
export type DbPendientes = DbRecepcion &
  Pick<
    Prisma.TransactionClient,
    "formaPago" | "comprobante_Compra" | "comprobante_CtaCteProveedor" | "proveedor"
  >;

// ---------------------------------------------------------------------------
// Convención de la observación de la NC de proveedor
// ---------------------------------------------------------------------------

/** Largo de `Comprobante_Compra.Observacion`. */
const MAX_OBSERVACION = 300;

/** Saca los corchetes (rompen la marca) y los espacios de más. */
function limpiarTexto(texto: string): string {
  return texto.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Convención (T07, la usan `confirmar.ts` y "Registrar nota de crédito"): la NC de proveedor guarda
 * en `Comprobante_Compra.Observacion` el texto `"NC {numero} de {proveedor} [nc:{ncId}]"`, donde
 * `ncId` es el id de la NC en el proveedor. La marca va siempre al final y el nombre del proveedor
 * se recorta para que entre en los 300 caracteres de la columna, así `ncIdDeObservacion()` la
 * encuentra siempre.
 */
export function observacionNcProveedor(params: {
  /** Número de la NC del proveedor, como se muestra (`0003-00000890`). */
  numero: string;
  /** Razón social del proveedor. */
  proveedor: string;
  /** Id de la NC en el proveedor (`NotaCreditoLeida.id`). */
  ncId: number | bigint | string;
}): string {
  const marca = `[nc:${String(params.ncId)}]`;
  const numero = limpiarTexto(params.numero).slice(0, 80);
  const encabezado = `NC ${numero} de `;
  const lugar = Math.max(MAX_OBSERVACION - encabezado.length - marca.length - 1, 0);
  const proveedor = limpiarTexto(params.proveedor).slice(0, lugar).trimEnd();
  return `${encabezado}${proveedor} ${marca}`.slice(0, MAX_OBSERVACION);
}

/** Lee la marca `[nc:{id}]` de la observación de una NC de proveedor; `null` si no la tiene. */
export function ncIdDeObservacion(observacion: string | null | undefined): number | null {
  if (!observacion) return null;
  const coincide = /\[nc:(\d+)\]\s*$/.exec(observacion);
  if (!coincide) return null;
  const id = Number(coincide[1]);
  return Number.isSafeInteger(id) ? id : null;
}

// ---------------------------------------------------------------------------
// Cálculo del pago pendiente (puro)
// ---------------------------------------------------------------------------

const aCentavos = (monto: number): number => Math.round(Number(monto) * 100);

export interface PagoPendiente {
  /** Lo que el proveedor cobró y la tienda todavía no registró. */
  monto: number;
  /** Medio sugerido: el del último cobro no cubierto (se puede corregir, D16). */
  tipoPago: number;
  medio: string;
  /** Recibo del proveedor que originó el pago; `null` si se cobró al facturar (no hay recibo). */
  cobroProveedorId: number | null;
  fechaCobro: Date;
}

/** Medios con los que ya cobró el proveedor (SPEC-PAGO-001 PD9). */
export const mediosDeLosCobros = (cobros: readonly Pick<CobroLeido, "formas">[]): number[] =>
  cobros.flatMap((c) => c.formas.map((f) => f.tipoPago));

/** Lo que cobró el proveedor en un cobro (sin cuenta corriente, que no es plata), en centavos. */
function centavosDelCobro(cobro: CobroLeido): number {
  return cobro.formas
    .filter((f) => f.tipoPago !== TIPO_PAGO.CUENTA_CORRIENTE)
    .reduce((suma, f) => suma + aCentavos(f.monto), 0);
}

/**
 * D21: lo cobrado por el proveedor y aplicado a la factura menos lo que la tienda ya pagó por esa
 * compra. Si da más de $0,00 es el pago por registrar, con el medio del último cobro no cubierto: los
 * cobros se van cubriendo del más viejo al más nuevo con lo que la tienda ya pagó, así que el último
 * no cubierto es el más nuevo de los que tiene saldo. `null` si no queda nada.
 */
export function calcularPagoPendiente(params: {
  /** Cobros aplicados a la factura, del más viejo al más nuevo (`lectura.cobros`). */
  cobros: readonly CobroLeido[];
  /** Lo que la tienda ya pagó: formas de pago que no son cuenta corriente de la compra + pagos tipo 9. */
  pagadoPorLaTienda: number;
}): PagoPendiente | null {
  let cubierto = aCentavos(params.pagadoPorLaTienda);
  let cobrado = 0;
  let ultimoNoCubierto: CobroLeido | null = null;
  for (const cobro of params.cobros) {
    const monto = centavosDelCobro(cobro);
    cobrado += monto;
    // El cobro se cubre con lo que la tienda ya pagó; si sobra algo, es el último no cubierto
    const cubreEste = Math.min(cubierto, monto);
    cubierto -= cubreEste;
    if (monto - cubreEste > 0) ultimoNoCubierto = cobro;
  }
  const pendiente = cobrado - aCentavos(params.pagadoPorLaTienda);
  if (pendiente <= 0 || !ultimoNoCubierto) return null;

  const tipoPago =
    ultimoNoCubierto.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE ? TIPO_PAGO.EFECTIVO : ultimoNoCubierto.tipoPago;
  return {
    monto: pendiente / 100,
    tipoPago,
    medio: TIPO_PAGO_LABELS[tipoPago] ?? "Otro",
    cobroProveedorId: ultimoNoCubierto.id,
    fechaCobro: ultimoNoCubierto.fecha,
  };
}

// ---------------------------------------------------------------------------
// Pendientes del pedido
// ---------------------------------------------------------------------------

export interface NcPendiente {
  /** Id de la NC en el proveedor: es el que se manda a "Registrar nota de crédito". */
  id: number;
  origen: NotaCreditoLeida["origen"];
  esDevolucion: boolean;
  tipoTexto: string;
  numeroTexto: string;
  fecha: Date;
  total: number;
}

export interface Pendientes {
  /** `false` si la recepción todavía no se confirmó: no hay nada para registrar. */
  recepcionConfirmada: boolean;
  /** Razón social del proveedor local de la tienda (`null` si no se encontró). */
  proveedor: string | null;
  /** Pago por registrar (D16, D21); `null` si no hay. */
  pago: PagoPendiente | null;
  /** NC y devoluciones emitidas por el proveedor que la tienda todavía no registró. */
  notasCredito: NcPendiente[];
  /** `TIENDA-6`: el saldo de la tienda en la cuenta del proveedor ("Según Distribuidora Norte"). */
  saldoSegunProveedor: { proveedor: string | null; saldo: number };
}

/** Todo lo que se calcula, con lo que necesitan los dos registros para validar. */
interface CalculoPendientes {
  lectura: LecturaFactura;
  /** Compra de la tienda del pedido; `null` si se marcó recibido sin cargar la compra. */
  compraId: bigint | null;
  proveedorNombre: string | null;
  /** Ids (en el proveedor) de las NC que la tienda ya registró. */
  ncRegistradas: Set<number>;
  pendientes: Pendientes;
}

async function calcular(
  tx: DbPendientes,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number },
): Promise<CalculoPendientes> {
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const pedidoId = BigInt(params.pedidoId);

  // 404 si el pedido no es de esta tienda (R4)
  const lectura = await leerFacturaDelPedido(tx, { tiendaTenantId, pedidoId });

  const proveedorLocal = await tx.proveedor.findFirst({
    where: { TenantId: tiendaTenantId, ProveedorTenantId: BigInt(lectura.pedido.proveedorTenantId) },
    select: { Id: true, RazonSocial: true },
  });
  const proveedorNombre = proveedorLocal?.RazonSocial ?? null;
  const saldoSegunProveedor = { proveedor: proveedorNombre, saldo: lectura.saldoTienda };

  const compraId =
    lectura.pedido.comprobanteCompraId === null ? null : BigInt(lectura.pedido.comprobanteCompraId);

  // Sin confirmar, o marcada como recibida sin cargar la compra, la tienda lo lleva a mano
  if (!lectura.pedido.recepcionConfirmada || compraId === null) {
    return {
      lectura,
      compraId,
      proveedorNombre,
      ncRegistradas: new Set(),
      pendientes: {
        recepcionConfirmada: lectura.pedido.recepcionConfirmada,
        proveedor: proveedorNombre,
        pago: null,
        notasCredito: [],
        saldoSegunProveedor,
      },
    };
  }

  // Lo que la tienda ya registró (sus propias compras, pagos y NC de proveedor)
  const [pagadoEnLaCompra, pagadoDespues, observacionesNc] = await Promise.all([
    leerPagadoEnLaCompra(tx, { tiendaTenantId, compraId }),
    leerPagosAlProveedorDelPedido(tx, { tiendaTenantId, pedidoId }),
    leerObservacionesNcDelPedido(tx, { tiendaTenantId, pedidoId }),
  ]);
  const pagadoPorLaTienda = (aCentavos(pagadoEnLaCompra) + aCentavos(pagadoDespues)) / 100;

  const ncRegistradas = new Set<number>();
  for (const observacion of observacionesNc) {
    const id = ncIdDeObservacion(observacion);
    if (id !== null) ncRegistradas.add(id);
  }

  return {
    lectura,
    compraId,
    proveedorNombre,
    ncRegistradas,
    pendientes: {
      recepcionConfirmada: true,
      proveedor: proveedorNombre,
      pago: calcularPagoPendiente({ cobros: lectura.cobros, pagadoPorLaTienda }),
      notasCredito: lectura.notasCredito
        .filter((nc) => !ncRegistradas.has(nc.id))
        .map((nc) => ({
          id: nc.id,
          origen: nc.origen,
          esDevolucion: nc.esDevolucion,
          tipoTexto: nc.tipoTexto,
          numeroTexto: nc.numeroTexto,
          fecha: nc.fecha,
          total: nc.total,
        })),
      saldoSegunProveedor,
    },
  };
}

/**
 * Lo que el proveedor registró sobre el pedido y la tienda todavía no (D16): el pago por registrar y
 * las NC por registrar, más el saldo "Según {proveedor}" (`TIENDA-6`). Solo tiene algo con la
 * recepción confirmada y la compra cargada. Se calcula al abrir el pedido y no escribe nada.
 *
 * `tiendaTenantId` sale de la sesión: un pedido de otra tienda da 404 (R4).
 */
export async function calcularPendientes(
  tx: DbPendientes,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number },
): Promise<Pendientes> {
  return (await calcular(tx, params)).pendientes;
}

// ---------------------------------------------------------------------------
// Registrar
// ---------------------------------------------------------------------------

interface ParamsRegistro {
  /** Comercio de la sesión (nunca del body). */
  tiendaTenantId: bigint | number;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal activa: de su caja sale el pago. */
  sucursalId: bigint;
  pedidoId: bigint | number;
}

/** Bloquea el pedido de la tienda hasta el commit (R11): dos registros no pasan a la vez. */
async function bloquearPedido(
  tx: Prisma.TransactionClient,
  tiendaTenantId: bigint,
  pedidoId: bigint,
): Promise<void> {
  const filas = await tx.$queryRaw<{ Id: bigint }[]>`
    SELECT "Id" FROM "PedidoB2B"
    WHERE "Id" = ${pedidoId} AND "TiendaTenantId" = ${tiendaTenantId}
    FOR UPDATE`;
  if (filas.length === 0) throw createError.notFound("Pedido no encontrado");
}

/** El `Proveedor` local del vínculo, validado con `resolverProveedorLocal` (sin mirar el vínculo, `VINC-3`). */
async function proveedorLocalDelPedido(
  tx: Prisma.TransactionClient,
  tiendaTenantId: bigint,
  proveedorTenantId: number,
): Promise<number> {
  const { proveedorId } = await resolverProveedorLocal(tx, {
    tiendaTenantId,
    proveedorTenantId,
    eleccion: { crear: {} },
  });
  return proveedorId;
}

export interface RegistrarPagoPendienteParams extends ParamsRegistro {
  /** Monto a registrar. Por defecto, todo lo pendiente; no puede superarlo. */
  monto?: number;
  /** Medios con los que se paga. Por defecto, el medio sugerido por el monto. */
  formasPago?: LineaPago[];
}

/**
 * "Registrar pago" (D16, D21): el pago al proveedor (tipo 9) por lo que el proveedor cobró y la
 * tienda no registró, de la caja de quien lo registra (`CAJA-3`: lo exige `registrarPagoProveedor`).
 *
 * En una transacción: bloquea el pedido, recalcula y, si ya no queda pendiente, 409 "Ese pago ya
 * está registrado". Se puede corregir el monto (hasta lo pendiente) y el medio (D16). El pago
 * guarda `PedidoB2BId` y el `CobroProveedorId` del cobro sugerido, si tiene recibo.
 */
export async function registrarPagoPendiente(params: RegistrarPagoPendienteParams) {
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const pedidoId = BigInt(params.pedidoId);

  if (params.monto !== undefined && (!Number.isFinite(params.monto) || params.monto <= 0)) {
    throw createError.validation("El monto del pago tiene que ser mayor a cero");
  }

  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      await bloquearPedido(tx, tiendaTenantId, pedidoId);

      const { lectura, pendientes } = await calcular(tx, { tiendaTenantId, pedidoId });
      if (!pendientes.recepcionConfirmada) {
        throw createError.validation("Primero confirmá la recepción del pedido");
      }
      const pago = pendientes.pago;
      if (!pago) throw createError.conflict("Ese pago ya está registrado");

      const formas = params.formasPago?.filter((f) => f.monto > 0);
      const monto = redondear2(
        params.monto ?? (formas ? formas.reduce((suma, f) => suma + f.monto, 0) : pago.monto),
      );
      if (monto <= 0) throw createError.validation("El monto del pago tiene que ser mayor a cero");
      if (aCentavos(monto) > aCentavos(pago.monto)) {
        throw createError.validation(
          `No podés registrar más de ${formatearPesos(pago.monto)}: es lo que el proveedor cobró y todavía no registraste`,
        );
      }

      const proveedorId = await proveedorLocalDelPedido(tx, tiendaTenantId, lectura.pedido.proveedorTenantId);
      const comprobante = await registrarPagoProveedor({
        tx,
        tenantId: tiendaTenantId,
        usuarioId: params.usuarioId,
        empleadoId: params.empleadoId,
        sucursalId: params.sucursalId,
        proveedorId,
        monto,
        formasPago: formas && formas.length > 0 ? formas : [{ tipoPago: pago.tipoPago, monto }],
        operacionPago: "PAGO_RECEPCION",
        mediosPermitidos: mediosDeLosCobros(lectura.cobros),
        pedidoB2BId: pedidoId,
        ...(pago.cobroProveedorId !== null ? { cobroProveedorId: pago.cobroProveedorId } : {}),
      });

      return {
        comprobanteId: Number(comprobante.Id),
        monto,
        /** Lo que queda por registrar de ese cobro (si se registró menos). */
        restante: redondear2(pago.monto - monto),
      };
    },
    { timeout: 30000 },
  );
}

export interface RegistrarNcPendienteParams extends ParamsRegistro {
  /** Id de la NC en el proveedor (de `Pendientes.notasCredito`). */
  ncId: bigint | number;
}

/**
 * "Registrar nota de crédito" (D9, D11, D16, D24): crea la NC de proveedor (tipo 13) en la tienda,
 * sin caja y sin mover stock, aplicada a la compra del pedido.
 *
 * En una transacción: bloquea el pedido, verifica que la NC sea de ese pedido (404) y no esté
 * registrada (409 "Esa nota de crédito ya está registrada"). Los renglones van en unidades de la
 * tienda (cantidad × factor de la asociación guardada del artículo del proveedor; sin asociación,
 * 400) y con el monto de la NC, repartido para que sumen su total (R6). El número de la NC queda en
 * la observación con la marca de `observacionNcProveedor()`.
 */
export async function registrarNcPendiente(params: RegistrarNcPendienteParams) {
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const pedidoId = BigInt(params.pedidoId);
  const ncId = Number(params.ncId);

  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      await bloquearPedido(tx, tiendaTenantId, pedidoId);

      const { lectura, compraId, proveedorNombre, ncRegistradas, pendientes } = await calcular(tx, {
        tiendaTenantId,
        pedidoId,
      });
      if (!pendientes.recepcionConfirmada) {
        throw createError.validation("Primero confirmá la recepción del pedido");
      }
      const nc = lectura.notasCredito.find((n) => n.id === ncId);
      if (!nc) throw createError.notFound("Nota de crédito no encontrada");
      if (ncRegistradas.has(nc.id)) throw createError.conflict("Esa nota de crédito ya está registrada");
      if (compraId === null) {
        throw createError.validation(
          "Este pedido se marcó como recibido sin cargar la compra: no hay una compra a la que aplicar la nota de crédito",
        );
      }
      if (nc.renglones.length === 0 || nc.total <= 0) {
        throw createError.validation("La nota de crédito del proveedor no tiene importes para registrar");
      }
      if (nc.renglones.some((r) => r.articuloId === null)) {
        throw createError.validation("La nota de crédito tiene renglones sin artículo: no se puede registrar");
      }

      // Cada artículo del proveedor tiene que estar asociado a uno de la tienda, con su factor
      const articulosProveedor = [...new Set(nc.renglones.map((r) => r.articuloId as number))];
      const asociaciones = await tx.asociacionArticuloProveedor.findMany({
        where: {
          TenantId: tiendaTenantId,
          ProveedorTenantId: BigInt(lectura.pedido.proveedorTenantId),
          ArticuloProveedorId: { in: articulosProveedor.map((id) => BigInt(id)) },
        },
        select: { ArticuloProveedorId: true, ArticuloId: true, Factor: true },
      });
      const sinAsociar = articulosProveedor.filter(
        (id) => !asociaciones.some((a) => Number(a.ArticuloProveedorId) === id),
      );
      if (sinAsociar.length > 0) {
        const nombres = sinAsociar.map((id) => {
          const renglon = lectura.pedido.renglones.find((r) => r.articuloId === id);
          return renglon ? `"${renglon.descripcion}"` : `artículo ${id}`;
        });
        throw createError.validation(
          `Asociá con un artículo tuyo antes de registrar la nota de crédito: ${nombres.join(", ")}`,
          { sinAsociar },
        );
      }

      // En unidades de la tienda, con los montos repartidos para que sumen el total (R6)
      const montos = repartirTotal(
        nc.renglones.map((r) => r.subtotalConDescuento),
        nc.total,
      );
      const renglones = nc.renglones.map((r, i) => {
        const asociacion = asociaciones.find((a) => Number(a.ArticuloProveedorId) === r.articuloId)!;
        return {
          articuloId: asociacion.ArticuloId,
          cantidad: redondearCantidad(r.cantidad * Number(asociacion.Factor)),
          subtotal: montos[i],
        };
      });

      const proveedorId = await proveedorLocalDelPedido(tx, tiendaTenantId, lectura.pedido.proveedorTenantId);
      const comprobante = await crearNotaCreditoProveedor({
        tx,
        tenantId: tiendaTenantId,
        usuarioId: params.usuarioId,
        empleadoId: params.empleadoId,
        sucursalId: params.sucursalId,
        proveedorId,
        compraOrigenId: compraId,
        pedidoB2BId: pedidoId,
        observacion: observacionNcProveedor({
          numero: nc.numeroTexto,
          proveedor: proveedorNombre ?? "el proveedor",
          ncId: nc.id,
        }),
        renglones,
        total: nc.total,
      });

      return { comprobanteId: Number(comprobante.Id), total: nc.total };
    },
    { timeout: 30000 },
  );
}
