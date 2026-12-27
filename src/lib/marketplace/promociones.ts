/**
 * Precio con promoción y estado de una promoción del proveedor (SPEC-PROV-013, PD3 y D10).
 * Funciones puras: lo usan el catálogo, el carrito y el pedido, siempre en el servidor (R1).
 */
import { milesimas, redondearCantidad } from "@/lib/stock/cantidad";
import { fechaArgentina, fechaDbAString } from "@/lib/utils/rangoFechas";
import { redondear2, type Importe } from "./importes";

export type TipoPromocionProveedor = "PORCENTAJE" | "PRECIO_ESPECIAL";

/** Promoción del proveedor, ya filtrada para el cliente y el artículo. */
export interface PromocionAplicable {
  id: number;
  tipo: TipoPromocionProveedor;
  /** Con `PORCENTAJE`. */
  porcentaje: Importe | null;
  /** Con `PRECIO_ESPECIAL`: con IVA y por unidad de venta. */
  precioEspecial: Importe | null;
  /** `null` = sin tope por pedido. */
  topePorPedido: Importe | null;
  /** Lo que queda del tope total; `null` = sin tope total. */
  unidadesRestantes: Importe | null;
}

/** Promoción por cantidad del artículo ("llevando 6, 10 %"). Solo las activas. */
export interface PromoCantidadAplicable {
  id: number;
  cantidad: Importe;
  porcentaje: Importe;
}

export interface TramoPrecio {
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  promocionId: number | null;
  promocionCantidadId: number | null;
  /** Porcentaje aplicado; `null` a precio de lista o con precio especial. */
  porcentaje: number | null;
}

type PrecioConOrigen = Omit<TramoPrecio, "cantidad" | "subtotal">;

/** Precio menos un porcentaje, a centavos. En enteros, para no arrastrar error de coma flotante. */
function descontar(precio: number, porcentaje: number): number {
  const centavos = Math.round(precio * 100);
  const centesimas = Math.round((100 - porcentaje) * 100);
  return Math.round((centavos * centesimas) / 10_000) / 100;
}

function porcentajeValido(porcentaje: number): boolean {
  return porcentaje > 0 && porcentaje <= 100;
}

/** El menor entre la lista y la promoción por cantidad de mayor cantidad alcanzada (como el POS). */
function precioDeBase(
  precioLista: number,
  cantidad: number,
  promosCantidad: readonly PromoCantidadAplicable[],
): PrecioConOrigen {
  const base: PrecioConOrigen = {
    precioUnitario: precioLista,
    promocionId: null,
    promocionCantidadId: null,
    porcentaje: null,
  };
  if (!(cantidad > 0)) return base;

  let elegida: PromoCantidadAplicable | null = null;
  for (const promo of promosCantidad) {
    const minimo = milesimas(Number(promo.cantidad));
    if (minimo > milesimas(cantidad)) continue;
    if (!elegida || minimo > milesimas(Number(elegida.cantidad))) elegida = promo;
  }
  if (!elegida) return base;

  const porcentaje = Number(elegida.porcentaje);
  if (!porcentajeValido(porcentaje)) return base;
  const precioUnitario = descontar(precioLista, porcentaje);
  if (precioUnitario >= precioLista) return base;
  return { precioUnitario, promocionId: null, promocionCantidadId: elegida.id, porcentaje };
}

/** Precio que da una promoción, o `null` si sus datos no sirven. */
function precioDePromocion(precioLista: number, promo: PromocionAplicable): PrecioConOrigen | null {
  const origen = { promocionId: promo.id, promocionCantidadId: null };
  if (promo.tipo === "PORCENTAJE") {
    const porcentaje = Number(promo.porcentaje ?? 0);
    if (!porcentajeValido(porcentaje)) return null;
    return { ...origen, precioUnitario: descontar(precioLista, porcentaje), porcentaje };
  }
  const especial = Number(promo.precioEspecial ?? 0);
  if (!(especial > 0)) return null;
  return { ...origen, precioUnitario: redondear2(especial), porcentaje: null };
}

/** Hasta cuántas unidades admite la promoción en este pedido (`Infinity` sin topes). */
function unidadesDisponibles(promo: PromocionAplicable): number {
  const porPedido = promo.topePorPedido === null ? Infinity : Number(promo.topePorPedido);
  const restantes = promo.unidadesRestantes === null ? Infinity : Number(promo.unidadesRestantes);
  return Math.min(porPedido, restantes);
}

