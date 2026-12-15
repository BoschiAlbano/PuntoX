/**
 * Destino seguro tras el login (SPEC-PROV-003, D17).
 *
 * Función pura: se puede importar desde el cliente. Evita la redirección abierta
 * del `callbackUrl`: solo se aceptan rutas internas que empiezan con una sola `/`.
 */

const DESTINO_POR_DEFECTO = "/dashboard";

/** Caracteres de control (U+0000 a U+001F y U+007F) o la barra invertida. */
const CARACTERES_PROHIBIDOS = /[\u0000-\u001f\u007f\\]/;

/** Lo mismo, pero codificado (%00 a %1f, %7f y %5c). */
const CODIFICADOS_PROHIBIDOS = /%(?:[01][0-9a-f]|7f|5c)/i;

/**
 * Devuelve el `callbackUrl` si es una ruta interna segura, o `/dashboard`.
 * Rechaza `//host`, `/\host`, URLs absolutas, controles y sus versiones codificadas.
 */
export function destinoSeguro(callbackUrl: string | null | undefined): string {
  if (typeof callbackUrl !== "string") return DESTINO_POR_DEFECTO;
  if (!callbackUrl.startsWith("/") || callbackUrl.startsWith("//")) {
    return DESTINO_POR_DEFECTO;
  }
  if (
    CARACTERES_PROHIBIDOS.test(callbackUrl) ||
    CODIFICADOS_PROHIBIDOS.test(callbackUrl)
  ) {
    return DESTINO_POR_DEFECTO;
  }
  return callbackUrl;
}
