/**
 * Lectura de lo que el proveedor tiene sobre un pedido, para la recepción de la tienda
 * (SPEC-PROV-009, PD2, `TIENDA-1`, R4).
 *
 * Es la ÚNICA lectura de datos del proveedor (factura, NC y devoluciones, cobros, saldo) de la
 * tienda: ninguna otra ruta de `/api/marketplace` lee `Comprobante` del proveedor por fuera de este
 * archivo y de `catalogo.ts` (hay un test estático que lo verifica). Siempre parte del pedido de la
 * tienda de la sesión (`TiendaTenantId`): uno de otra tienda es igual que uno inexistente (404).
 * Todo `select` es explícito y la salida es una lista cerrada de campos: nunca costos, notas
 * internas, usuarios ni lo que no se pidió acá.
 *
 * No se re-exporta desde `index.ts`: tiene acceso a la base y lo importan directo las rutas.
 */
import { z } from "zod";
import type { EstadoPedidoB2B, Prisma } from "../../../../prisma/generated/prisma";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_COMPROBANTE_VENTA_LABELS,
  TIPO_PAGO,
  TIPO_PAGO_LABELS,
  TIPOS_CREDITO_VENTA,
} from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { estadoCuentaCorriente, type EstadoCtaCte } from "@/lib/cuentaCorriente/estado";
import { hoyArgentina, leerMovimientosCtaCte, type DbCtaCte } from "@/lib/cuentaCorriente/movimientos";
import { createError } from "@/lib/errors/types";
import type { PagoFactura } from "@/lib/pedidos/estadoPago";
import { redondear2 } from "../importes";
import { prorratearEnTotal } from "./calculos";

/** Cliente de Prisma (o de una transacción) con solo lo que usa la lectura. */
export type DbRecepcion = Pick<Prisma.TransactionClient, "pedidoB2B" | "comprobante"> & DbCtaCte;

// ---------------------------------------------------------------------------
// Lo que se lee (selects cerrados)
// ---------------------------------------------------------------------------

/** El pedido, con los campos de recepción y los renglones con sus fotos. */
export const SELECT_PEDIDO_RECEPCION = {
  Id: true,
  Estado: true,
  ProveedorTenantId: true,
  /** Solo para leer la cuenta del proveedor: no sale en el resultado. */
  PersonaClienteId: true,
  SucursalEntregaId: true,
  ComprobanteVentaId: true,
  NotaCreditoId: true,
  NotaCreditoDiferenciaId: true,
  RecepcionConfirmada: true,
  FechaRecepcion: true,
  ComprobanteCompraId: true,
  EstadoDiferencia: true,
  ComentarioRechazo: true,
  RecepcionContada: true,
  FechaConteo: true,
  Detalles: {
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      ArticuloId: true,
      CodigoSnapshot: true,
      DescripcionSnapshot: true,
      CodigoBarraSnapshot: true,
      CodigoBarraGeneradoSnapshot: true,
      NombreUnidadVentaSnapshot: true,
      UnidadesPorBultoSnapshot: true,
      PrecioUnitario: true,
      CantidadFacturada: true,
      CantidadEntregada: true,
      CantidadRecibida: true,
      MotivoDiferenciaRecepcion: true,
      ComentarioRecepcion: true,
    },
  },
  /** Las paradas que tienen NC o devolución (D9). */
  Paradas: {
    where: { NotaCreditoId: { not: null } },
    orderBy: { Id: "asc" },
    select: { NotaCreditoId: true },
  },
  /** Las NC que quedaron esperando a la caja del proveedor (spec 11, D15). */
  PendientesCaja: {
    where: { Tipo: "NC_POR_EMITIR", Estado: "PENDIENTE" },
    orderBy: { Id: "asc" },
    select: { Id: true, ParadaId: true, Datos: true, EsperaArca: true },
  },
} satisfies Prisma.PedidoB2BSelect;

/** Lo común de la factura y de las NC: cabecera, número fiscal y renglones. */
const SELECT_COMPROBANTE_BASE = {
  Id: true,
  TipoComprobante: true,
  Numero: true,
  Fecha: true,
  SubTotal: true,
  Descuento: true,
  Total: true,
  FacturaElectronica: { select: { Estado: true, PuntoVenta: true, CbteNumero: true } },
  DetalleComprobante: {
    where: { EstaEliminado: false },
    orderBy: { Id: "asc" },
    select: { Id: true, ArticuloId: true, Cantidad: true, Iva: true, Precio: true, SubTotal: true },
  },
} satisfies Prisma.ComprobanteSelect;

