/**
 * Presentación y cálculo de la pantalla de recepción de la tienda (SPEC-PROV-009, D2 a D8, D17).
 *
 * Funciones puras. Cuando la tienda cambia el factor o lo recibido se recalcula acá, en el navegador,
 * con las mismas funciones que usa el servidor (`calculos.ts` y `comun.ts` son puras); el servidor
 * vuelve a calcular todo al guardar o confirmar, así que esto es solo para mostrar.
 */
import { TIPO_PAGO, TIPO_PAGO_LABELS } from "@/lib/constants/comprobantes";
import { redondear2 } from "@/lib/marketplace/importes";
import {
  avisosDeCosto,
  costoPorUnidad,
  MOTIVOS_RECEPCION,
  unidadesQueEntran,
  type AvisoCosto,
} from "@/lib/marketplace/recepcion/calculos";
import { precioDeLista } from "@/lib/marketplace/recepcion/comun";
import { milesimas, redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";
import type {
  AccionRecepcion,
  ArticuloElegido,
  BorradorRenglon,
  FormaPagoEditable,
  MotivoRecepcion,
  PantallaRecepcionDto,
  RenglonParaEnviar,
  RenglonRecepcionDto,
} from "./tipos";

export const COLOR_SIN_ASOCIAR = "#FF6100";

export const TEXTO_MOTIVO: Record<MotivoRecepcion, string> = {
  FALTANTE: "Faltante",
  ROTURA: "Rotura",
  VENCIDO: "Vencido",
  ERROR_PEDIDO: "Error en el pedido",
  OTRO: "Otro",
};

export const OPCIONES_MOTIVO = MOTIVOS_RECEPCION.map((clave) => ({ clave, texto: TEXTO_MOTIVO[clave] }));

/** Medios en los que se puede pagar una compra al proveedor (D8). */
export const MEDIOS_DE_PAGO = [
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TRANSFERENCIA,
  TIPO_PAGO.CHEQUE,
  TIPO_PAGO.CUENTA_CORRIENTE,
] as const;

export const textoMedioDePago = (tipoPago: number): string => TIPO_PAGO_LABELS[tipoPago] ?? "Otro medio";

// ---------------------------------------------------------------------------
// Números escritos a mano
// ---------------------------------------------------------------------------

/** Lee un número escrito por una persona (acepta coma). `null` si está vacío o no es un número. */
export function leerNumero(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Un importe o porcentaje para mostrar en un campo: sin ceros de más ("12", "2,5"). */
export function numeroATexto(valor: number): string {
  return String(redondear2(valor)).replace(".", ",");
}

/** Unidades, cantidades y factores: hasta 3 decimales ("36", "2,5", "0,355"). */
export { textoCantidad };

/** "Caja x 12" (o solo "Caja" si es una unidad). */
export function textoUnidadVenta(unidadVenta: { nombre: string; unidades: number }): string {
  return unidadVenta.unidades > 1 ? `${unidadVenta.nombre} x ${unidadVenta.unidades}` : unidadVenta.nombre;
}

/** "Entran 36 unidades" / "Entra 1 unidad". */
export function textoEntran(unidades: number): string {
  return unidades === 1 ? "Entra 1 unidad" : `Entran ${textoCantidad(unidades)} unidades`;
}

/** Cuenta en centavos enteros (evita errores de coma flotante al comparar importes). */
export const aCentavos = (monto: number): number => Math.round(monto * 100);

// ---------------------------------------------------------------------------
// Borradores
// ---------------------------------------------------------------------------

/** Lo que carga la pantalla de cada renglón al abrirla: lo que dice el servidor. */
export function borradorInicial(renglon: RenglonRecepcionDto): BorradorRenglon {
  const articulo = renglon.articuloTienda;
  return {
    articulo: articulo
      ? {
          id: articulo.id,
          codigo: articulo.codigo,
          descripcion: articulo.descripcion,
          codigoBarra: articulo.codigoBarra,
          precioCosto: articulo.precioCosto,
          precios: articulo.precios,
        }
      : null,
    origen: articulo ? renglon.asociacion : "SIN_ASOCIAR",
    factor: textoCantidad(renglon.factor),
    recibido: textoCantidad(renglon.recibido),
    motivo: (renglon.motivo as MotivoRecepcion | null) ?? "",
    comentario: renglon.comentario ?? "",
    porcentajes: {},
  };
}

export function borradoresIniciales(pantalla: PantallaRecepcionDto): Record<number, BorradorRenglon> {
  return Object.fromEntries(
    (pantalla.renglones as RenglonRecepcionDto[]).map((r) => [r.detalleId, borradorInicial(r)]),
  );
}

/** Los pagos de la compra al abrir: el pago sugerido del servidor (D8). */
export function formasIniciales(pantalla: PantallaRecepcionDto): FormaPagoEditable[] {
  return pantalla.pagoSugerido.formas.map((f) => ({ tipoPago: f.tipoPago, monto: numeroATexto(f.monto) }));
}

// ---------------------------------------------------------------------------
// Cálculo de un renglón
// ---------------------------------------------------------------------------

export interface PrecioCalculado {
  listaPrecioId: number;
  lista: string;
  precioActual: number;
  /** Porcentaje escrito (texto, para el campo) y su valor; `null` si no es válido. */
  porcentajeTexto: string;
  porcentaje: number | null;
  /** Porcentaje con el que la lista ya estaba. */
  porcentajeOriginal: number;
  precioNuevo: number;
}

export interface CalculoRenglon {
  factor: number | null;
  recibido: number | null;
  errorFactor: string | null;
  errorRecibido: string | null;
  /** Lo recibido es menos que el tope: hay que elegir un motivo (D10, R8). */
  pideMotivo: boolean;
  falta: { motivo: boolean };
  sinAsociar: boolean;
  /** Recibido × factor (R2). */
  unidades: number;
  /** D5, con el factor que está escrito. */
  costoNuevo: number;
  avisoCosto: AvisoCosto | null;
  precios: PrecioCalculado[];
  /** Hay algo que corregir antes de guardar el conteo o confirmar (no cuenta que falte asociar). */
  hayErrores: boolean;
  /** Los textos de lo que hay que corregir (sin el motivo, que se marca en su campo). */
  textoErrores: string[];
}

/** D4: número mayor que 0, con hasta 3 decimales (SPEC-STOCK-002, D9). */
function validarFactorEscrito(texto: string): { valor: number | null; error: string | null } {
  const n = leerNumero(texto);
  if (n === null) return { valor: null, error: "Escribí el factor" };
  if (n <= 0) return { valor: null, error: "El factor tiene que ser mayor a 0" };
  if (Math.abs(n * 1000 - milesimas(n)) > 1e-6) {
    return { valor: null, error: "El factor puede tener hasta 3 decimales" };
  }
  return { valor: redondearCantidad(n), error: null };
}

/**
 * Recalcula lo que se ve de un renglón con lo que escribió la tienda: unidades que entran (R2),
 * costo nuevo (D5), aviso de costo (D17) y precio nuevo de cada lista (D6).
 */
export function calcularRenglon(renglon: RenglonRecepcionDto, borrador: BorradorRenglon): CalculoRenglon {
  const articulo = borrador.articulo;
  // El factor se escribe aunque todavía no haya artículo: sirve para el costo y para "Crear artículo"
  const { valor: factor, error: errorFactor } = validarFactorEscrito(borrador.factor);

  const recibidoEscrito = leerNumero(borrador.recibido);
  let recibido: number | null = null;
  let errorRecibido: string | null = null;
  if (recibidoEscrito === null) errorRecibido = "Escribí lo que recibiste";
  else if (recibidoEscrito < 0) errorRecibido = "Lo recibido no puede ser negativo";
  else if (redondearCantidad(recibidoEscrito) > renglon.tope) {
    errorRecibido = `No podés recibir más de ${textoCantidad(renglon.tope)}`;
  } else recibido = redondearCantidad(recibidoEscrito);

  const pideMotivo = recibido !== null && recibido < renglon.tope;
  const faltaMotivo = pideMotivo && borrador.motivo === "";

  const unidades = recibido !== null && factor !== null ? unidadesQueEntran(recibido, factor) : 0;
  // Con el factor que vino vale el costo del servidor: recalcularlo podría dar un centavo distinto
  let costoNuevo = 0;
  if (factor === renglon.factor) costoNuevo = renglon.costoNuevo;
  else if (factor !== null) {
    costoNuevo = costoPorUnidad({
      subtotalFacturado: renglon.subtotalFacturado,
      cantidadFacturada: renglon.facturado,
      factor,
    });
  }
  const avisoCosto =
    factor !== null
      ? avisosDeCosto({ costoNuevo, costoActual: articulo?.precioCosto ?? null }).costo
      : null;

  const precios: PrecioCalculado[] = (articulo?.precios ?? []).map((p) => {
    const texto = borrador.porcentajes[p.listaPrecioId] ?? numeroATexto(p.porcentajeGanancia);
    const porcentaje = leerNumero(texto);
    const valido = porcentaje !== null && porcentaje >= 0;
    return {
      listaPrecioId: p.listaPrecioId,
      lista: p.lista,
      precioActual: p.precioActual,
      porcentajeTexto: texto,
      porcentaje: valido ? porcentaje : null,
      porcentajeOriginal: p.porcentajeGanancia,
      precioNuevo: valido ? precioDeLista(costoNuevo, porcentaje) : 0,
    };
  });

  const textoErrores = [
    errorFactor,
    errorRecibido,
    ...precios.filter((p) => p.porcentaje === null).map((p) => `${p.lista}: el porcentaje no es válido`),
  ].filter((e): e is string => e !== null);

  return {
    factor,
    recibido,
    errorFactor,
    errorRecibido,
    pideMotivo,
    falta: { motivo: faltaMotivo },
    sinAsociar: articulo === null,
    unidades,
    costoNuevo,
    avisoCosto,
    precios,
    hayErrores: textoErrores.length > 0 || faltaMotivo,
    textoErrores,
  };
}

// ---------------------------------------------------------------------------
// Resumen de avisos de costo (D17)
// ---------------------------------------------------------------------------

/** "1 artículo sube más del 10 %" / "3 artículos suben más del 10 %"; `null` si ninguno sube. */
export function textoSuben(cantidad: number): string | null {
  if (cantidad <= 0) return null;
  return cantidad === 1 ? "1 artículo sube más del 10 %" : `${cantidad} artículos suben más del 10 %`;
}

/** "1 artículo baja más del 10 %" / "2 artículos bajan más del 10 %"; `null` si ninguno baja. */
export function textoBajan(cantidad: number): string | null {
  if (cantidad <= 0) return null;
  return cantidad === 1 ? "1 artículo baja más del 10 %" : `${cantidad} artículos bajan más del 10 %`;
}

export interface ResumenRecepcion {
  renglones: number;
  sinAsociar: number;
  unidadesQueEntran: number;
  suben: number;
  bajan: number;
  preciosDistintos: number;
}

/** El resumen de arriba, recalculado con lo que escribió la tienda. */
export function resumirRecepcion(
  renglones: readonly RenglonRecepcionDto[],
  calculos: Record<number, CalculoRenglon>,
): ResumenRecepcion {
  const lista = renglones.map((r) => calculos[r.detalleId]);
  // Se cuentan artículos: dos renglones del mismo cuentan una vez (SPEC-PROV-013)
  const contarArticulos = (cumple: (r: RenglonRecepcionDto, c: CalculoRenglon) => boolean) =>
    new Set(renglones.filter((r) => cumple(r, calculos[r.detalleId])).map((r) => r.articuloProveedor.id)).size;
  return {
    renglones: renglones.length,
    sinAsociar: contarArticulos((_, c) => c.sinAsociar),
    unidadesQueEntran: redondearCantidad(lista.reduce((s, c) => s + c.unidades, 0)),
    suben: contarArticulos((_, c) => c.avisoCosto?.tipo === "SUBE"),
    bajan: contarArticulos((_, c) => c.avisoCosto?.tipo === "BAJA"),
    preciosDistintos: contarArticulos((r) => r.avisoPrecio !== null),
  };
}

// ---------------------------------------------------------------------------
// Pago (D8)
// ---------------------------------------------------------------------------

export interface ValidacionPago {
  /** Suma de las formas de pago. */
  suma: number;
  /** Lo que falta (positivo) o sobra (negativo) para llegar al total de la factura. */
  diferencia: number;
  ok: boolean;
  error: string | null;
}

/** El pago tiene que sumar el total de la factura, a centavos (D8). */
export function validarPago(formas: readonly FormaPagoEditable[], total: number): ValidacionPago {
  let suma = 0;
  for (const f of formas) {
    const monto = leerNumero(f.monto);
    if (monto === null || monto <= 0) {
      return { suma, diferencia: total - suma, ok: false, error: "Cada medio de pago tiene que tener un monto mayor a 0" };
    }
    suma += monto;
  }
  const diferencia = (aCentavos(total) - aCentavos(suma)) / 100;
  if (formas.length === 0) return { suma: 0, diferencia: total, ok: false, error: "Elegí cómo se paga la compra" };
  if (diferencia !== 0) {
    return { suma: redondear2(suma), diferencia, ok: false, error: null };
  }
  return { suma: redondear2(suma), diferencia: 0, ok: true, error: null };
}

// ---------------------------------------------------------------------------
// Lo que se manda al servidor
// ---------------------------------------------------------------------------

/**
 * El cuerpo de `POST …/recepcion` para cada renglón: lo contado, el artículo y el factor, y los
 * porcentajes de ganancia que la tienda cambió (D6). Sin artículo (solo al contar) va sin factor.
 */
export function renglonesParaEnviar(
  renglones: readonly RenglonRecepcionDto[],
  borradores: Record<number, BorradorRenglon>,
  calculos: Record<number, CalculoRenglon>,
): RenglonParaEnviar[] {
  return renglones.map((r) => {
    const b = borradores[r.detalleId];
    const c = calculos[r.detalleId];
    const cambiados = c.precios
      .filter((p) => p.porcentaje !== null && b.porcentajes[p.listaPrecioId] !== undefined)
      .filter((p) => redondear2(p.porcentaje as number) !== redondear2(p.porcentajeOriginal))
      .map((p) => ({ listaPrecioId: p.listaPrecioId, porcentajeGanancia: p.porcentaje as number }));
    return {
      detalleId: r.detalleId,
      articuloId: b.articulo?.id ?? null,
      factor: b.articulo ? c.factor : null,
      cantidadRecibida: c.recibido ?? 0,
      motivo: c.pideMotivo && b.motivo !== "" ? b.motivo : null,
      comentario: b.comentario.trim() || null,
      ...(cambiados.length > 0 ? { preciosLista: cambiados } : {}),
    };
  });
}

/** Cuerpo de la forma de pago para el servidor. */
export function formasParaEnviar(formas: readonly FormaPagoEditable[]): { tipoPago: number; monto: number }[] {
  return formas.map((f) => ({ tipoPago: f.tipoPago, monto: redondear2(leerNumero(f.monto) ?? 0) }));
}

// ---------------------------------------------------------------------------
// Textos de la pantalla
// ---------------------------------------------------------------------------

/** "Factura A 0003-00004567" o "Presupuesto N.º 120" (`TIENDA-7`). */
export function tituloDeLaFactura(factura: NonNullable<PantallaRecepcionDto["factura"]>): string {
  if (factura.esFiscal) return `${factura.tipoTexto} ${factura.numeroTexto}`;
  const numero = Number(factura.numeroTexto);
  return `${factura.tipoTexto} N.º ${Number.isFinite(numero) ? numero : factura.numeroTexto}`;
}

/** Qué hace "Guardar conteo" y qué falta para "Confirmar recepción", en una frase. */
export function textoQueFalta(params: { sinAsociar: number; hayErrores: boolean; pagoOk: boolean }): string | null {
  if (params.sinAsociar > 0) {
    return params.sinAsociar === 1
      ? "Falta asociar 1 artículo para poder confirmar"
      : `Faltan asociar ${params.sinAsociar} artículos para poder confirmar`;
  }
  if (params.hayErrores) return "Revisá los renglones marcados antes de continuar";
  if (!params.pagoOk) return "El pago tiene que sumar el total de la factura";
  return null;
}

/** El artículo creado o elegido para un renglón: un borrador nuevo, conservando lo contado. */
export function conArticulo(
  borrador: BorradorRenglon,
  articulo: ArticuloElegido,
  origen: BorradorRenglon["origen"] = "ELEGIDO",
): BorradorRenglon {
  return { ...borrador, articulo, origen, porcentajes: {} };
}

/**
 * Cambia un renglón y también los demás del mismo artículo del proveedor (SPEC-PROV-013): el
 * artículo de la tienda, el factor y los porcentajes son uno solo por artículo.
 */
export function cambiarArticuloCompleto(
  renglones: readonly RenglonRecepcionDto[],
  borradores: Record<number, BorradorRenglon>,
  detalleId: number,
  cambio: (borrador: BorradorRenglon) => BorradorRenglon,
): Record<number, BorradorRenglon> {
  const articuloId = renglones.find((r) => r.detalleId === detalleId)?.articuloProveedor.id;
  const nuevos = { ...borradores };
  for (const r of renglones) {
    if (r.articuloProveedor.id === articuloId) nuevos[r.detalleId] = cambio(borradores[r.detalleId]);
  }
  return nuevos;
}

export type { AccionRecepcion };
