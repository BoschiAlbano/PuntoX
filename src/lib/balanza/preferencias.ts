/** Balanza de esta computadora (SPEC-VENT-002, D11 y PD15): se guarda en el navegador. */
import { errorEnDatos, type DatosBalanza } from "./perfiles";

export const CLAVE_BALANZA = "puntox_balanza_v1";

export interface PreferenciasBalanza {
  datos: DatosBalanza;
  /** Identificación del puerto; ver `idPuerto`. */
  puerto: string;
  /** Datos con los que se pasó la prueba de peso; si cambian, deja de valer. */
  prueba: string | null;
}

const orden = (_clave: string, valor: unknown) =>
  valor && typeof valor === "object" && !Array.isArray(valor)
    ? Object.fromEntries(Object.entries(valor).sort(([a], [b]) => a.localeCompare(b)))
    : valor;

/** Resume todo lo que afecta la lectura. */
export const huella = (datos: DatosBalanza, puerto: string) =>
  JSON.stringify({ datos, puerto }, orden);

/** Solo con la prueba vigente se usa en ventas (D14, B5). */
export const estaHabilitada = (p: PreferenciasBalanza | null): p is PreferenciasBalanza =>
  !!p && p.prueba === huella(p.datos, p.puerto);

/** `null` si no hay, si está dañada o si el navegador no deja leer. */
export function leerPreferencias(): PreferenciasBalanza | null {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE_BALANZA) ?? "null");
    if (!p?.datos || typeof p.puerto !== "string" || errorEnDatos(p.datos)) return null;
    return { datos: p.datos, puerto: p.puerto, prueba: typeof p.prueba === "string" ? p.prueba : null };
  } catch {
    return null;
  }
}

/** Devuelve `false` si el navegador no deja guardar. */
export function guardarPreferencias(p: PreferenciasBalanza): boolean {
  try {
    localStorage.setItem(CLAVE_BALANZA, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

export function borrarPreferencias(): void {
  try {
    localStorage.removeItem(CLAVE_BALANZA);
  } catch {
    // Sin acceso al almacenamiento no hay nada que borrar
  }
}