/** La factura suma lo que se cobró al facturar (sin la parte en cuenta corriente). */
export const SELECT_FACTURA = {
  ...SELECT_COMPROBANTE_BASE,
  FormaPago: {
    where: { EstaEliminado: false, TipoPago: { not: TIPO_PAGO.CUENTA_CORRIENTE } },
    select: { TipoPago: true, Monto: true },
  },
} satisfies Prisma.ComprobanteSelect;

export const SELECT_NOTA_CREDITO = SELECT_COMPROBANTE_BASE;

/** Un recibo de cobro (tipo 7): id, fecha, total y sus medios. */
export const SELECT_COBRO = {
  Id: true,
  Fecha: true,
  Total: true,
  FormaPago: {
    where: { EstaEliminado: false },
    select: { TipoPago: true, Monto: true },
  },
} satisfies Prisma.ComprobanteSelect;

// ---------------------------------------------------------------------------
// Lo que sale (lista cerrada de campos)
// ---------------------------------------------------------------------------

export interface RenglonPedidoLeido {
  detalleId: number;
  /** Artículo del proveedor (solo referencia: es de otro comercio). */
  articuloId: number;
  codigo: number;
  descripcion: string;
  codigoBarra: string;
  codigoBarraGenerado: boolean;
  unidadVenta: { nombre: string; unidades: number };
  /** Precio del pedido por unidad de venta, con IVA (D17). */
  precioUnitario: number;
  cantidadFacturada: number;
  /** `null` si todavía no se marcó la entrega. */
  cantidadEntregada: number | null;
  /** Lo que contó la tienda, `null` si todavía no contó. */
  cantidadRecibida: number | null;
  motivo: string | null;
  comentario: string | null;
}

export interface PedidoRecepcionLeido {
  id: number;
  estado: EstadoPedidoB2B;
  proveedorTenantId: number;
  sucursalEntregaId: number | null;
  recepcionConfirmada: boolean;
  fechaRecepcion: Date | null;
  comprobanteCompraId: number | null;
  estadoDiferencia: "INFORMADA" | "ACEPTADA" | "RECHAZADA" | null;
  comentarioRechazo: string | null;
  recepcionContada: boolean;
  fechaConteo: Date | null;
  renglones: RenglonPedidoLeido[];
}

/** Renglón de un comprobante del proveedor, con el descuento del comprobante prorrateado. */
export interface RenglonLeido {
  articuloId: number | null;
  cantidad: number;
  /** Alícuota de IVA del renglón (21, 10.5, 0…), la que figura en el comprobante del proveedor. */
  iva: number;
  /** Precio por unidad, con IVA. */
  precio: number;
  /** Importe del renglón con IVA, antes del descuento del comprobante. */
  subtotal: number;
  /** El mismo importe con el descuento prorrateado (los renglones suman el total, R6). */
  subtotalConDescuento: number;
}

export interface FacturaLeida {
  id: number;
  tipo: number;
  /** "Factura A", "Presupuesto", "Remito". */
  tipoTexto: string;
  /** `A`, `B` o `C`; `null` en un presupuesto o remito (`TIENDA-7`). */
  letra: "A" | "B" | "C" | null;
  /** Factura fiscal: `false` con presupuesto o remito (la compra va sin datos de factura, D7). */
  esFiscal: boolean;
  /** Punto de venta de ARCA; `null` si todavía no tiene CAE. */
  puntoVenta: number | null;
  /** Número como se muestra: con CAE, el de ARCA (`00004567`); si no, el interno. */
  numero: string;
  /** `0003-00004567` con CAE; si no, solo el número. */
  numeroTexto: string;
  fecha: Date;
  total: number;
  renglones: RenglonLeido[];
}

export interface NotaCreditoLeida {
  id: number;
  /** De dónde sale: la parada (spec 11), la anulación o la diferencia aceptada (D11). */
  origen: "PARADA" | "ANULACION" | "DIFERENCIA";
  /** `true` si es una devolución no fiscal (presupuesto o remito). */
  esDevolucion: boolean;
  tipoTexto: string;
  puntoVenta: number | null;
  numero: string;
  numeroTexto: string;
  fecha: Date;
  total: number;
  renglones: RenglonLeido[];
}

/** Una NC o devolución que espera la caja del proveedor (spec 11, D15). */
export interface NcPorEmitirLeida {
  id: number;
  paradaId: number | null;
  esDevolucion: boolean;
  /** Acredita el comprobante entero (anulación). */
  anulacion: boolean;
  esperaArca: boolean;
  renglones: { detalleId: number; articuloId: number; cantidad: number }[];
  /** `false` si lo guardado no tiene la forma esperada (no se puede contar lo que cubre). */
  legible: boolean;
}

