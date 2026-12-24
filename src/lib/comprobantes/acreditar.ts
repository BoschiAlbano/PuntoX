/**
 * Paso común de la Nota de Crédito y la Devolución (SPEC-COMP-003, PD4): las dos
 * acreditan por renglones un comprobante de venta, con el mismo cálculo y las
 * mismas reglas. Corre DENTRO de la transacción de quien la llama, con la caja
 * ya tomada: así se respeta el orden de locks (timeout → caja → `FOR UPDATE` del
 * origen → contador → escrituras).
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import {
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { esConsumidorFinal } from "@/lib/clientes/consumidorFinal";
import {
  createDevolucion,
  createNotaCredito,
  type TransactionClient,
} from "@/lib/services/comprobantes";
import type { TipoTarjetaPago } from "@/lib/pagos/medios";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import {
  calcularNotaCredito,
  type PedidoNotaCredito,
} from "@/lib/comprobantes/notaCredito";
import {
  SELECT_ACREDITADO,
  acreditadoDe,
  aLineaFactura,
} from "@/lib/comprobantes/notaCredito.db";
import { SELECT_DEVUELTO, devueltoDe } from "@/lib/comprobantes/devolucion.db";
import { comprobanteDescuentaStock } from "@/lib/comprobantes/reglasVenta";

/** Qué se emite: la NC fiscal (acredita una factura) o la Devolución (presupuesto o remito). */
export type TipoAcreditacion = "nota-credito" | "devolucion";

type Numerico = number | string | { toString(): string };

/** Comprobante de venta que se acredita, con sus renglones (`SELECT_LINEA`). */
export interface OrigenAcreditable {
  Id: bigint;
  TipoComprobante: number;
  SubTotal: Numerico;
  Descuento: Numerico;
  /** Si el origen descontó stock al emitirse. Null en los comprobantes anteriores. */
  DescontoStock?: boolean | null;
  DetalleComprobante: Parameters<typeof aLineaFactura>[0][];
}

export interface ParamsAcreditar {
  tipo: TipoAcreditacion;
  origen: OrigenAcreditable;
  cliente: {
    id: bigint;
    persona?: { Nombre?: string | null; Apellido?: string | null } | null;
  };
  /** Renglones a acreditar, con la cantidad de cada uno. */
  items: PedidoNotaCredito[];
  /** Forma de devolución: efectivo, transferencia, tarjeta o cuenta corriente. */
  formaDevolucion: number;
  /** Crédito o débito, si se devuelve en tarjeta (SPEC-PAGO-001). */
  tipoTarjeta?: TipoTarjetaPago | null;
  tenantId: bigint;
  usuarioId: bigint;
  empleadoId: bigint;
  /** La mercadería vuelve a esta sucursal (STOCK-4). */
  sucursalId: bigint;
  /** Caja abierta de la sucursal, ya tomada por quien llama. */
  cajaId: bigint;
}

/**
 * CTA-2: la cuenta corriente se ofrece a cualquier cliente identificado, tenga o
 * no la cuenta corriente activa, y nunca al Consumidor Final genérico.
 */
export function controlarFormaDevolucion(
  formaDevolucion: number,
  persona: ParamsAcreditar["cliente"]["persona"],
): void {
  if (formaDevolucion === TIPO_PAGO.CUENTA_CORRIENTE && esConsumidorFinal(persona)) {
    throw createError.validation(
      "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución.",
    );
  }
}

/**
 * Acredita el origen: bloquea el origen, calcula contra lo ya acreditado (R1),
 * decide el stock (STOCK-5), numera y crea la NC o la Devolución.
 */
