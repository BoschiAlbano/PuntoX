/**
 * "Buscar por dirección" con Georef, el servicio de direcciones del Estado (SPEC-CALLE-001 D9,
 * PD12). Le llegan solo la calle, la localidad y la provincia: nunca el nombre del cliente.
 * Propone; la persona confirma. Nada depende de que responda.
 */
import { coordenadasValidas, type Coordenadas } from "./ubicacion";

const URL_GEOREF = "https://apis.datos.gob.ar/georef/api/direcciones";
const ESPERA_MS = 5_000;
const MAX_OPCIONES = 5;

export interface OpcionUbicacion extends Coordenadas {
  etiqueta: string;
}

interface RespuestaGeoref {
  direcciones?: {
    nomenclatura?: string;
    ubicacion?: { lat?: number | null; lon?: number | null };
  }[];
}

async function consultar(
  parametros: Record<string, string>,
  pedir: typeof fetch,
  signal: AbortSignal,
): Promise<OpcionUbicacion[]> {
  const query = new URLSearchParams({ ...parametros, max: String(MAX_OPCIONES) });
  const res = await pedir(`${URL_GEOREF}?${query}`, { signal });
  if (!res.ok) throw new Error(`Georef respondió ${res.status}`);
  const json = (await res.json()) as RespuestaGeoref;
  return (json.direcciones ?? []).flatMap((d) => {
    const { lat, lon } = d.ubicacion ?? {};
    const punto = lat != null && lon != null ? coordenadasValidas(lat, lon) : null;
    return punto ? [{ ...punto, etiqueta: d.nomenclatura ?? "Ubicación" }] : [];
  });
}

/** Hasta 5 opciones; `null` si el servicio no respondió. */
export async function buscarDireccion(
  lugar: { direccion: string; localidad: string; provincia: string },
  pedir: typeof fetch = fetch,
): Promise<OpcionUbicacion[] | null> {
  const { direccion, localidad, provincia } = lugar;
  const signal = AbortSignal.timeout(ESPERA_MS);
  try {
    const opciones = await consultar({ direccion, localidad, provincia }, pedir, signal);
    if (opciones.length > 0) return opciones;
    // Algunas localidades figuran en Georef solo como departamento o partido
    return await consultar({ direccion, departamento: localidad, provincia }, pedir, signal);
  } catch {
    return null;
  }
}
