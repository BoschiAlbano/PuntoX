/**
 * Ubicación de un cliente desde un link de Google Maps (SPEC-CALLE-001 D9, R5, C1).
 *
 * El link lo pega una persona y, si es corto, lo abre el servidor: por eso solo se siguen
 * direcciones de Google, por https, y se controla cada salto. Nunca se descarga la página:
 * alcanza con la dirección a la que redirige.
 */
export interface Coordenadas {
  latitud: number;
  longitud: number;
}

const MAX_SALTOS = 3;
const ESPERA_MS = 5_000;

const HOST_CORTO = /^(maps\.app\.goo\.gl|goo\.gl)$/;
const HOST_GOOGLE = /^((www|maps|consent)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/;

const NUM = "(-?\\d{1,3}(?:\\.\\d+)?)";
const PAR = new RegExp(`^\\s*${NUM}\\s*,\\s*${NUM}\\s*$`);

const seis = (n: number) => Math.round(n * 1e6) / 1e6;

/** Coordenadas válidas con 6 decimales (unos 10 cm), o `null` si están fuera de rango. */
export function coordenadasValidas(latitud: number, longitud: number): Coordenadas | null {
  if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) return null;
  if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return null;
  return { latitud: seis(latitud), longitud: seis(longitud) };
}

function dePar(texto: string | null | undefined): Coordenadas | null {
  const m = texto?.replace(/^loc:/, "").match(PAR);
  return m ? coordenadasValidas(Number(m[1]), Number(m[2])) : null;
}

/** La dirección, solo si es https (o http) de Google, sin usuario ni puerto raro. */
function urlDeGoogle(texto: string): URL | null {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(texto) ? texto : `https://${texto}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return HOST_CORTO.test(host) || HOST_GOOGLE.test(host) ? url : null;
}

function deUrl(url: URL): Coordenadas | null {
  let camino: string;
  try {
    camino = decodeURIComponent(url.pathname + url.hash).replace(/\+/g, " ");
  } catch {
    return null;
  }
  // El punto del lugar (!3d!4d) es más exacto que el centro de la pantalla (@)
  const lugares = [...camino.matchAll(new RegExp(`!3d${NUM}!4d${NUM}`, "g"))];
  const lugar = lugares.at(-1);
  if (lugar) return coordenadasValidas(Number(lugar[1]), Number(lugar[2]));

  for (const clave of ["query", "q", "destination", "daddr", "ll", "center"]) {
    const par = dePar(url.searchParams.get(clave));
    if (par) return par;
  }
  const enCamino = camino.match(new RegExp(`/(?:place|search|dir/[^/]*)/${NUM},\\s*${NUM}(?:[/?]|$)`));
  if (enCamino) return coordenadasValidas(Number(enCamino[1]), Number(enCamino[2]));

  const centro = camino.match(new RegExp(`@${NUM},${NUM}`));
  return centro ? coordenadasValidas(Number(centro[1]), Number(centro[2])) : null;
}

/** Coordenadas de un link largo de Google Maps, o de "-38.7183, -62.2663" pegado tal cual. */
export function coordenadasDeLink(texto: string): Coordenadas | null {
  const limpio = texto.trim();
  const par = dePar(limpio);
  if (par) return par;
  const url = urlDeGoogle(limpio);
  return url ? deUrl(url) : null;
}

export type ResultadoLink =
  | { ok: true; coordenadas: Coordenadas }
  | { ok: false; motivo: "NO_ES_GOOGLE" | "SIN_COORDENADAS" | "SIN_RESPUESTA" };

/** Como `coordenadasDeLink`, y además abre los links cortos que comparte el teléfono. */
export async function ubicacionDeLink(
  texto: string,
  pedir: typeof fetch = fetch,
): Promise<ResultadoLink> {
  const directas = coordenadasDeLink(texto);
  if (directas) return { ok: true, coordenadas: directas };

  let url = urlDeGoogle(texto.trim());
  if (!url) return { ok: false, motivo: "NO_ES_GOOGLE" };

  const limite = AbortSignal.timeout(ESPERA_MS);
  for (let salto = 0; salto < MAX_SALTOS && HOST_CORTO.test(url.hostname); salto++) {
    url.protocol = "https:";
    let destino: string | null;
    try {
      const res = await pedir(url, { redirect: "manual", signal: limite });
      destino = res.headers.get("location");
      await res.body?.cancel();
    } catch {
      return { ok: false, motivo: "SIN_RESPUESTA" };
    }
    if (!destino) return { ok: false, motivo: "SIN_COORDENADAS" };

    let siguiente: URL | null;
    try {
      siguiente = urlDeGoogle(new URL(destino, url).toString());
      // La pantalla de cookies de Google lleva el destino en `continue`
      const continuar: string | null = siguiente?.searchParams.get("continue") ?? null;
      if (siguiente?.hostname.startsWith("consent.") && continuar) siguiente = urlDeGoogle(continuar);
    } catch {
      siguiente = null;
    }
    if (!siguiente) return { ok: false, motivo: "NO_ES_GOOGLE" };
    const coordenadas = deUrl(siguiente);
    if (coordenadas) return { ok: true, coordenadas };
    url = siguiente;
  }
  return { ok: false, motivo: "SIN_COORDENADAS" };
}

/** Link para abrir en Google Maps: por coordenadas o, sin ellas, por dirección. */
export function linkGoogleMaps(
  coordenadas: Coordenadas | null,
  direccion: string,
): string {
  const query = coordenadas ? `${coordenadas.latitud},${coordenadas.longitud}` : direccion;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
