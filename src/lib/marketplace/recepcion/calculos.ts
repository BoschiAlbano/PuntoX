/**
 * Cálculos de la recepción en la tienda (SPEC-PROV-009, PD3): asociación (D3), factor (D4),
 * costo (D5), unidades que entran (R2), reparto de la factura (R6), pago sugerido (D8), avisos de
 * costo (D17), validación de lo recibido (R8, D22) y diferencia informable (D10).
 *
 * Funciones puras, sin base de datos: reciben los datos ya leídos (ver `lectura.ts`). Todo pasa
 * por `Number()` y se redondea a centavos; las cantidades, a 3 decimales (`ArticuloStock.Stock`
 * es `Decimal(18, 3)`).
 */
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { formatearPesos } from "@/lib/pedidos/numero";
import { redondear2 } from "../importes";
import { redondearCantidad } from "@/lib/stock/cantidad";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Q7: desde qué variación del costo se avisa (10 %, fijo para todas las tiendas). */
export const UMBRAL_AVISO_COSTO_PORCENTAJE = 10;

/** Motivos que puede elegir la tienda (`MotivoDiferenciaRecepcion`). */
export const MOTIVOS_RECEPCION = ["FALTANTE", "ROTURA", "VENCIDO", "ERROR_PEDIDO", "OTRO"] as const;
export type MotivoRecepcion = (typeof MOTIVOS_RECEPCION)[number];

/** D1: estados del pedido en los que la tienda puede contar y confirmar. */
export const ESTADOS_RECIBIBLES = ["EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL"] as const;

/** Un importe a centavos enteros (evita errores de coma flotante). */
const aCentavos = (monto: number): number => Math.round(Number(monto) * 100);

/** Número finito, o 0. */
const numero = (valor: unknown): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

// ---------------------------------------------------------------------------
// D3 — Asociación
// ---------------------------------------------------------------------------

/** La asociación guardada en la tienda (`AsociacionArticuloProveedor`). */
export interface AsociacionGuardada {
  articuloId: number;
  factor: number;
}

/** Un artículo de la tienda con su código de barras. */
export interface ArticuloTiendaConCodigo {
  id: number;
  codigoBarra: string | null;
}

export type ResultadoAsociacion =
  | { origen: "ASOCIACION"; articuloId: number; factor: number }
  | { origen: "CODIGO_BARRAS"; articuloId: number; factor: null }
  | { origen: "SIN_ASOCIAR"; articuloId: null; factor: null };

/**
 * D3: para cada renglón se busca, en orden: la asociación guardada; un artículo de la tienda con
 * el mismo código de barras (solo si el del proveedor no es autogenerado); si no hay, "SIN_ASOCIAR".
 * Con más de un artículo con el mismo código, gana el de menor id.
 */
export function resolverAsociacion(params: {
  asociacion?: AsociacionGuardada | null;
  /** `CodigoBarraSnapshot` del renglón del pedido. */
  codigoBarra: string | null | undefined;
  /** `CodigoBarraGeneradoSnapshot`: el código lo inventó el sistema del proveedor. */
  codigoBarraGenerado: boolean;
  articulosTienda: readonly ArticuloTiendaConCodigo[];
}): ResultadoAsociacion {
  if (params.asociacion) {
    return {
      origen: "ASOCIACION",
      articuloId: params.asociacion.articuloId,
      factor: params.asociacion.factor,
    };
  }
  const codigo = params.codigoBarra?.trim();
  if (codigo && !params.codigoBarraGenerado) {
    const coincidentes = params.articulosTienda
      .filter((a) => a.codigoBarra?.trim() === codigo)
      .sort((a, b) => a.id - b.id);
    if (coincidentes.length > 0) {
      return { origen: "CODIGO_BARRAS", articuloId: coincidentes[0].id, factor: null };
    }
  }
  return { origen: "SIN_ASOCIAR", articuloId: null, factor: null };
}

// ---------------------------------------------------------------------------
// D4 — Factor, D5 — Costo, R2 — Unidades
// ---------------------------------------------------------------------------

