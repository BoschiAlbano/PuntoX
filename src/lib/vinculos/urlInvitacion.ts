/**
 * Link y texto de la invitación de un proveedor a un cliente (SPEC-PROV-003, D3, D5).
 * Funciones puras.
 */

/** Dominio público de PuntoX, el mismo que usan los emails (`layout.ts`). */
const ORIGEN_POR_DEFECTO = "https://www.puntox.com.ar";

/** Origen sin la barra final. */
function limpiarOrigen(origen: string): string {
  return origen.trim().replace(/\/+$/, "");
}

/**
 * Link público de la invitación: `{origen}/invitacion/{token}`.
 *
 * El link de un comprobante se arma en el navegador con `window.location.origin`;
 * acá, del lado del servidor, las rutas pasan `req.nextUrl.origin` (para que en
 * desarrollo y en las previews el link apunte al mismo sitio). Sin origen, se usa
 * `NEXT_PUBLIC_SITE_URL` y, si tampoco está, el dominio de PuntoX.
 */
export function urlInvitacion(token: string, origen?: string): string {
  const base = limpiarOrigen(
    origen || process.env.NEXT_PUBLIC_SITE_URL || ORIGEN_POR_DEFECTO,
  );
  return `${base}/invitacion/${token}`;
}

/** Mensaje de WhatsApp con el que el proveedor invita a su cliente. */
export function textoWhatsappInvitacion(
  nombreProveedor: string,
  url: string,
): string {
  const nombre = nombreProveedor.trim() || "Tu proveedor";
  return `${nombre} te invita a comprarle por PuntoX. Entrá a este link para aceptar: ${url}`;
}