export async function acreditarComprobante(tx: TransactionClient, p: ParamsAcreditar) {
  controlarFormaDevolucion(p.formaDevolucion, p.cliente.persona);
  const clienteId = Number(p.cliente.id);
  const esDevolucion = p.tipo === "devolucion";

  // Bloquea el origen: dos acreditaciones a la vez no pueden pasar de lo vendido (D3)
  await tx.$queryRaw`SELECT "Id" FROM "Comprobante" WHERE "Id" = ${p.origen.Id} FOR UPDATE`;
  const yaAcreditado = esDevolucion
    ? devueltoDe(
        await tx.comprobante_Devolucion.findMany({
          where: {
            ComprobanteId: p.origen.Id,
            Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false },
          },
          select: SELECT_DEVUELTO,
        }),
      )
    : acreditadoDe(
        await tx.comprobante_NotaCredito.findMany({
          where: {
            ComprobanteId: p.origen.Id,
            Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
          },
          select: SELECT_ACREDITADO,
        }),
      );

  const calculo = calcularNotaCredito(
    {
      subtotal: Number(p.origen.SubTotal),
      descuento: Number(p.origen.Descuento),
      lineas: p.origen.DetalleComprobante.map(aLineaFactura),
    },
    yaAcreditado,
    p.items,
    esDevolucion ? "devolucion" : "nota-credito",
  );
  if (!calculo.ok) throw createError.validation(calculo.error);

  // STOCK-5: vuelve stock solo si el origen lo descontó. Los comprobantes
  // anteriores, sin el dato, siguen la configuración de hoy.
  const descuentaStock =
    p.origen.DescontoStock ??
    comprobanteDescuentaStock(
      p.origen.TipoComprobante,
      await tx.configuracion.findFirst({
        where: { TenantId: p.tenantId, EstaEliminado: false },
        select: {
          FacturaDescuentaStock: true,
          PresupuestoDescuentaStock: true,
          RemitoDescuentaStock: true,
        },
      }),
    );

  const tipoComprobante = esDevolucion
    ? TIPO_COMPROBANTE_VENTA.DEVOLUCION
    : TIPO_COMPROBANTE_VENTA.NOTA_CREDITO;
  // D14: por comercio, con el contador propio del tipo
  const numero = await getNextNumeroComprobante(p.tenantId, tipoComprobante, null, tx);

  const datos = {
    tipoComprobante,
    clienteId,
    descuento: calculo.descuento,
    detalles: calculo.detalles,
    formasPago: [
      {
        tipoPago: p.formaDevolucion,
        monto: calculo.total,
        ...(p.tipoTarjeta ? { tipoTarjeta: p.tipoTarjeta } : {}),
        ...(p.formaDevolucion === TIPO_PAGO.CUENTA_CORRIENTE ? { clienteId } : {}),
      },
    ],
  };

  if (esDevolucion) {
    return createDevolucion(
      tx,
      datos,
      p.tenantId,
      p.usuarioId,
      p.empleadoId,
      numero,
      clienteId,
      descuentaStock,
      p.sucursalId,
      p.cajaId,
      p.origen.Id,
    );
  }
  return createNotaCredito(
    tx,
    datos,
    p.tenantId,
    p.usuarioId,
    p.empleadoId,
    numero,
    clienteId,
    calculo.iva21,
    calculo.iva105,
    descuentaStock,
    p.sucursalId,
    p.cajaId,
    p.origen.Id,
  );
}

/** Comprobante recién creado (Nota de Crédito o Devolución). */
export type ComprobanteAcreditado = Awaited<ReturnType<typeof acreditarComprobante>>;

/** Lo que reciben `crearNotaCredito()` y `crearDevolucion()` (D10). */
export interface ParamsCrearAcreditacion {
  tenantId: bigint;
  usuarioId: bigint;
  empleadoId: bigint;
  /** Sucursal que recibe la mercadería y cuya caja se usa. */
  sucursalId: bigint;
  /** Factura (NC) o presupuesto / remito (devolución) que se acredita. */
  comprobanteOrigenId: bigint;
  renglones: PedidoNotaCredito[];
  formaDevolucion: number;
  /** Crédito o débito, si se devuelve en tarjeta (SPEC-PAGO-001). */
  tipoTarjeta?: TipoTarjetaPago | null;
  /**
   * Corre dentro de la misma transacción, al final: si falla, no queda nada (R4).
   * Los pedidos la usan para enganchar su propio paso (R7).
   */
  alConfirmar?: (tx: TransactionClient, comprobante: ComprobanteAcreditado) => Promise<void> | void;
}

/**
 * Abre la transacción de una acreditación (R4). Orden de locks (CAJA-001):
 * timeout → caja de la sucursal (403/409) → `FOR UPDATE` del origen → contador →
 * escrituras.
 */
export async function acreditarEnTransaccion(
  p: ParamsCrearAcreditacion,
  acreditacion: Pick<ParamsAcreditar, "tipo" | "origen" | "cliente">,
): Promise<ComprobanteAcreditado> {
  return prisma.$transaction(
    async (tx) => {
      await configurarTimeoutLocks(tx);
      const { caja } = await exigirCajaParaEscritura(
        tx,
        { tenantId: p.tenantId, usuarioId: p.usuarioId, sucursalId: p.sucursalId },
        { permisoDominio: SET_PERMISSIONS.VENTAS },
      );
      const comprobante = await acreditarComprobante(tx, {
        ...acreditacion,
        items: p.renglones,
        formaDevolucion: p.formaDevolucion,
        tipoTarjeta: p.tipoTarjeta,
        tenantId: p.tenantId,
        usuarioId: p.usuarioId,
        empleadoId: p.empleadoId,
        sucursalId: p.sucursalId,
        cajaId: caja.Id,
      });
      await p.alConfirmar?.(tx, comprobante);
      return comprobante;
    },
    // Margen para el lock de caja (hasta 5 s) y el resto de la acreditación
    { timeout: 30000 },
  );
}
