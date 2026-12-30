/**
 * Representación de un comprobante de venta (SPEC-COMP-002, D7): un objeto
 * plano y serializable (solo números y strings, sin Decimal ni BigInt) con todo
 * lo que dibujan el PDF A4 y la página pública del link para compartir.
 *
 * - Comercio, cliente, leyenda fiscal y pie: de la foto (`datosImpresion`).
 * - Renglones, pagos, totales y CAE: de la base, siempre filtrando por comercio.
 * - Factura A con CAE: el IVA sale de `FacturaElectronicaIva`, tal como se
 *   informó a ARCA. Sin CAE se calcula con la misma regla que el ticket.
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  ESTADO_FACTURA_ELECTRONICA,
  IVA_AFIP_A_PORCENTAJE,
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
  TIPOS_COMPROBANTE_FISCAL,
  getCbteTipoNotaCredito,
  getCbteTipoNotaDebito,
} from "@/lib/constants/afip";
import {
  datosImpresionDeComprobante,
  type DatosImpresionRespuesta,
} from "./datosImpresion";
import {
  numeroDeLaFactura,
  SELECT_COMPROBANTE_PEDIDO,
  tipoDeLaFactura,
} from "@/lib/pedidos/facturaDelPedido";
import { formatearNumeroPedido } from "@/lib/pedidos/numero";
import { diaComprobante } from "./fechaComprobante";
import { armarUrlQrArca } from "./qrArca";
import { discriminarIvaFacturaA } from "./discriminacionIva";

/** Un renglón del comprobante. En la letra A, precio y subtotal van sin IVA. */
export interface RenglonRepresentacion {
  codigo: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  /** Alícuota de IVA del renglón, en porcentaje. */
  alicuota: number;
  subtotal: number;
}

/** IVA discriminado de una alícuota (solo letra A). */
export interface IvaAlicuota {
  alicuota: number;
  base: number;
  importe: number;
}

export interface TotalesRepresentacion {
  /** En la letra A es el neto, antes del descuento. */
  subtotal: number;
  /** En la letra A es el descuento llevado a neto. */
  descuento: number;
  total: number;
  /** Solo letra A: neto gravado, ya con el descuento. */
  netoGravado: number | null;
  /** Solo letra A: IVA por alícuota. */
  iva: IvaAlicuota[] | null;
}

export interface ArcaRepresentacion {
  cae: string;
  /** Vencimiento del CAE (AAAA-MM-DD), si ARCA lo informó. */
  vencimientoCae: string | null;
  /** URL del QR de ARCA (RG 4291). */
  urlQr: string;
}

export interface RepresentacionComprobante {
  comprobanteId: number;
  /** "FACTURA", "NOTA DE CRÉDITO", "NOTA DE DÉBITO", "PRESUPUESTO", "REMITO", "REMITO DE ENTREGA", "DEVOLUCIÓN" o "RECIBO". */
  tipo: string;
  /** Letra de la factura (la de la factura asociada en las notas); null en presupuestos y remitos. */
  letra: "A" | "B" | "C" | null;
  /** Código del comprobante en ARCA (1, 6, 11, 3, 8, 13, 2, 7, 12); null si no tiene. */
  codigoArca: number | null;
  /** Punto de venta de ARCA; null si no hay CAE. */
  puntoVenta: number | null;
  /** Número de ARCA si hay CAE; si no, el interno. */
  numero: number;
  /** "0001-00000123" (o solo "00000123" sin punto de venta). */
  numeroCompleto: string;
  /** Día de emisión (AAAA-MM-DD, hora Argentina). */
  fecha: string;
  /** Foto de los datos de impresión, con su origen. */
  datos: DatosImpresionRespuesta;
  renglones: RenglonRepresentacion[];
  /** Null en un remito de entrega: no es una venta. */
  condicionVenta: "Contado" | "Cuenta corriente" | null;
  totales: TotalesRepresentacion;
  /** Null si el comprobante no tiene CAE. */
  arca: ArcaRepresentacion | null;
  leyendaFiscal: string | null;
  /** "Documento no válido como factura" (presupuestos, remitos y devoluciones) o "Comprobante no válido como factura" (R4). */
  leyendaNoValida: string | null;
  /** A qué comprobante corrige ("Devolución del Presupuesto N.º 00000120") o qué paga un recibo. */
  referencia: string | null;
  pie: string | null;
  /** URL del logo si el comercio lo tiene activado. */
  logo: string | null;
  /** Solo en un recibo de cobro de la calle: con qué pagó. No tiene renglones (SPEC-CALLE-003 D8). */
  medios?: { medio: string; monto: number }[];
}

