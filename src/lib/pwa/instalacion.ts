/**
 * Lógica pura del cartel de instalación (SPEC-PWA-001, §5.2 y R3).
 * Sin acceso global a `window` ni `localStorage`: todo entra por parámetro.
 */

/** Clave de `localStorage` donde se guarda la respuesta (R3). */
export const CLAVE_INSTALACION = "puntox_pwa_instalacion";

export type EstadoInstalacion = "rechazada" | "instalada";

export interface RespuestaInstalacion {
  estado: EstadoInstalacion;
  /** Fecha ISO en que se guardó. */
  fecha: string;
}

/** Variante del cartel: botón "Instalar" o instrucciones de iPhone. */
export type VarianteCartel = "instalar" | "ios";

/** Pantallas donde puede aparecer el cartel (comparación exacta). */
export const RUTAS_CARTEL = ["/signin", "/dashboard"];

type StorageLectura = Pick<Storage, "getItem">;
type StorageEscritura = Pick<Storage, "setItem">;

const ESTADOS: readonly string[] = ["rechazada", "instalada"];

/**
 * Lee la respuesta guardada (R3). Devuelve `null` si no hay storage,
 * no hay clave, el JSON está roto, el estado es desconocido o el
 * storage lanza (modo privado estricto).
 */
export function leerRespuesta(
  storage: StorageLectura | null | undefined,
): RespuestaInstalacion | null {
  if (!storage) return null;
  try {
    const crudo = storage.getItem(CLAVE_INSTALACION);
    if (!crudo) return null;
    const valor: unknown = JSON.parse(crudo);
    if (!valor || typeof valor !== "object") return null;
    const { estado, fecha } = valor as Record<string, unknown>;
    if (typeof estado !== "string" || !ESTADOS.includes(estado)) return null;
    return {
      estado: estado as EstadoInstalacion,
      fecha: typeof fecha === "string" ? fecha : "",
    };
  } catch {
    return null;
  }
}

/**
 * Guarda la respuesta (R3) y la devuelve armada. Nunca lanza: si el
 * storage no está disponible, la respuesta igual vuelve para que el
 * llamador la recuerde mientras la pestaña esté abierta.
 */
export function guardarRespuesta(
  storage: StorageEscritura | null | undefined,
  estado: EstadoInstalacion,
): RespuestaInstalacion {
  const respuesta: RespuestaInstalacion = {
    estado,
    fecha: new Date().toISOString(),
  };
  try {
    storage?.setItem(CLAVE_INSTALACION, JSON.stringify(respuesta));
  } catch {
    // Sin storage: se ignora (R3).
  }
  return respuesta;
}

export interface EntradaDecision {
  ruta: string;
  modoApp: boolean;
  respuesta: RespuestaInstalacion | null;
  hayEvento: boolean;
  esIosSafari: boolean;
}

/**
 * Decide si se muestra el cartel y con qué variante (§5.2).
 * Requiere ruta válida, no modo app y sin respuesta guardada; después,
 * "instalar" si hay evento del navegador (gana sobre iOS) o "ios" si es
 * Safari de iPhone/iPad. Si no, `null`.
 */
export function debeMostrarCartel(
  entrada: EntradaDecision,
): VarianteCartel | null {
  const { ruta, modoApp, respuesta, hayEvento, esIosSafari } = entrada;
  if (!RUTAS_CARTEL.includes(ruta)) return null;
  if (modoApp) return null;
  if (respuesta) return null;
  if (hayEvento) return "instalar";
  if (esIosSafari) return "ios";
  return null;
}
