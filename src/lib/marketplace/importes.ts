/**
 * Importes del catálogo (SPEC-PROV-004, PD2): precio por unidad y precio sin IVA.
 * Funciones puras. Todo pasa por `Number()` (Prisma devuelve los Decimal como texto)
 * y se redondea a 2 decimales. Se calcula en el servidor, nunca en el navegador.
 */
import {
  CONDICION_IVA_AFIP,
  condicionIvaAfipDesdeDescripcion,
} from "@/lib/constants/afip";

/** Número, texto numérico o `Decimal` de Prisma (cualquier cosa que `Number()` entienda). */
export type Importe = number | string | { toString(): string };

/** Convierte a número; si no es un número válido, devuelve 0. */
function aNumero(valor: Importe | null | undefined): number {
  if (valor === null || valor === undefined) return 0;
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Redondea a 2 decimales (el `EPSILON` evita que 1.005 quede en 1.00). */
export function redondear2(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/**
 * Precio de una unidad suelta: precio de la caja ÷ unidades por bulto.
 * Si las unidades no son un número mayor o igual a 1, divide por 1.
 */
export function precioPorUnidad(precio: Importe, unidadesPorBulto: Importe): number {
  const unidades = aNumero(unidadesPorBulto);
  const divisor = unidades >= 1 ? unidades : 1;
  return redondear2(aNumero(precio) / divisor);
}

/**
 * Precio sin IVA: el precio con IVA ÷ (1 + alícuota/100). Con alícuota 0 devuelve
 * el mismo precio.
 */
export function precioSinIva(precio: Importe, porcentajeIva: Importe): number {
  const porcentaje = aNumero(porcentajeIva);
  return redondear2(aNumero(precio) / (1 + porcentaje / 100));
}

/**
 * Indica si la tienda es Responsable Inscripta, según el texto de su condición
 * frente al IVA (`CondicionIva.Descripcion`). Solo a ella se le muestra el precio
 * sin IVA (Q5).
 */
export function esResponsableInscripto(descripcionCondicionIva: string | null | undefined): boolean {
  return (
    condicionIvaAfipDesdeDescripcion(descripcionCondicionIva) ===
    CONDICION_IVA_AFIP.RESPONSABLE_INSCRIPTO
  );
}