/**
 * D4: el factor que se sugiere. El de la asociación guardada; si no hay, las unidades por bulto de
 * la foto del renglón (mayor que 0, a 3 decimales); si no, 1.
 */
export function factorSugerido(params: {
  factorAsociacion?: number | null;
  unidadesPorBulto?: number | null;
}): number {
  const guardado = numero(params.factorAsociacion);
  if (guardado > 0) return redondearCantidad(guardado);
  const bulto = redondearCantidad(numero(params.unidadesPorBulto));
  return bulto > 0 ? bulto : 1;
}

/**
 * D5: costo por unidad de la tienda = lo que se pagó por el renglón (con IVA y con el descuento
 * prorrateado) ÷ lo facturado ÷ factor, a centavos. Sin percepciones. 0 si falta la cantidad o el factor.
 */
export function costoPorUnidad(params: {
  subtotalFacturado: number;
  cantidadFacturada: number;
  factor: number;
}): number {
  const cantidad = numero(params.cantidadFacturada);
  const factor = numero(params.factor);
  if (cantidad <= 0 || factor <= 0) return 0;
  return redondear2(numero(params.subtotalFacturado) / cantidad / factor);
}

/** R2: las unidades de la tienda que entran al stock = recibido × factor (a 3 decimales). */
export function unidadesQueEntran(cantidadRecibida: number, factor: number): number {
  return redondearCantidad(numero(cantidadRecibida) * numero(factor));
}

// ---------------------------------------------------------------------------
// R6 — Montos de la factura
// ---------------------------------------------------------------------------

/**
 * R6: ajusta los subtotales para que sumen exactamente `total`; el centavo (o los pocos centavos)
 * de diferencia va al último renglón. Lista vacía → lista vacía.
 */
export function repartirTotal(subtotales: readonly number[], total: number): number[] {
  if (subtotales.length === 0) return [];
  const centavos = subtotales.map(aCentavos);
  const suma = centavos.reduce((s, c) => s + c, 0);
  centavos[centavos.length - 1] += aCentavos(total) - suma;
  return centavos.map((c) => c / 100);
}

/**
 * Prorratea el descuento del comprobante en sus renglones: cada subtotal (con IVA, antes del
 * descuento) se lleva la misma proporción de `total` (lo que realmente se pagó) y el último ajusta
 * el centavo, así los renglones suman exactamente `total` (R6).
 */
export function prorratearEnTotal(subtotales: readonly number[], total: number): number[] {
  const suma = subtotales.reduce((s, v) => s + aCentavos(v), 0) / 100;
  if (suma <= 0) return repartirTotal(subtotales.map(() => 0), total);
  const factor = numero(total) / suma;
  return repartirTotal(subtotales.map((s) => redondear2(numero(s) * factor)), total);
}

// ---------------------------------------------------------------------------
// Lo facturado por artículo (D5, D17)
// ---------------------------------------------------------------------------

/** Un renglón de la factura (o de una NC) ya leído por `lectura.ts`. */
export interface RenglonComprobanteLeido {
  articuloId: number | null;
  cantidad: number;
  /** Importe del renglón con IVA, antes del descuento del comprobante. */
  subtotal: number;
  /** El mismo importe con el descuento del comprobante prorrateado. */
  subtotalConDescuento: number;
}

export interface FacturadoDelArticulo {
  cantidad: number;
  /** Con IVA, antes del descuento. */
  subtotal: number;
  /** Con IVA y con el descuento prorrateado: es lo que se pagó (D5). */
  subtotalConDescuento: number;
  /** Precio por unidad de venta (la caja) antes del descuento: lo que se compara con el pedido (D17). */
  precioUnitario: number;
}

/**
 * Suma los renglones de la factura por artículo (un artículo puede estar en más de un renglón).
 * Los renglones sin artículo (por ejemplo, un concepto) no entran.
 */