export interface FormaDeCobro {
  tipoPago: number;
  medio: string;
  monto: number;
}

/** Un cobro del proveedor aplicado a la factura. */
export interface CobroLeido {
  /** Id del recibo; `null` si se cobró al facturar (no hay recibo aparte). */
  id: number | null;
  fecha: Date;
  /** El medio de mayor monto. */
  tipoPago: number;
  medio: string;
  monto: number;
  formas: FormaDeCobro[];
  alFacturar: boolean;
}

export interface LecturaFactura {
  pedido: PedidoRecepcionLeido;
  /** `null` si el pedido todavía no está facturado (o la factura se dio de baja). */
  factura: FacturaLeida | null;
  /** NC y devoluciones emitidas sobre esa factura (sin repetir). */
  notasCredito: NotaCreditoLeida[];
  /** NC y devoluciones que esperan la caja del proveedor. */
  ncPorEmitir: NcPorEmitirLeida[];
  /** Cobros aplicados a la factura, del más viejo al más nuevo. */
  cobros: CobroLeido[];
  /** Estado de pago de la factura en la cuenta del proveedor (spec 11). */
  estadoPago: PagoFactura | null;
  /** `TIENDA-6`: el saldo de la tienda en la cuenta del proveedor ("Según Distribuidora Norte"). */
  saldoTienda: number;
}

// ---------------------------------------------------------------------------
// Armado de cada parte
// ---------------------------------------------------------------------------

const LETRA_POR_TIPO: Record<number, "A" | "B" | "C"> = {
  [TIPO_COMPROBANTE_VENTA.FACTURA_A]: "A",
  [TIPO_COMPROBANTE_VENTA.FACTURA_B]: "B",
  [TIPO_COMPROBANTE_VENTA.FACTURA_C]: "C",
};

type Numerico = number | string | { toString(): string };

/** Lo que leen los selects de factura y NC. */
interface ComprobanteLeidoDb {
  Id: bigint;
  TipoComprobante: number;
  Numero: number;
  Fecha: Date;
  Total: Numerico;
  FacturaElectronica: { Estado: string; PuntoVenta: number; CbteNumero: number | null } | null;
  DetalleComprobante: {
    ArticuloId: bigint | null;
    Cantidad: Numerico;
    Iva: Numerico;
    Precio: Numerico;
    SubTotal: Numerico;
  }[];
}

/**
 * Número como se muestra en Comprobantes (igual que `numeroDeLaFactura`): con CAE, el de ARCA con
 * su punto de venta; si no, el interno.
 */
function numeroDe(c: Pick<ComprobanteLeidoDb, "Numero" | "FacturaElectronica">): {
  puntoVenta: number | null;
  numero: string;
  numeroTexto: string;
} {
  const fe = c.FacturaElectronica;
  const conCae = fe?.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO && fe.CbteNumero != null;
  const numero = String(conCae ? fe.CbteNumero : c.Numero).padStart(8, "0");
  if (!conCae) return { puntoVenta: null, numero, numeroTexto: numero };
  return { puntoVenta: fe.PuntoVenta, numero, numeroTexto: `${String(fe.PuntoVenta).padStart(4, "0")}-${numero}` };
}

/** Renglones del comprobante con el descuento prorrateado: suman el total (R6). */
function renglonesDe(c: ComprobanteLeidoDb): RenglonLeido[] {
  const conDescuento = prorratearEnTotal(
    c.DetalleComprobante.map((d) => Number(d.SubTotal)),
    Number(c.Total),
  );
  return c.DetalleComprobante.map((d, i) => ({
    articuloId: d.ArticuloId === null ? null : Number(d.ArticuloId),
    cantidad: Number(d.Cantidad),
    iva: Number(d.Iva),
    precio: Number(d.Precio),
    subtotal: redondear2(Number(d.SubTotal)),
    subtotalConDescuento: conDescuento[i],
  }));
}

function armarFactura(c: ComprobanteLeidoDb): FacturaLeida {
  const letra = LETRA_POR_TIPO[c.TipoComprobante] ?? null;
  return {
    id: Number(c.Id),
    tipo: c.TipoComprobante,
    tipoTexto: TIPO_COMPROBANTE_VENTA_LABELS[c.TipoComprobante] ?? "Comprobante",
    letra,
    esFiscal: letra !== null,
    ...numeroDe(c),
    fecha: c.Fecha,
    total: redondear2(Number(c.Total)),
    renglones: renglonesDe(c),
  };
}

