/**
 * Lo que el detalle del pedido cuenta de su entrega (SPEC-PROV-008, D5 a D8, D15, D18): la carga,
 * el resultado, la nota de crédito y el cobro, armados con la línea de tiempo, y los pendientes
 * para la caja. Funciones puras, seguras para el navegador.
 */
import { formatearPesos } from "@/lib/pedidos/numero";
import { textoCantidad } from "@/lib/stock/cantidad";
import { TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import type { EventoPedido } from "./tipos";

/** Un hecho de la entrega, con su fecha y el detalle que dejó el servidor. */
export interface HechoEntrega {
  id: number;
  fecha: string;
  usuario: string | null;
  detalle: string | null;
}

export interface ResumenEntrega {
  /** Id de la carga más reciente en la que estuvo el pedido (para el link). */
  repartoId: number | null;
  /** Salió en una carga (evento `ARMAR_CARGA`). */
  salio: HechoEntrega | null;
  /** El último resultado: entregado, parcial, en el local, no entregado o anulado. */
  resultado: (HechoEntrega & { accion: string; texto: string }) | null;
  /** Notas de crédito o devoluciones emitidas. */
  ncEmitidas: HechoEntrega[];
  /** NC que quedaron por emitir y todavía no se resolvieron. */
  ncPorEmitir: HechoEntrega[];
  /** Cobros registrados. */
  cobros: HechoEntrega[];
  /** Hay algo que mostrar. */
  hayDatos: boolean;
}

const RESULTADOS: Record<string, string> = {
  ENTREGAR: "Entregado",
  ENTREGAR_PARCIAL: "Entregado parcial",
  ENTREGAR_EN_LOCAL: "Entregado en el local",
  NO_ENTREGAR: "No entregado",
  ANULAR: "Pedido anulado",
};

const hecho = (e: EventoPedido): HechoEntrega => ({
  id: e.id,
  fecha: e.fecha,
  usuario: e.usuario,
  detalle: e.detalle,
});

/**
 * Arma el resumen de la entrega con los eventos (del más viejo al más nuevo). Una corrección
 * (`DESHACER_ENTREGA`) descarta el resultado anterior; una NC emitida resuelve la "por emitir"
 * más vieja.
 */
export function resumenEntregaDePedido(eventos: readonly EventoPedido[]): ResumenEntrega {
  let repartoId: number | null = null;
  let salio: HechoEntrega | null = null;
  let resultado: ResumenEntrega["resultado"] = null;
  const ncEmitidas: HechoEntrega[] = [];
  let ncPorEmitir: HechoEntrega[] = [];
  const cobros: HechoEntrega[] = [];

  for (const e of eventos) {
    if (e.repartoId !== null) repartoId = e.repartoId;
    switch (e.accion) {
      case "ARMAR_CARGA":
        salio = hecho(e);
        break;
      case "QUITAR_DE_CARGA":
        salio = null;
        break;
      case "ENTREGAR":
      case "ENTREGAR_PARCIAL":
      case "ENTREGAR_EN_LOCAL":
      case "NO_ENTREGAR":
      case "ANULAR":
        resultado = { ...hecho(e), accion: e.accion, texto: RESULTADOS[e.accion] };
        break;
      case "DESHACER_ENTREGA":
        resultado = null;
        break;
      case "NC_EMITIDA":
        ncEmitidas.push(hecho(e));
        // La que esperaba a la caja y ya se emitió deja de estar pendiente
        ncPorEmitir = ncPorEmitir.slice(1);
        break;
      case "NC_POR_EMITIR":
        ncPorEmitir.push(hecho(e));
        break;
      case "COBRO_REGISTRADO":
        cobros.push(hecho(e));
        break;
    }
  }

  return {
    repartoId,
    salio,
    resultado,
    ncEmitidas,
    ncPorEmitir,
    cobros,
    hayDatos:
      repartoId !== null ||
      salio !== null ||
      resultado !== null ||
      ncEmitidas.length > 0 ||
      ncPorEmitir.length > 0 ||
      cobros.length > 0,
  };
}

/* --------------------------- Pendientes de la caja --------------------------- */

/** Un pendiente de `GET /api/caja/pendientes-entregas` (SPEC-PROV-008, D15). */
export interface PendienteCajaDto {
  id: number;
  tipo: "NC_POR_EMITIR" | "COBRO_POR_REGISTRAR";
  estado: "PENDIENTE" | "RESUELTO" | "DESCARTADO";
  pedidoId: number;
  numeroPedido: string;
  cliente: string;
  paradaId: number | null;
  /** `renglones` en una NC; `monto` y `formasPago` en un cobro (JSON guardado por el servidor). */
  datos: unknown;
  /** La NC espera a que ARCA autorice la factura. */
  esperaArca: boolean;
  fechaCreacion: string;
  fechaResuelto: string | null;
  comprobanteId: number | null;
}

export interface RespuestaPendientes {
  data: PendienteCajaDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

export const TITULO_PENDIENTE: Record<PendienteCajaDto["tipo"], string> = {
  NC_POR_EMITIR: "NC por emitir",
  COBRO_POR_REGISTRAR: "Cobro por registrar",
};

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor);

const numeroODefecto = (valor: unknown): number => (typeof valor === "number" && Number.isFinite(valor) ? valor : 0);

/** "2 × Coca-Cola 1,5 L" para cada renglón de una NC pendiente; vacío si no hay datos legibles. */
export function renglonesDeNcPendiente(datos: unknown): string[] {
  if (!esObjeto(datos) || !Array.isArray(datos.renglones)) return [];
  return datos.renglones.flatMap((r) => {
    if (!esObjeto(r) || typeof r.descripcion !== "string") return [];
    const cantidad = numeroODefecto(r.cantidad);
    return [`${textoCantidad(cantidad)} × ${r.descripcion}`];
  });
}

/** `true` si la NC por emitir es por el total del pedido (anulación). */
export function esAnulacionPendiente(datos: unknown): boolean {
  return esObjeto(datos) && datos.anulacion === true;
}

/** "$124.630 (Efectivo)" o "$124.630 (Efectivo $100.000 + Transferencia $24.630)". */
export function textoCobroPendiente(datos: unknown): string {
  if (!esObjeto(datos)) return "Cobro por registrar";
  const monto = numeroODefecto(datos.monto);
  const formas = Array.isArray(datos.formasPago)
    ? datos.formasPago.flatMap((f) => {
        if (!esObjeto(f)) return [];
        const medio = TIPO_PAGO_LABELS[numeroODefecto(f.tipoPago)] ?? "Otro medio";
        return [{ medio, monto: numeroODefecto(f.monto) }];
      })
    : [];
  if (formas.length === 0) return formatearPesos(monto);
  if (formas.length === 1) return `${formatearPesos(monto)} (${formas[0].medio})`;
  return `${formatearPesos(monto)} (${formas.map((f) => `${f.medio} ${formatearPesos(f.monto)}`).join(" + ")})`;
}

/** Línea que describe un pendiente: lo que hay que emitir o registrar. */
export function textoDePendiente(p: Pick<PendienteCajaDto, "tipo" | "datos">): string {
  if (p.tipo === "COBRO_POR_REGISTRAR") return textoCobroPendiente(p.datos);
  if (esAnulacionPendiente(p.datos)) return "Nota de crédito por el total del pedido";
  const renglones = renglonesDeNcPendiente(p.datos);
  return renglones.length > 0 ? renglones.join(", ") : "Nota de crédito por la diferencia";
}

/* ------------------------ Resolver un pendiente (Caja) ------------------------ */

/** Respuesta de `PATCH /api/caja/pendientes-entregas { accion: "RESOLVER" }`. */
export interface ResultadoResolverPendiente {
  pendienteId: number;
  tipo: PendienteCajaDto["tipo"];
  pedidoId: number;
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    enviarAArca: boolean;
    fiscal?: { estadoVisible?: EstadoVisibleFiscal; mensaje?: string; cae?: string };
  } | null;
  cobro: { aplicadoId: number | null; aplicado: number; excedenteId: number | null; excedente: number } | null;
  bajas: number;
}