export function facturadoPorArticulo(
  renglones: readonly RenglonComprobanteLeido[],
): Map<number, FacturadoDelArticulo> {
  const acumulado = new Map<number, { cantidad: number; subtotal: number; conDescuento: number }>();
  for (const r of renglones) {
    if (r.articuloId === null) continue;
    const previo = acumulado.get(r.articuloId) ?? { cantidad: 0, subtotal: 0, conDescuento: 0 };
    acumulado.set(r.articuloId, {
      cantidad: previo.cantidad + numero(r.cantidad),
      subtotal: previo.subtotal + numero(r.subtotal),
      conDescuento: previo.conDescuento + numero(r.subtotalConDescuento),
    });
  }
  const resultado = new Map<number, FacturadoDelArticulo>();
  for (const [articuloId, a] of acumulado) {
    resultado.set(articuloId, {
      cantidad: Math.round(a.cantidad * 1000) / 1000,
      subtotal: redondear2(a.subtotal),
      subtotalConDescuento: redondear2(a.conDescuento),
      precioUnitario: a.cantidad > 0 ? redondear2(a.subtotal / a.cantidad) : 0,
    });
  }
  return resultado;
}

/** Lo que hace falta de un renglón del pedido; un artículo puede tener dos (SPEC-PROV-013, PD9). */
export interface RenglonDelPedido {
  detalleId: number;
  articuloId: number;
  precioUnitario: number;
  cantidadFacturada: number;
}

/** La parte de la factura que le toca a un renglón del pedido. */
export interface ParteFacturada {
  cantidad: number;
  subtotalConDescuento: number;
}

/**
 * Reparte lo facturado de cada artículo entre sus renglones del pedido, según la cantidad de cada
 * uno (todos quedan al precio promedio pagado). Las partes suman exactamente lo facturado; con un
 * solo renglón, se lleva todo. Un artículo que no está en la factura no figura en el resultado.
 */
export function repartirFacturado(
  renglones: readonly RenglonDelPedido[],
  facturado: ReadonlyMap<number, FacturadoDelArticulo>,
): Map<number, ParteFacturada> {
  const partes = new Map<number, ParteFacturada>();
  for (const [articuloId, total] of facturado) {
    const propios = renglones.filter((r) => r.articuloId === articuloId);
    const suma = propios.reduce((s, r) => s + numero(r.cantidadFacturada), 0);
    if (suma <= 0) continue;
    // Se redondea lo acumulado y no cada parte: así no se pierde ni sobra ningún centavo
    let acumulado = 0;
    let previo: ParteFacturada = { cantidad: 0, subtotalConDescuento: 0 };
    for (const r of propios) {
      acumulado += numero(r.cantidadFacturada);
      const hasta = {
        cantidad: redondearCantidad((total.cantidad * acumulado) / suma),
        subtotalConDescuento: redondear2((total.subtotalConDescuento * acumulado) / suma),
      };
      partes.set(r.detalleId, {
        cantidad: redondearCantidad(hasta.cantidad - previo.cantidad),
        subtotalConDescuento: redondear2(hasta.subtotalConDescuento - previo.subtotalConDescuento),
      });
      previo = hasta;
    }
  }
  return partes;
}

/**
 * Precio del pedido de un artículo por unidad de venta (D17). Con dos renglones a distinto precio
 * es el promedio ponderado por lo facturado, para compararlo con el promedio de la factura.
 */
export function precioDelPedido(renglones: readonly RenglonDelPedido[], articuloId: number): number {
  const propios = renglones.filter((r) => r.articuloId === articuloId);
  if (propios.length === 1) return propios[0].precioUnitario;
  const cantidad = propios.reduce((s, r) => s + numero(r.cantidadFacturada), 0);
  if (cantidad <= 0) return 0;
  // Cada renglón a centavos, como en la factura
  const importe = propios.reduce(
    (s, r) => s + redondear2(numero(r.precioUnitario) * numero(r.cantidadFacturada)),
    0,
  );
  return redondear2(importe / cantidad);
}

// ---------------------------------------------------------------------------
// D8 — Pago sugerido
// ---------------------------------------------------------------------------

export interface FormaCobrada {
  tipoPago: number;
  monto: number;
}

