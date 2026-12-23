/**
 * CUIT de los vínculos (SPEC-PROV-003, R6, D14). Funciones puras sin dependencias
 * de Node: las usan las rutas y también los componentes del navegador.
 */
import { esCuitValido } from "@/lib/validations/documento";

/** Deja solo los dígitos ("20-12345678-6" → "20123456786") (R6). */
export function normalizarCuit(valor: string | null | undefined): string {
  return (valor ?? "").replace(/\D/g, "");
}

/** CUIT con 11 dígitos y dígito verificador correcto; "00000000000" no vale (D14). */
export function cuitValido(valor: string | null | undefined): boolean {
  const cuit = normalizarCuit(valor);
  // El placeholder de once ceros pasa el dígito verificador pero no es un CUIT.
  if (cuit.length !== 11 || /^0+$/.test(cuit)) return false;
  return esCuitValido(cuit);
}

/** Dos CUIT iguales comparando solo dígitos; falso si alguno no es válido (R6, D14). */
export function mismoCuit(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return cuitValido(a) && cuitValido(b) && normalizarCuit(a) === normalizarCuit(b);
}
