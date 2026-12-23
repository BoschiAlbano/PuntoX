/**
 * Cantidades de stock a 3 decimales (SPEC-STOCK-002, PD1).
 * Funciones puras: las usan el servidor y las pantallas, así que no importan nada de Prisma.
 * Con NaN o Infinity no lanzan: propagan el valor, como los redondeos anteriores.
 */

/** Redondea alejándose del cero en la mitad. */
export function redondearDecimales(n: number, decimales: number): number {
  const factor = 10 ** decimales;
  // toPrecision(15) limpia el error de coma flotante (100.49999999999999 → 100.5).
  const escalado = Number((Math.abs(n) * factor).toPrecision(15));
  const resultado = Math.round(escalado) / factor;
  return n < 0 && resultado !== 0 ? -resultado : resultado;
}

/** Cantidad o peso a 3 decimales. */
export function redondearCantidad(n: number): number {
  return redondearDecimales(n, 3);
}

/** Cantidad en milésimas enteras, para comparar y sumar sin error de coma flotante. */
export function milesimas(n: number): number {
  return Math.round(redondearCantidad(n) * 1000);
}

/**
 * Cuántos combos alcanzan con el stock de un componente (división entera en milésimas, D4).
 * Con `requerido` 0 o menor devuelve 0: quien llama tiene que saltear ese componente.
 * Con stock negativo redondea hacia abajo (-0,5 / 0,2 da -3).
 */
export function combosPosibles(stock: number, requerido: number): number {
  const porCombo = milesimas(requerido);
  if (porCombo <= 0) return 0;
  return Math.floor(milesimas(stock) / porCombo);
}

/** Cantidad para mostrar: hasta 3 decimales, coma, sin ceros de más ni separador de miles. */
export function textoCantidad(n: number): string {
  const redondeada = redondearCantidad(n);
  if (!Number.isFinite(redondeada)) return String(redondeada);
  return redondeada.toFixed(3).replace(/\.?0+$/, "").replace(".", ",");
}