function armarNotaCredito(c: ComprobanteLeidoDb, origen: NotaCreditoLeida["origen"]): NotaCreditoLeida {
  const esDevolucion = c.TipoComprobante === TIPO_COMPROBANTE_VENTA.DEVOLUCION;
  return {
    id: Number(c.Id),
    origen,
    esDevolucion,
    tipoTexto: esDevolucion ? "Devolución" : "Nota de Crédito",
    ...numeroDe(c),
    fecha: c.Fecha,
    total: redondear2(Number(c.Total)),
    renglones: renglonesDe(c),
  };
}

/** Lo que guarda `PendienteCaja.Datos` de una NC por emitir (spec 11): solo lo que hace falta acá. */
const datosNcPorEmitirSchema = z.object({
  tipo: z.enum(["nota-credito", "devolucion"]),
  anulacion: z.boolean().optional(),
  renglones: z.array(
    z.object({ detalleId: z.number(), articuloId: z.number(), cantidad: z.number() }),
  ),
});

function armarNcPorEmitir(p: {
  Id: bigint;
  ParadaId: bigint | null;
  Datos: unknown;
  EsperaArca: boolean;
}): NcPorEmitirLeida {
  const datos = datosNcPorEmitirSchema.safeParse(p.Datos);
  return {
    id: Number(p.Id),
    paradaId: p.ParadaId === null ? null : Number(p.ParadaId),
    esDevolucion: datos.success ? datos.data.tipo === "devolucion" : false,
    anulacion: datos.success ? datos.data.anulacion === true : false,
    esperaArca: p.EsperaArca,
    renglones: datos.success ? datos.data.renglones : [],
    legible: datos.success,
  };
}

/** Los medios de un recibo, con el de mayor monto como principal. */
function armarCobro(
  id: number | null,
  fecha: Date,
  formas: { TipoPago: number; Monto: Numerico }[],
  alFacturar: boolean,
): CobroLeido {
  const lista: FormaDeCobro[] = formas.map((f) => ({
    tipoPago: f.TipoPago,
    medio: TIPO_PAGO_LABELS[f.TipoPago] ?? "Otro",
    monto: redondear2(Number(f.Monto)),
  }));
  const principal = [...lista].sort((a, b) => b.monto - a.monto)[0];
  return {
    id,
    fecha,
    tipoPago: principal?.tipoPago ?? TIPO_PAGO.EFECTIVO,
    medio: principal?.medio ?? TIPO_PAGO_LABELS[TIPO_PAGO.EFECTIVO],
    monto: redondear2(lista.reduce((s, f) => s + f.monto, 0)),
    formas: lista,
    alFacturar,
  };
}