export interface PagoSugerido {
  /** Por medio, y al final la cuenta corriente con el resto. */
  formas: FormaCobrada[];
  /** Lo que el proveedor ya cobró (nunca más que el total). */
  cobrado: number;
  /** Lo que queda a cuenta corriente con el proveedor. */
  aCuentaCorriente: number;
}

/**
 * D8: lo que el proveedor registró como cobrado, por medio (efectivo, transferencia, cheque…), y el
 * resto a cuenta corriente. Lo cobrado nunca pasa del total de la compra; las formas en cuenta
 * corriente que vengan en los cobros se ignoran.
 */
export function pagoSugerido(
  total: number,
  cobros: readonly { formas: readonly FormaCobrada[] }[],
): PagoSugerido {
  let restante = Math.max(aCentavos(total), 0);
  const porMedio = new Map<number, number>();
  for (const cobro of cobros) {
    for (const forma of cobro.formas) {
      if (forma.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE) continue;
      const monto = aCentavos(forma.monto);
      if (monto <= 0) continue;
      porMedio.set(forma.tipoPago, (porMedio.get(forma.tipoPago) ?? 0) + monto);
    }
  }

  const formas: FormaCobrada[] = [];
  let cobradoCentavos = 0;
  for (const tipoPago of [...porMedio.keys()].sort((a, b) => a - b)) {
    const aplicado = Math.min(porMedio.get(tipoPago) ?? 0, restante);
    if (aplicado <= 0) continue;
    formas.push({ tipoPago, monto: aplicado / 100 });
    restante -= aplicado;
    cobradoCentavos += aplicado;
  }
  if (restante > 0) formas.push({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: restante / 100 });
  return { formas, cobrado: cobradoCentavos / 100, aCuentaCorriente: restante / 100 };
}

// ---------------------------------------------------------------------------
// D17 — Avisos de costo
// ---------------------------------------------------------------------------

export interface AvisoCosto {
  tipo: "SUBE" | "BAJA";
  /** Variación contra el costo actual, con un decimal (siempre positiva). */
  porcentaje: number;
  /** "Sube 18 %" o "Baja 12 %". */
  texto: string;
}

export interface AvisoPrecio {
  precioPedido: number;
  precioFacturado: number;
  /** "Pediste a $12.000, se facturó a $14.160". */
  texto: string;
}

/** 18 → "18"; 12,5 → "12,5". */
function porcentajeTexto(valor: number): string {
  return String(valor).replace(".", ",");
}

/**
 * D17 (R12): solo informa. `costoNuevo` es el de D5 y `costoActual` el `PrecioCosto` de la tienda;
 * sin costo actual (0 o no hay) no hay aviso de costo. Se avisa si sube o baja más del 10 %
 * (Q7). `precioPedido` y `precioFacturado` son por unidad de venta del proveedor (la caja): si no
 * coinciden a centavos, se avisa.
 */
export function avisosDeCosto(params: {
  costoNuevo: number;
  costoActual?: number | null;
  precioPedido?: number | null;
  precioFacturado?: number | null;
}): { costo: AvisoCosto | null; precio: AvisoPrecio | null } {
  let costo: AvisoCosto | null = null;
  const actual = numero(params.costoActual);
  if (actual > 0) {
    const variacion = Math.round(((numero(params.costoNuevo) - actual) / actual) * 1000) / 10;
    if (Math.abs(variacion) > UMBRAL_AVISO_COSTO_PORCENTAJE) {
      const tipo = variacion > 0 ? "SUBE" : "BAJA";
      const porcentaje = Math.abs(variacion);
      costo = {
        tipo,
        porcentaje,
        texto: `${tipo === "SUBE" ? "Sube" : "Baja"} ${porcentajeTexto(porcentaje)} %`,
      };
    }
  }

  let precio: AvisoPrecio | null = null;
  if (params.precioPedido != null && params.precioFacturado != null) {
    const pedido = redondear2(numero(params.precioPedido));
    const facturado = redondear2(numero(params.precioFacturado));
    if (aCentavos(pedido) !== aCentavos(facturado)) {
      precio = {
        precioPedido: pedido,
        precioFacturado: facturado,
        texto: `Pediste a ${formatearPesos(pedido)}, se facturó a ${formatearPesos(facturado)}`,
      };
    }
  }
  return { costo, precio };
}

