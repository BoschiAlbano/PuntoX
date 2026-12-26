/**
 * Textos y formatos de la tienda en el Marketplace (SPEC-PROV-003).
 * Funciones puras: sin navegador ni servidor.
 */
import type { EstadoVinculo, PerfilProveedorDto } from "@/hooks/useMarketplace";

type ColorChip = "default" | "success" | "warning" | "danger";

const ESTADOS: Record<EstadoVinculo, { etiqueta: string; color: ColorChip }> = {
  PENDIENTE: { etiqueta: "Pendiente", color: "warning" },
  APROBADO: { etiqueta: "Vinculado", color: "success" },
  RECHAZADO: { etiqueta: "Rechazado", color: "danger" },
  SUSPENDIDO: { etiqueta: "Suspendido", color: "warning" },
  BLOQUEADO: { etiqueta: "Bloqueado", color: "danger" },
  CANCELADO: { etiqueta: "Cancelado", color: "default" },
};

/** Etiqueta corta del estado ("Vinculado", "Suspendido"...). */
export function etiquetaEstado(estado: EstadoVinculo): string {
  return ESTADOS[estado].etiqueta;
}

/** Color del chip del estado. */
export function colorEstado(estado: EstadoVinculo): ColorChip {
  return ESTADOS[estado].color;
}

/** "Suspendido: Deuda vencida" si hay motivo; si no, solo "Suspendido". */
export function textoEstado(estado: EstadoVinculo, motivo?: string | null): string {
  const etiqueta = etiquetaEstado(estado);
  const limpio = motivo?.trim();
  return limpio ? `${etiqueta}: ${limpio}` : etiqueta;
}

/** Nombre de fantasía o, si no hay, razón social. */
export function nombreProveedor(
  proveedor: Pick<PerfilProveedorDto, "razonSocial" | "nombreFantasia"> | null | undefined,
): string {
  if (!proveedor) return "Proveedor";
  return proveedor.nombreFantasia?.trim() || proveedor.razonSocial;
}

/** CUIT de 11 dígitos: lo que se escribe puede traer guiones o espacios. */
export function normalizarCuitEscrito(valor: string): string {
  return valor.replace(/\D/g, "");
}

/** `true` si lo escrito tiene exactamente 11 dígitos. */
export function cuitCompleto(valor: string): boolean {
  return normalizarCuitEscrito(valor).length === 11;
}

/** "20123456786" → "20-12345678-6". */
export function formatearCuit(valor: string): string {
  const d = normalizarCuitEscrito(valor);
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : valor;
}

/** Fecha y hora en horario de Argentina (el servidor guarda en UTC). */
export function formatearFechaHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return fecha.toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Fecha sola en horario de Argentina. */
export function formatearFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return fecha.toLocaleDateString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Un vínculo en estos estados se puede volver a solicitar (D2). */
export function sePuedeSolicitar(estado: EstadoVinculo | null | undefined): boolean {
  return !estado || estado === "RECHAZADO" || estado === "CANCELADO";
}

/** La tienda puede cancelar una solicitud pendiente o un vínculo aprobado o suspendido (D2). */
export function sePuedeCancelar(estado: EstadoVinculo): boolean {
  return estado === "PENDIENTE" || estado === "APROBADO" || estado === "SUSPENDIDO";
}

/** La sucursal de entrega se cambia mientras el vínculo siga vivo (no rechazado ni cancelado). */
export function sePuedeCambiarSucursal(estado: EstadoVinculo): boolean {
  return estado === "PENDIENTE" || estado === "APROBADO" || estado === "SUSPENDIDO";
}

/** El catálogo del proveedor lo ve la tienda con un vínculo aprobado o suspendido (D7, Q4). */
export function sePuedeVerCatalogo(estado: EstadoVinculo): boolean {
  return estado === "APROBADO" || estado === "SUSPENDIDO";
}

/** Importe en pesos sin decimales (pedido mínimo). */
export const formatoPesos = (valor: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(valor);
