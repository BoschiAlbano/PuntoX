/**
 * Documento de un cliente: DNI (7 u 8 dígitos) o CUIT/CUIL (11 dígitos, con
 * dígito verificador). Se guarda solo con números. Lo usan la API y el
 * formulario.
 */
import { z } from "zod";

const PESOS_CUIT = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Quita puntos, guiones y espacios ("20-12345678-6" → "20123456786"). */
export function normalizarDocumento(valor: string): string {
  return valor.replace(/[\s.\-]/g, "");
}

export function esCuitValido(cuit: string): boolean {
  if (!/^\d{11}$/.test(cuit)) return false;
  const suma = PESOS_CUIT.reduce((s, peso, i) => s + peso * Number(cuit[i]), 0);
  const resto = 11 - (suma % 11);
  const verificador = resto === 11 ? 0 : resto;
  return verificador === Number(cuit[10]);
}

/** Mensaje de error del documento (ya normalizado), o null si es válido. */
export function errorDocumento(documento: string): string | null {
  if (!documento) return null; // es opcional
  if (!/^\d+$/.test(documento)) return "El DNI o CUIT solo puede tener números";
  if (documento.length === 7 || documento.length === 8) return null;
  if (documento.length === 11) {
    return esCuitValido(documento)
      ? null
      : "El CUIT no es válido: revisá los números";
  }
  return "Ingresá un DNI (7 u 8 dígitos) o un CUIT (11 dígitos)";
}

/** Mensaje de error de un CUIT obligatorio (ya normalizado), o null. */
export function errorCuit(cuit: string): string | null {
  if (!cuit) return "El CUIT es requerido";
  if (!/^\d+$/.test(cuit)) return "El CUIT solo puede tener números";
  if (cuit.length !== 11) return "El CUIT tiene 11 dígitos";
  return esCuitValido(cuit) ? null : "El CUIT no es válido: revisá los números";
}

/** CUIT obligatorio (proveedores); se guarda solo con números. */
export const cuitSchema = z
  .string()
  .transform(normalizarDocumento)
  .superRefine((valor, ctx) => {
    const error = errorCuit(valor);
    if (error) ctx.addIssue({ code: "custom", message: error });
  });

/**
 * Texto de búsqueda sin guiones cuando parece un documento ("20-1234…"), o
 * null si no hace falta buscar de otra forma.
 */
export function documentoParaBuscar(busqueda: string): string | null {
  const sinSeparadores = normalizarDocumento(busqueda);
  return sinSeparadores !== busqueda && /^\d+$/.test(sinSeparadores)
    ? sinSeparadores
    : null;
}

export const documentoSchema = z
  .string()
  .transform(normalizarDocumento)
  .superRefine((valor, ctx) => {
    const error = errorDocumento(valor);
    if (error) ctx.addIssue({ code: "custom", message: error });
  });