// ---------------------------------------------------------------------------
// R8 / D22 — Lo recibido
// ---------------------------------------------------------------------------

export type CodigoErrorRecibido =
  | "ESTADO_INVALIDO"
  | "RECIBIDO_INVALIDO"
  | "RECIBIDO_DE_MAS"
  | "FALTA_MOTIVO"
  | "MOTIVO_INVALIDO";

/**
 * - `COMPLETO`: llegó todo lo que tenía que llegar.
 * - `DIFERENCIA`: con el pedido entregado, llegó menos que lo entregado (D10: es una diferencia por
 *   lo que no cubra una NC; ver `cantidadDiferencia`).
 * - `MOTIVO_SIN_DIFERENCIA`: con el pedido en reparto, llegó menos que lo facturado; el motivo se
 *   guarda pero todavía no es una diferencia (PQ5, `TIENDA-3`).
 */
export type TipoRecibido = "COMPLETO" | "DIFERENCIA" | "MOTIVO_SIN_DIFERENCIA";

export type ResultadoRecibido =
  | { ok: false; codigo: CodigoErrorRecibido; error: string }
  | { ok: true; tope: number; faltante: number; tipo: TipoRecibido };

/**
 * R8 y D22: lo recibido va de 0 al tope. El tope es lo entregado o, con el pedido `EN_REPARTO`
 * (todavía no hay entregado), lo facturado. Menos que el tope pide motivo; más que el tope o un
 * número negativo es un error (recibir de más no se permite: se informa como comentario).
 */
export function validarRecibido(params: {
  recibido: number;
  estadoPedido: string;
  cantidadFacturada: number;
  cantidadEntregada?: number | null;
  motivo?: string | null;
}): ResultadoRecibido {
  if (!(ESTADOS_RECIBIBLES as readonly string[]).includes(params.estadoPedido)) {
    return { ok: false, codigo: "ESTADO_INVALIDO", error: "Este pedido todavía no se puede recibir" };
  }
  const recibido = Number(params.recibido);
  if (!Number.isFinite(recibido) || recibido < 0) {
    return { ok: false, codigo: "RECIBIDO_INVALIDO", error: "Lo recibido no puede ser negativo" };
  }

  const enReparto = params.estadoPedido === "EN_REPARTO";
  const tope = redondearCantidad(
    enReparto
      ? numero(params.cantidadFacturada)
      : params.cantidadEntregada != null
        ? numero(params.cantidadEntregada)
        : numero(params.cantidadFacturada),
  );
  const recibidoRedondeado = redondearCantidad(recibido);
  if (recibidoRedondeado > tope) {
    return {
      ok: false,
      codigo: "RECIBIDO_DE_MAS",
      error: `No podés recibir más de ${tope}: si llegó de más, avisalo en el comentario`,
    };
  }

  const faltante = redondearCantidad(tope - recibidoRedondeado);
  if (faltante <= 0) return { ok: true, tope, faltante: 0, tipo: "COMPLETO" };

  if (!params.motivo) {
    return { ok: false, codigo: "FALTA_MOTIVO", error: "Elegí el motivo de lo que no llegó" };
  }
  if (!(MOTIVOS_RECEPCION as readonly string[]).includes(params.motivo)) {
    return { ok: false, codigo: "MOTIVO_INVALIDO", error: "El motivo no es válido" };
  }
  return { ok: true, tope, faltante, tipo: enReparto ? "MOTIVO_SIN_DIFERENCIA" : "DIFERENCIA" };
}

// ---------------------------------------------------------------------------
// D10 — La diferencia es lo que no cubre una NC
// ---------------------------------------------------------------------------

/** Renglón de una NC o devolución, en unidades del proveedor. */
export interface RenglonNc {
  articuloId: number | null;
  cantidad: number;
}

/** Una NC por emitir (`PendienteCaja`): con `anulacion` acredita el comprobante entero. */
export interface NcPorEmitirParaCobertura {
  anulacion: boolean;
  renglones: readonly RenglonNc[];
}

