/**
 * "Buscar por dirección" con Georef, el servicio de direcciones del Estado (SPEC-CALLE-001 D9,
 * PD12). Le llegan solo la calle, la localidad y la provincia: nunca el nombre del cliente.
 * Propone; la persona confirma. Nada depende de que responda.
 */
import { coordenadasValidas, type Coordenadas } from "./ubicacion";

const URL_GEOREF = "https://apis.datos.gob.ar/georef/api";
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
  const res = await pedir(`${URL_GEOREF}/direcciones?${query}`, { signal });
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

type Lugares = { nombre?: string; centroide?: { lat?: number | null; lon?: number | null } }[];

async function centroDe(
  recurso: "localidades" | "departamentos",
  parametros: Record<string, string>,
  pedir: typeof fetch,
  signal: AbortSignal,
): Promise<Coordenadas | null> {
  const query = new URLSearchParams({ ...parametros, campos: "nombre,centroide", max: String(MAX_OPCIONES) });
  const res = await pedir(`${URL_GEOREF}/${recurso}?${query}`, { signal });
  if (!res.ok) throw new Error(`Georef respondió ${res.status}`);
  const lugares = ((await res.json()) as Record<string, Lugares | undefined>)[recurso] ?? [];
  // La búsqueda es aproximada: "San Miguel" también trae "San Miguel del Monte"
  const lugar = lugares.find((l) => l.nombre === parametros.nombre) ?? lugares[0];
  const { lat, lon } = lugar?.centroide ?? {};
  return lat != null && lon != null ? coordenadasValidas(lat, lon) : null;
}

/** El centro de una localidad o, si no figura, de su departamento; `null` si no se pudo saber. */
export async function centroDeLocalidad(
  lugar: { localidad: string; departamento: string; provincia: string },
  pedir: typeof fetch = fetch,
): Promise<Coordenadas | null> {
  const { localidad, departamento, provincia } = lugar;
  const signal = AbortSignal.timeout(ESPERA_MS);
  try {
    return (
      (await centroDe("localidades", { nombre: localidad, departamento, provincia }, pedir, signal)) ??
      (await centroDe("departamentos", { nombre: departamento, provincia }, pedir, signal))
    );
  } catch {
    return null;
  }
}
