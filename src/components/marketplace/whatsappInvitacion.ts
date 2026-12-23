/**
 * "Todavía no uso PuntoX" en la página pública de la invitación (SPEC-PROV-003,
 * D5, D15): arma el link de WhatsApp al número comercial de PuntoX.
 * Funciones puras.
 */

/** Variables de entorno que importan (se pasan para poder probarlas). */
export interface EntornoWhatsapp {
  NEXT_PUBLIC_WHATSAPP_COMERCIAL?: string;
  NEXT_PUBLIC_WHATSAPP_RENOVACION?: string;
}

/** Solo dígitos, o `null` si queda vacío. */
function soloDigitos(valor: string | undefined): string | null {
  const digitos = (valor ?? "").replace(/\D/g, "");
  return digitos || null;
}

/**
 * Número comercial de PuntoX con código de país (D15): `NEXT_PUBLIC_WHATSAPP_COMERCIAL`
 * y, si no está, `NEXT_PUBLIC_WHATSAPP_RENOVACION`. `null` si no hay ninguno.
 */
export function numeroComercialPuntoX(env?: EntornoWhatsapp): string | null {
  // Se leen por nombre fijo: Next solo reemplaza `process.env.NEXT_PUBLIC_X` literal
  const comercial = env ? env.NEXT_PUBLIC_WHATSAPP_COMERCIAL : process.env.NEXT_PUBLIC_WHATSAPP_COMERCIAL;
  const renovacion = env ? env.NEXT_PUBLIC_WHATSAPP_RENOVACION : process.env.NEXT_PUBLIC_WHATSAPP_RENOVACION;
  return soloDigitos(comercial) ?? soloDigitos(renovacion);
}

/**
 * `https://wa.me/{numero}?text=...` con el mensaje de la tienda que todavía no
 * tiene cuenta. `null` si no hay número (D15).
 */
export function urlWhatsappTiendaNueva(params: {
  nombreProveedor: string;
  urlInvitacion: string;
  env?: EntornoWhatsapp;
}): string | null {
  const numero = numeroComercialPuntoX(params.env);
  if (!numero) return null;
  const texto = `Hola, ${params.nombreProveedor} me invitó a comprarle por PuntoX y todavía no tengo cuenta. Invitación: ${params.urlInvitacion}`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

/** Link del login que vuelve a la pantalla de aceptación (E5, D5, D17). */
export function urlLoginParaInvitacion(token: string): string {
  const destino = `/compras/marketplace/vincular/${encodeURIComponent(token)}`;
  return `/signin?callbackUrl=${encodeURIComponent(destino)}`;
}
