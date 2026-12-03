import { fechaArgentina } from "@/lib/utils/rangoFechas";

/**
 * Día del comprobante (`AAAA-MM-DD`) en hora Argentina. Es la única fuente del
 * día: la usan el `CbteFch` que se informa a ARCA y el QR (ticket y PDF), así
 * siempre coinciden. El servidor corre en UTC: no usar `toISOString()` para esto.
 * Acepta un `Date` o un string ISO tal como llega de la API.
 */
export function diaComprobante(fecha: Date | string): string {
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Fecha de comprobante inválida");
  }
  return fechaArgentina(d);
}
