/**
 * Mensaje y link de WhatsApp para compartir un comprobante (R9 de SPEC-COMP-002).
 * Funciones puras, sin navegador ni servidor.
 *
 * Limitación conocida: el teléfono se pasa a solo dígitos y, si no empieza con
 * 54, se le antepone 549. No se corrigen el "0" de la característica ni el "15"
 * del celular ("011 15 5555-1234" no llega bien): el comercio elige el contacto
 * en WhatsApp o corrige el teléfono del cliente.
 */

const NOMBRE_CONSUMIDOR_FINAL = "consumidor final";

/**
 * Teléfono listo para `wa.me`: solo dígitos y con código de país.
 * Devuelve `null` si no hay teléfono o si, sin símbolos, queda vacío.
 */
export function normalizarTelefonoWhatsapp(
  telefono: string | null | undefined,
): string | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  return digitos.startsWith("54") ? digitos : `549${digitos}`;
}

/**
 * Etiqueta del comprobante para el mensaje y la barra de última venta:
 * "Factura B 0001-00000123" (con punto de venta, el de ARCA) o
 * "Presupuesto 00000025" (sin punto de venta).
 */
export function etiquetaComprobante({
  tipo,
  puntoVenta,
  numero,
}: {
  tipo: string;
  puntoVenta?: number | string | null;
  numero: number | string | null | undefined;
}): string {
  const nro = String(numero ?? "").padStart(8, "0");
  const pv =
    puntoVenta !== null && puntoVenta !== undefined && puntoVenta !== ""
      ? `${String(puntoVenta).padStart(4, "0")}-`
      : "";
  return `${tipo} ${pv}${nro}`;
}

export interface EntradaMensajeComprobante {
  /** Nombre del cliente; vacío o "Consumidor Final" saluda sin nombre. */
  nombreCliente?: string | null;
  /** Ej. "Factura B 0001-00000123". */
  etiqueta: string;
  /** Nombre del comercio. */
  comercio?: string | null;
  /** Link público completo. */
  link: string;
}

/**
 * "Hola {nombre}, te compartimos tu {etiqueta} de {comercio}: {link}".
 * Con el Consumidor Final (o sin nombre): "Hola, te compartimos tu …".
 */
export function armarMensajeComprobante({
  nombreCliente,
  etiqueta,
  comercio,
  link,
}: EntradaMensajeComprobante): string {
  const nombre = (nombreCliente ?? "").trim();
  const saludo =
    !nombre || nombre.toLowerCase() === NOMBRE_CONSUMIDOR_FINAL
      ? "Hola,"
      : `Hola ${nombre},`;
  const deComercio = comercio?.trim() ? ` de ${comercio.trim()}` : "";
  return `${saludo} te compartimos tu ${etiqueta}${deComercio}: ${link}`;
}

/**
 * `https://wa.me/<teléfono>?text=<mensaje>`. Sin teléfono (o vacío tras
 * normalizarlo): `https://wa.me/?text=<mensaje>` y el comercio elige el contacto.
 */
export function urlWhatsappComprobante({
  telefono,
  ...mensaje
}: EntradaMensajeComprobante & {
  telefono?: string | null;
}): string {
  const tel = normalizarTelefonoWhatsapp(telefono) ?? "";
  return `https://wa.me/${tel}?text=${encodeURIComponent(armarMensajeComprobante(mensaje))}`;
}
