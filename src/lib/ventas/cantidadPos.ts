/**
 * Lectura del campo "Cantidad / Peso" del POS y redondeos de la venta (SPEC-VENT-002).
 * Funciones puras: se usan en el navegador, así que no importan nada de Prisma.
 */

/** Máximo que se puede cargar, tanto en unidades como en kilos (R2). */
export const CANTIDAD_MAXIMA = 99_999;

export type LecturaCantidad =
  | { tipo: "cantidad"; valor: number }
  | { tipo: "codigo"; codigo: string }
  | { tipo: "error"; mensaje: string };

/** Un entero de 8, 12 o 13 dígitos sin separadores es un código de barras (R4). */
export function esCodigoDeBarras(texto: string): boolean {
  return /^(\d{8}|\d{12}|\d{13})$/.test(texto.trim());
}

/** Interpreta lo escrito: cantidad, código de barras o error con su mensaje (R2 a R4). */
export function leerCantidad(texto: string, tipoVenta: "UNIDAD" | "PESO"): LecturaCantidad {
  const limpio = texto.trim();
  const esPeso = tipoVenta === "PESO";
  const error = (mensaje: string): LecturaCantidad => ({ tipo: "error", mensaje });

  if (!limpio) return error(esPeso ? "Escribí el peso." : "Escribí la cantidad.");
  if (esCodigoDeBarras(limpio)) return { tipo: "codigo", codigo: limpio };

  // Coma o punto son decimales; no hay separador de miles (R3).
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(limpio)) {
    return error("Escribí un solo número positivo, con coma o punto para los decimales.");
  }

  const partes = limpio.split(/[.,]/);
  // En unidades no se admite separador: así "1.000" no termina cargando 1.
  if (!esPeso && partes.length > 1) {
    return error("Se vende por unidad: escribí un número entero, sin coma ni punto.");
  }
  if (esPeso && (partes[1]?.length ?? 0) > 3) {
    return error("El peso admite hasta 3 decimales.");
  }

  const valor = Number(limpio.replace(",", "."));
  if (valor <= 0) {
    return error(esPeso ? "El peso tiene que ser mayor a 0." : "La cantidad tiene que ser 1 o más.");
  }
  if (valor > CANTIDAD_MAXIMA) return error(`El máximo es ${CANTIDAD_MAXIMA}.`);

  return { tipo: "cantidad", valor };
}

/** Redondea alejándose del cero en la mitad. */
function redondear(n: number, decimales: number): number {
  const factor = 10 ** decimales;
  // toPrecision(15) limpia el error de coma flotante (100.49999999999999 → 100.5).
  const escalado = Number((Math.abs(n) * factor).toPrecision(15));
  const resultado = Math.round(escalado) / factor;
  return n < 0 && resultado !== 0 ? -resultado : resultado;
}

/** Cantidad o peso a 3 decimales (R7). */
export function redondearCantidad(n: number): number {
  return redondear(n, 3);
}

/** Importe a centavos (R7). */
export function redondearCentavos(n: number): number {
  return redondear(n, 2);
}