function armarTramo(cantidad: number, precio: PrecioConOrigen): TramoPrecio {
  return { cantidad, ...precio, subtotal: redondear2(cantidad * precio.precioUnitario) };
}

/**
 * Reparte la cantidad pedida de un artículo en uno o dos tramos de precio (PD3). El primero es
 * el de la promoción; lo que pasa el tope va al precio de base, con la promoción por cantidad
 * si el total pedido la alcanza (PQ5). Se aplica una sola rebaja y el precio nunca sube (R2, R3).
 *
 * No lanza con cantidades inválidas (el carrito valida después): con 0, negativa o NaN devuelve
 * un tramo a precio de lista con la cantidad recibida.
 */
export function calcularTramos(params: {
  precioLista: Importe;
  cantidad: number;
  promociones: readonly PromocionAplicable[];
  promosCantidad: readonly PromoCantidadAplicable[];
}): TramoPrecio[] {
  const precioLista = redondear2(Number(params.precioLista));
  const cantidad = redondearCantidad(params.cantidad);
  const base = precioDeBase(precioLista, cantidad, params.promosCantidad);
  if (!(cantidad > 0)) return [armarTramo(cantidad, base)];

  let mejor: { id: number; precio: PrecioConOrigen; disponibles: number } | null = null;
  for (const promo of params.promociones) {
    const disponibles = unidadesDisponibles(promo);
    if (!(disponibles > 0)) continue;
    const precio = precioDePromocion(precioLista, promo);
    if (!precio) continue;
    const diferencia = mejor ? precio.precioUnitario - mejor.precio.precioUnitario : -1;
    // Con igual precio, la de Id más bajo
    if (!mejor || diferencia < 0 || (diferencia === 0 && promo.id < mejor.id)) {
      mejor = { id: promo.id, precio, disponibles };
    }
  }
  if (!mejor || mejor.precio.precioUnitario >= base.precioUnitario) return [armarTramo(cantidad, base)];

  const conPromocion = redondearCantidad(Math.min(cantidad, mejor.disponibles));
  const resto = redondearCantidad(cantidad - conPromocion);
  const tramos = [armarTramo(conPromocion, mejor.precio)];
  if (resto > 0) tramos.push(armarTramo(resto, base));
  return tramos;
}

export type EstadoPromocion = "PROGRAMADA" | "VIGENTE" | "AGOTADA" | "PAUSADA" | "TERMINADA";

export interface DatosEstadoPromocion {
  /** Columnas `@db.Date`: medianoche UTC del día. */
  fechaDesde: Date;
  fechaHasta: Date;
  estaActiva: boolean;
  topeUnidadesTotal: Importe | null;
  unidadesUsadas: Importe;
}

/**
 * Estado de la promoción (D10). Si valen varios, gana el primero de este orden:
 * 1. `TERMINADA`: pasó el último día; ya no se puede reactivar.
 * 2. `PAUSADA`: apagada a mano, aunque todavía no haya empezado o esté agotada.
 * 3. `AGOTADA`: llegó al tope total.
 * 4. `PROGRAMADA`: empieza más adelante.
 * 5. `VIGENTE`.
 *
 * Los días son de hora Argentina, completos: el último vale hasta las 23:59 (R4).
 */
export function estadoPromocion(promo: DatosEstadoPromocion, ahora: Date = new Date()): EstadoPromocion {
  const hoy = fechaArgentina(ahora);
  if (hoy > fechaDbAString(promo.fechaHasta)) return "TERMINADA";
  if (!promo.estaActiva) return "PAUSADA";
  if (
    promo.topeUnidadesTotal !== null &&
    milesimas(Number(promo.unidadesUsadas)) >= milesimas(Number(promo.topeUnidadesTotal))
  ) {
    return "AGOTADA";
  }
  if (hoy < fechaDbAString(promo.fechaDesde)) return "PROGRAMADA";
  return "VIGENTE";
}

/** Indica si la promoción se puede aplicar ahora: en fecha, activa y con unidades. */
export function estaVigente(promo: DatosEstadoPromocion, ahora: Date = new Date()): boolean {
  return estadoPromocion(promo, ahora) === "VIGENTE";
}