/** Medios de un cobro por registrar, para que la caja corrija lo que se cobró de verdad. */
export interface MedioDeCobro {
  tipoPago: number;
  monto: number;
  chequeId?: number;
}

/** Medios guardados en un cobro por registrar (los que no se entienden se descartan). */
export function mediosDeCobroPendiente(datos: unknown): MedioDeCobro[] {
  if (!esObjeto(datos) || !Array.isArray(datos.formasPago)) return [];
  return datos.formasPago.flatMap((f) => {
    if (!esObjeto(f)) return [];
    const tipoPago = numeroODefecto(f.tipoPago);
    if (tipoPago <= 0) return [];
    return [
      {
        tipoPago,
        monto: numeroODefecto(f.monto),
        ...(typeof f.chequeId === "number" ? { chequeId: f.chequeId } : {}),
      },
    ];
  });
}

/** Nombre del medio de cobro ("Efectivo", "Transferencia"). */
export function nombreDeMedio(tipoPago: number): string {
  return TIPO_PAGO_LABELS[tipoPago] ?? "Otro medio";
}

/** Texto de lo que pasó con el cobro: lo aplicado a la factura y lo que fue a cuenta. */
export function textoCobroResuelto(cobro: NonNullable<ResultadoResolverPendiente["cobro"]>): string {
  const partes: string[] = [];
  if (cobro.aplicado > 0) partes.push(`${formatearPesos(cobro.aplicado)} aplicados a la factura`);
  if (cobro.excedente > 0) partes.push(`${formatearPesos(cobro.excedente)} a cuenta`);
  return partes.length > 0 ? `Cobro registrado: ${partes.join(" y ")}.` : "Cobro registrado.";
}