/** Estado de pago de la factura, igual que `estadoPagoDeFactura` pero sobre el estado ya calculado. */
function pagoDeFactura(estado: EstadoCtaCte, facturaId: bigint): PagoFactura {
  const e = estado.estadosPago.find((x) => x.comprobanteId === Number(facturaId));
  if (!e) return { estado: "PAGADA", pendiente: 0 };
  return { estado: e.estado, pendiente: Math.max(e.pendiente, 0) };
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/**
 * Lo que la tienda necesita del proveedor para recibir un pedido (PD2): el pedido con las fotos de
 * sus renglones, la factura con sus renglones, las NC y devoluciones (de la parada, de la anulación
 * y de la diferencia aceptada) y las que esperan caja, los cobros aplicados a la factura con su
 * estado de pago, y el saldo de la tienda en la cuenta del proveedor.
 *
 * `tiendaTenantId` sale de la sesión. Si el pedido no es de esa tienda, 404 (R4). Los demás ids
 * (factura, NC, cliente, comercio del proveedor) salen del pedido ya filtrado, nunca de la entrada.
 */
export async function leerFacturaDelPedido(
  tx: DbRecepcion,
  params: { tiendaTenantId: bigint | number; pedidoId: bigint | number; hoy?: string },
): Promise<LecturaFactura> {
  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: BigInt(params.pedidoId), TiendaTenantId: BigInt(params.tiendaTenantId) },
    select: SELECT_PEDIDO_RECEPCION,
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  const proveedor = pedido.ProveedorTenantId;
  const facturaId = pedido.ComprobanteVentaId;

  // Las NC y devoluciones del pedido, sin repetir y recordando de dónde salen
  const origenDeNc = new Map<string, NotaCreditoLeida["origen"]>();
  for (const parada of pedido.Paradas) {
    if (parada.NotaCreditoId !== null) origenDeNc.set(parada.NotaCreditoId.toString(), "PARADA");
  }
  if (pedido.NotaCreditoId !== null && !origenDeNc.has(pedido.NotaCreditoId.toString())) {
    origenDeNc.set(pedido.NotaCreditoId.toString(), "ANULACION");
  }
  if (pedido.NotaCreditoDiferenciaId !== null) {
    origenDeNc.set(pedido.NotaCreditoDiferenciaId.toString(), "DIFERENCIA");
  }

  const [factura, notas, recibos, movimientos] = await Promise.all([
    facturaId === null
      ? null
      : tx.comprobante.findFirst({
          where: { Id: facturaId, TenantId: proveedor, EstaEliminado: false },
          select: SELECT_FACTURA,
        }),
    origenDeNc.size === 0
      ? []
      : tx.comprobante.findMany({
          where: {
            Id: { in: [...origenDeNc.keys()].map((id) => BigInt(id)) },
            TenantId: proveedor,
            EstaEliminado: false,
            TipoComprobante: { in: [...TIPOS_CREDITO_VENTA] },
          },
          orderBy: { Id: "asc" },
          select: SELECT_NOTA_CREDITO,
        }),
    facturaId === null
      ? []
      : tx.comprobante.findMany({
          where: {
            TenantId: proveedor,
            EstaEliminado: false,
            TipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
            Comprobante_CuentaCorriente: {
              ClienteId: pedido.PersonaClienteId,
              FacturaImputadaId: facturaId,
              EsperaFactura: false,
            },
          },
          orderBy: [{ Fecha: "asc" }, { Id: "asc" }],
          select: SELECT_COBRO,
        }),
    leerMovimientosCtaCte(tx, proveedor, [pedido.PersonaClienteId]),
  ]);

  const cuenta = estadoCuentaCorriente(
    movimientos.get(pedido.PersonaClienteId.toString()) ?? [],
    params.hoy ?? hoyArgentina(),
  );

  const cobros: CobroLeido[] = [];
  if (factura && factura.FormaPago.length > 0) {
    cobros.push(armarCobro(null, factura.Fecha, factura.FormaPago, true));
  }
  for (const recibo of recibos) cobros.push(armarCobro(Number(recibo.Id), recibo.Fecha, recibo.FormaPago, false));

  return {
    pedido: {
      id: Number(pedido.Id),
      estado: pedido.Estado,
      proveedorTenantId: Number(proveedor),
      sucursalEntregaId: pedido.SucursalEntregaId === null ? null : Number(pedido.SucursalEntregaId),
      recepcionConfirmada: pedido.RecepcionConfirmada,
      fechaRecepcion: pedido.FechaRecepcion,
      comprobanteCompraId: pedido.ComprobanteCompraId === null ? null : Number(pedido.ComprobanteCompraId),
      estadoDiferencia: pedido.EstadoDiferencia,
      comentarioRechazo: pedido.ComentarioRechazo,
      recepcionContada: pedido.RecepcionContada,
      fechaConteo: pedido.FechaConteo,
      renglones: pedido.Detalles.map((d) => ({
        detalleId: Number(d.Id),
        articuloId: Number(d.ArticuloId),
        codigo: d.CodigoSnapshot,
        descripcion: d.DescripcionSnapshot,
        codigoBarra: d.CodigoBarraSnapshot,
        codigoBarraGenerado: d.CodigoBarraGeneradoSnapshot,
        unidadVenta: { nombre: d.NombreUnidadVentaSnapshot, unidades: d.UnidadesPorBultoSnapshot },
        precioUnitario: Number(d.PrecioUnitario),
        cantidadFacturada: Number(d.CantidadFacturada),
        cantidadEntregada: d.CantidadEntregada === null ? null : Number(d.CantidadEntregada),
        cantidadRecibida: d.CantidadRecibida === null ? null : Number(d.CantidadRecibida),
        motivo: d.MotivoDiferenciaRecepcion,
        comentario: d.ComentarioRecepcion,
      })),
    },
    factura: factura ? armarFactura(factura) : null,
    notasCredito: notas.map((n) => armarNotaCredito(n, origenDeNc.get(n.Id.toString()) ?? "PARADA")),
    ncPorEmitir: pedido.PendientesCaja.map(armarNcPorEmitir),
    cobros,
    estadoPago: factura && facturaId !== null ? pagoDeFactura(cuenta, facturaId) : null,
    saldoTienda: redondear2(cuenta.saldo),
  };
}

// La compra parecida (D19) es una lectura de la propia tienda: vive en `comprasTienda.ts`.
// Se re-exporta para no cambiar el import de `pantalla.ts`.
export { buscarCompraParecida } from "./comprasTienda";
