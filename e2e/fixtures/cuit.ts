/**
 * Ayudas para armar y comparar CUIT en los E2E (SPEC-PROV-003, Fase 14).
 *
 * Mismo algoritmo que la app (módulo 11, pesos 5-4-3-2-7-6-5-4-3-2): el
 * verificador es `11 - (suma % 11)`, con 11 → 0; si da 10 no hay CUIT válido
 * con ese número base.
 */

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Deja solo los dígitos ("30-71500001-2" → "30715000012"). */
export function soloDigitos(valor: string | null | undefined): string {
  return (valor ?? "").replace(/\D/g, "");
}

/**
 * Dígito verificador de los 10 primeros dígitos de un CUIT; `null` si el número
 * base no admite un CUIT válido (el resto da 10).
 */
export function digitoVerificadorCuit(base10: string): number | null {
  const base = soloDigitos(base10);
  if (base.length !== 10) {
    throw new Error(`El número base del CUIT necesita 10 dígitos: "${base10}"`);
  }
  const suma = [...base].reduce((acc, d, i) => acc + Number(d) * PESOS[i], 0);
  const dv = 11 - (suma % 11);
  if (dv === 10) return null;
  return dv === 11 ? 0 : dv;
}

/** Arma "PP-NNNNNNNN-V" a partir del prefijo (2 dígitos) y el número (8). */
export function armarCuit(prefijo: string, numero: string): string {
  const dv = digitoVerificadorCuit(`${prefijo}${numero}`);
  if (dv === null) {
    throw new Error(`No hay dígito verificador válido para ${prefijo}-${numero}`);
  }
  return `${prefijo}-${numero}-${dv}`;
}

/** `true` si tiene 11 dígitos, verificador correcto y no son todos ceros. */
export function cuitEsValido(valor: string | null | undefined): boolean {
  const cuit = soloDigitos(valor);
  if (cuit.length !== 11 || /^0+$/.test(cuit)) return false;
  return digitoVerificadorCuit(cuit.slice(0, 10)) === Number(cuit[10]);
}

/** Compara dos CUIT por sus dígitos. */
export function mismoCuit(a: string | null | undefined, b: string | null | undefined) {
  return cuitEsValido(a) && soloDigitos(a) === soloDigitos(b);
}
