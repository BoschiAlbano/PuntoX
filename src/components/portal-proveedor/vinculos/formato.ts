/**
 * Formato y chequeos livianos de la pantalla de vínculos (SPEC-PROV-003, T07).
 * Funciones puras, seguras para el navegador.
 */
import { cuitValido } from "@/lib/vinculos/cuit";

/** ¿El valor es un CUIT que se puede invitar? Es `cuitValido` (D3, D14); la API vuelve a validar. */
export const cuitInvitable = cuitValido;

/** "30712345678" → "30-71234567-8"; si no tiene 11 dígitos, lo deja como está. */
export function formatearCuit(valor: string | null | undefined): string {
  const cuit = (valor ?? "").replace(/\D/g, "");
  if (cuit.length !== 11) return valor?.trim() || "—";
  return `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}`;
}

/** Fecha corta en hora Argentina ("15/12/2026"); "—" si falta o es inválida. */
export function formatearFecha(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "—";
  return fecha.toLocaleDateString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Plazo de pago válido: vacío o entero de 0 a 365 (SPEC-CTA-001, D1). */
export function errorPlazoPago(valor: number | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  if (!Number.isInteger(valor)) return "Ingresá un número entero de días";
  if (valor < 0 || valor > 365) return "El plazo va de 0 a 365 días";
  return null;
}
