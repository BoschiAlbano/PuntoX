/**
 * Distancia entre el teléfono y el cliente (SPEC-CALLE-002 D6). Funciones puras: la pantalla las
 * usa para avisar antes de guardar, y el servidor para lo que queda guardado.
 */

/** Más lejos que esto se avisa; nunca bloquea. */
export const METROS_LEJOS = 300;
/** Con un margen de error mayor, el dato del GPS no sirve para decir que está lejos. */
export const PRECISION_MAXIMA = 300;

const RADIO_TIERRA = 6_371_000;
const rad = (grados: number) => (grados * Math.PI) / 180;

interface Punto {
  latitud: number;
  longitud: number;
}

/** Metros en línea recta entre dos puntos. */
export function metrosEntre(a: Punto, b: Punto): number {
  const dLat = rad(b.latitud - a.latitud);
  const dLon = rad(b.longitud - a.longitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * RADIO_TIERRA * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** Metros hasta el cliente, o `null` si falta una ubicación o la del teléfono es imprecisa. */
export function distanciaAlCliente(
  telefono: (Punto & { precision?: number }) | null | undefined,
  cliente: Punto | null,
): number | null {
  if (!telefono || !cliente || (telefono.precision ?? 0) > PRECISION_MAXIMA) return null;
  return metrosEntre(telefono, cliente);
}

export const estaLejos = (metros: number | null): boolean => metros !== null && metros > METROS_LEJOS;

/** "450 m" o "1,2 km". */
export function textoDistancia(metros: number): string {
  if (metros < 1000) return `${metros} m`;
  return `${(metros / 1000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} km`;
}