const NOMBRE_MEDIO: Record<number, string> = {
  [TIPO_PAGO.EFECTIVO]: "Efectivo",
  [TIPO_PAGO.TRANSFERENCIA]: "Transferencia",
  [TIPO_PAGO.CHEQUE]: "Cheque",
};

const LETRA_POR_TIPO_FACTURA: Record<number, "A" | "B" | "C"> = {
  [TIPO_COMPROBANTE_VENTA.FACTURA_A]: "A",
  [TIPO_COMPROBANTE_VENTA.FACTURA_B]: "B",
  [TIPO_COMPROBANTE_VENTA.FACTURA_C]: "C",
};

const DOCE_HORAS_MS = 12 * 60 * 60 * 1000;

/** Redondea a centavos. */
function redondear(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Vencimiento del CAE (AAAA-MM-DD). Se guarda como medianoche del servidor
 * (UTC en producción, hora Argentina en desarrollo): sumando 12 horas queda en
 * el mismo día en ambos casos.
 */
function diaVencimiento(fecha: Date | null): string | null {
  if (!fecha) return null;
  return diaComprobante(new Date(new Date(fecha).getTime() + DOCE_HORAS_MS));
}

/** "0001-00000123", o solo el número si no hay punto de venta. */
function formatearNumero(puntoVenta: number | null, numero: number): string {
  const nro = String(numero).padStart(8, "0");
  return puntoVenta ? `${String(puntoVenta).padStart(4, "0")}-${nro}` : nro;
}

/**
 * Arma la representación de un comprobante de venta de ese comercio.
 * Lanza `notFound` si no existe para él o no es de un tipo que se represente.
 */
export async function armarRepresentacion(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<RepresentacionComprobante> {
  const comprobante = await prisma.comprobante.findFirst({
    where: { Id: comprobanteId, TenantId: tenantId },
    select: {
      Id: true,
      Fecha: true,
      Numero: true,
      SubTotal: true,
      Descuento: true,
      Total: true,
      TipoComprobante: true,
      DetalleComprobante: {
        where: { EstaEliminado: false, TenantId: tenantId },
        orderBy: { Id: "asc" },
        select: {
          Codigo: true,
          Descripcion: true,
          Cantidad: true,
          Iva: true,
          Precio: true,
          SubTotal: true,
        },
      },
      FormaPago: {
        where: { EstaEliminado: false, TenantId: tenantId },
        orderBy: { Id: "asc" },
        select: { TipoPago: true, Monto: true },
      },
      // El recibo de un cobro en la calle: a qué se aplica
      Comprobante_CuentaCorriente: {
        select: {
          RendicionCalleId: true,
          FacturaImputada: { select: SELECT_COMPROBANTE_PEDIDO },
          PedidoB2B: { select: { NumeroPedido: true } },
        },
      },
      FacturaElectronica: {
        select: {
          Estado: true,
          CAE: true,
          CAEFchVto: true,
          CbteTipo: true,
          CbteNumero: true,
          PuntoVenta: true,
          Detalles: {
            select: { IvaAfipId: true, BaseImponible: true, Importe: true },
            orderBy: { IvaAfipId: "asc" },
          },
        },
      },
      // Las notas toman la letra de la factura que corrigen
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        select: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            select: { TipoComprobante: true },
          },
        },
      },
      Comprobante_NotaDebito: {
        select: { FacturaAsociada: { select: { TipoComprobante: true } } },
      },
      // La devolución cita el presupuesto o remito que corrige
      Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: {
        select: {
          Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante: {
            select: { TipoComprobante: true, Numero: true },
          },
        },
      },
    },
  });
  if (!comprobante) throw createError.notFound("Comprobante no encontrado");

  const tipoLocal = comprobante.TipoComprobante;
  const esNotaCredito = tipoLocal === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO;
  const esNotaDebito = tipoLocal === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO;
  const esDevolucion = tipoLocal === TIPO_COMPROBANTE_VENTA.DEVOLUCION;
  const esRemitoEntrega = tipoLocal === TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA;
  const esFactura = tipoLocal in LETRA_POR_TIPO_FACTURA;
  const recibo =
    tipoLocal === TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE &&
    comprobante.Comprobante_CuentaCorriente?.RendicionCalleId != null
      ? comprobante.Comprobante_CuentaCorriente
      : null;
  // No fiscales: sin letra, CAE ni QR, con la leyenda de "no válido"
  const esNoFiscal =
    recibo !== null ||
    tipoLocal === TIPO_COMPROBANTE_VENTA.PRESUPUESTO ||
    tipoLocal === TIPO_COMPROBANTE_VENTA.REMITO ||
    esRemitoEntrega ||
    esDevolucion;

  let tipo: string;
  if (esFactura) tipo = "FACTURA";
  else if (esNotaCredito) tipo = "NOTA DE CRÉDITO";
  else if (esNotaDebito) tipo = "NOTA DE DÉBITO";
  else if (tipoLocal === TIPO_COMPROBANTE_VENTA.PRESUPUESTO) tipo = "PRESUPUESTO";
  else if (tipoLocal === TIPO_COMPROBANTE_VENTA.REMITO) tipo = "REMITO";
  else if (esRemitoEntrega) tipo = "REMITO DE ENTREGA";
  else if (esDevolucion) tipo = "DEVOLUCIÓN";
  else if (recibo) tipo = "RECIBO";
  else throw createError.notFound("Comprobante no encontrado");

  // "Devolución del Presupuesto N.º 00000120": el origen es un presupuesto o un remito
  let referencia: string | null = null;
  if (esDevolucion) {
    const origen =
      comprobante.Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante
        ?.Comprobante_Comprobante_Devolucion_ComprobanteIdToComprobante;
    if (origen) {
      const nombreOrigen =
        origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.REMITO ? "Remito" : "Presupuesto";
      referencia = `Devolución del ${nombreOrigen} N.º ${formatearNumero(null, origen.Numero)}`;
    }
  }

  if (recibo) {
    const { FacturaImputada: factura, PedidoB2B: pedido } = recibo;
    if (factura) referencia = `Pago de ${tipoDeLaFactura(factura)} N.º ${numeroDeLaFactura(factura)}`;
    else referencia = pedido ? `Pago del pedido ${formatearNumeroPedido(pedido.NumeroPedido)}` : "Pago a cuenta";
  }

  // Tipo local de la factura que define la letra
  const tipoFactura = esFactura
    ? tipoLocal
    : esNotaCredito
      ? comprobante
          .Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
          ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante
          .TipoComprobante
      : esNotaDebito
        ? comprobante.Comprobante_NotaDebito?.FacturaAsociada.TipoComprobante
        : undefined;
  const letra = tipoFactura ? (LETRA_POR_TIPO_FACTURA[tipoFactura] ?? null) : null;

  const fe = comprobante.FacturaElectronica;
  const tieneCae = !!fe?.CAE && fe.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO;

  // Código en ARCA: el informado si hay CAE; si no, el que le corresponde
  let codigoArca: number | null = null;
  if (tieneCae && fe) codigoArca = fe.CbteTipo;
  else if (esFactura) codigoArca = TIPO_COMPROBANTE_LOCAL_A_AFIP[tipoLocal] ?? null;
  else if (tipoFactura && esNotaCredito) codigoArca = getCbteTipoNotaCredito(tipoFactura);
  else if (tipoFactura && esNotaDebito) codigoArca = getCbteTipoNotaDebito(tipoFactura);

  const puntoVenta = tieneCae && fe ? fe.PuntoVenta : null;
  // CbteNumero es opcional desde FISC-003; una FE con CAE siempre lo tiene.
  const numero = (tieneCae && fe ? fe.CbteNumero : null) ?? comprobante.Numero;

  const datos = await datosImpresionDeComprobante(comprobanteId, tenantId);

  const configuracion = await prisma.configuracion.findFirst({
    where: { TenantId: tenantId, EstaEliminado: false },
    select: { Foto: true, ShowFoto: true },
  });
  const logo =
    configuracion?.ShowFoto && configuracion.Foto ? configuracion.Foto : null;

  // Renglones y totales, con IVA incluido tal como están guardados
  const renglonesBase = comprobante.DetalleComprobante.map((r) => ({
    codigo: r.Codigo,
    descripcion: r.Descripcion,
    cantidad: Number(r.Cantidad),
    alicuota: Number(r.Iva),
    precio: Number(r.Precio),
    subtotal: Number(r.SubTotal),
  }));
  const subtotal = Number(comprobante.SubTotal);
  const descuento = Number(comprobante.Descuento);
  const total = Number(comprobante.Total);

  let renglones: RenglonRepresentacion[];
  let totales: TotalesRepresentacion;

  if (letra === "A") {
    // La letra A discrimina el IVA: renglones y subtotal van en neto
    const calculo = discriminarIvaFacturaA(
      renglonesBase.map((r) => ({ subtotal: r.subtotal, porcentaje: r.alicuota })),
      subtotal,
      descuento,
    );
    renglones = renglonesBase.map((r, i) => {
      const neto = calculo.subtotalesNetos[i];
      return {
        codigo: r.codigo,
        descripcion: r.descripcion,
        cantidad: r.cantidad,
        precioUnitario: redondear(r.cantidad > 0 ? neto / r.cantidad : neto),
        alicuota: r.alicuota,
        subtotal: redondear(neto),
      };
    });

    let iva: IvaAlicuota[];
    let netoGravado: number;
    if (tieneCae && fe && fe.Detalles.length > 0) {
      // Tal como se informó a ARCA
      iva = fe.Detalles.map((d) => ({
        alicuota: IVA_AFIP_A_PORCENTAJE[d.IvaAfipId] ?? 0,
        base: Number(d.BaseImponible),
        importe: Number(d.Importe),
      }));
      netoGravado = redondear(iva.reduce((acc, d) => acc + d.base, 0));
    } else {
      iva = Object.keys(calculo.ivaPorAlicuota)
        .map(Number)
        .sort((a, b) => a - b)
        .map((alicuota) => ({
          alicuota,
          base: redondear(calculo.basePorAlicuota[alicuota]),
          importe: redondear(calculo.ivaPorAlicuota[alicuota]),
        }));
      netoGravado = redondear(calculo.subtotalNeto - calculo.descuentoNeto);
    }

    totales = {
      subtotal: redondear(calculo.subtotalNeto),
      descuento: redondear(calculo.descuentoNeto),
      total,
      netoGravado,
      iva,
    };
  } else {
    renglones = renglonesBase.map((r) => ({
      codigo: r.codigo,
      descripcion: r.descripcion,
      cantidad: r.cantidad,
      precioUnitario: r.precio,
      alicuota: r.alicuota,
      subtotal: r.subtotal,
    }));
    totales = { subtotal, descuento, total, netoGravado: null, iva: null };
  }

  const condicionVenta = esRemitoEntrega
    ? null
    : comprobante.FormaPago.some((p) => p.TipoPago === TIPO_PAGO.CUENTA_CORRIENTE)
      ? "Cuenta corriente"
      : "Contado";

  const arca: ArcaRepresentacion | null =
    tieneCae && fe && fe.CAE
      ? {
          cae: fe.CAE,
          vencimientoCae: diaVencimiento(fe.CAEFchVto),
          urlQr: armarUrlQrArca({
            cuit: datos.emisor.cuit,
            puntoVenta: fe.PuntoVenta,
            cbteNro: numero,
            tipoCbte: fe.CbteTipo,
            importe: total,
            moneda: "PES",
            cae: fe.CAE,
            fechaEmision: comprobante.Fecha,
          }),
        }
      : null;

  const esFiscal = (TIPOS_COMPROBANTE_FISCAL as readonly number[]).includes(tipoLocal);
  let leyendaNoValida: string | null = null;
  if (esNoFiscal) leyendaNoValida = "Documento no válido como factura";
  else if (esFiscal && !tieneCae) leyendaNoValida = "Comprobante no válido como factura";

  return {
    comprobanteId: Number(comprobante.Id),
    tipo,
    letra,
    codigoArca,
    puntoVenta,
    numero,
    numeroCompleto: formatearNumero(puntoVenta, numero),
    fecha: diaComprobante(comprobante.Fecha),
    datos,
    renglones,
    condicionVenta,
    totales,
    arca,
    leyendaFiscal: datos.leyendaFiscal,
    leyendaNoValida,
    referencia,
    pie: datos.pie,
    logo,
    ...(recibo && {
      medios: comprobante.FormaPago.map((f) => ({
        medio: NOMBRE_MEDIO[f.TipoPago] ?? "Otro medio",
        monto: Number(f.Monto),
      })),
    }),
  };
}