/**
 * Cantidad de un artículo que cubren las NC o devoluciones del proveedor, emitidas o por emitir
 * (D10). Nunca más que lo facturado. Una anulación por emitir cubre todo.
 */
export function cantidadCubiertaPorNc(params: {
  articuloId: number;
  cantidadFacturada: number;
  notasCredito: readonly { renglones: readonly RenglonNc[] }[];
  porEmitir: readonly NcPorEmitirParaCobertura[];
}): number {
  const facturada = numero(params.cantidadFacturada);
  if (params.porEmitir.some((p) => p.anulacion)) return facturada;
  let cubierto = 0;
  for (const nc of params.notasCredito) {
    for (const r of nc.renglones) if (r.articuloId === params.articuloId) cubierto += numero(r.cantidad);
  }
  for (const p of params.porEmitir) {
    for (const r of p.renglones) if (r.articuloId === params.articuloId) cubierto += numero(r.cantidad);
  }
  return redondearCantidad(Math.min(cubierto, facturada));
}

/**
 * Lo que cubren las NC en cada renglón del pedido (clave `detalleId`), sin contar la misma NC en
 * los dos renglones de un artículo (SPEC-PROV-013, PD9). Primero cubre lo que el proveedor no
 * entregó, después lo que la tienda contó de menos y, si sobra, el resto en orden.
 */
export function cubiertoPorRenglon(params: {
  renglones: readonly {
    detalleId: number;
    articuloId: number;
    cantidadFacturada: number;
    cantidadEntregada: number | null;
    cantidadRecibida: number | null;
  }[];
  notasCredito: readonly { renglones: readonly RenglonNc[] }[];
  porEmitir: readonly NcPorEmitirParaCobertura[];
}): Map<number, number> {
  const cubierto = new Map<number, number>();
  for (const articuloId of new Set(params.renglones.map((r) => r.articuloId))) {
    const propios = params.renglones.filter((r) => r.articuloId === articuloId);
    let resto = cantidadCubiertaPorNc({
      articuloId,
      cantidadFacturada: propios.reduce((s, r) => s + numero(r.cantidadFacturada), 0),
      notasCredito: params.notasCredito,
      porEmitir: params.porEmitir,
    });
    const repartir = (hastaCuanto: (r: (typeof propios)[number]) => number) => {
      for (const r of propios) {
        const previo = cubierto.get(r.detalleId) ?? 0;
        const tope = Math.min(hastaCuanto(r), numero(r.cantidadFacturada));
        const suma = redondearCantidad(Math.min(resto, Math.max(tope - previo, 0)));
        cubierto.set(r.detalleId, redondearCantidad(previo + suma));
        resto = redondearCantidad(resto - suma);
      }
    };
    repartir((r) => numero(r.cantidadFacturada) - numero(r.cantidadEntregada ?? r.cantidadFacturada));
    repartir((r) => numero(r.cantidadFacturada) - numero(r.cantidadRecibida ?? r.cantidadFacturada));
    repartir((r) => numero(r.cantidadFacturada));
  }
  return cubierto;
}

/**
 * D10: la cantidad que se informa como diferencia es lo que no cubre una NC de ese renglón:
 * facturado − cubierto por NC − recibido (nunca menos que 0). Con el pedido `EN_REPARTO` no hay
 * diferencia todavía (`TIENDA-3`): el proveedor la ve en la parada y su NC la cubre.
 *
 * Ejemplos: 6 facturadas, NC por 2 y 4 recibidas → 0; 4 facturadas, sin NC y 3 recibidas → 1.
 */
export function cantidadDiferencia(params: {
  estadoPedido: string;
  cantidadFacturada: number;
  cubiertoPorNc: number;
  cantidadRecibida: number;
}): number {
  if (params.estadoPedido === "EN_REPARTO") return 0;
  const diferencia =
    numero(params.cantidadFacturada) - numero(params.cubiertoPorNc) - numero(params.cantidadRecibida);
  return Math.max(redondearCantidad(diferencia), 0);
}
