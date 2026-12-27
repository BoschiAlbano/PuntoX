/**
 * Tipos y textos de la pantalla de promociones del proveedor (SPEC-PROV-013, §5.4).
 * Funciones puras, seguras para el navegador: de los módulos del servidor, solo tipos.
 */
import type { OpcionAudiencia } from "@/components/portal-proveedor/comunicados/SelectorAudiencia";
import { plural, textoDia } from "@/components/portal-proveedor/comunicados/tipos";
import type { ResultadoAviso } from "@/lib/promociones/aviso";
import type { PromocionDelProveedor, PromocionEnDetalle, Superposicion } from "@/lib/promociones/promociones";
import type { AUDIENCIAS_PROMOCION } from "@/lib/validations/promociones.schema";

/** Una promoción como llega en el JSON; ya trae el `Id` que pide `GenericCrud`. */
export type Promocion = Omit<PromocionDelProveedor, "fechaCreacion"> & { fechaCreacion: string };
/** La que devuelve `?Id=`, para editar. */
export type PromocionDetalle = Omit<PromocionEnDetalle, "fechaCreacion"> & { fechaCreacion: string };
export type EstadoPromocion = Promocion["estado"];
export type TipoPromocion = Promocion["tipo"];
export type AudienciaPromocion = (typeof AUDIENCIAS_PROMOCION)[number];
export type { ResultadoAviso, Superposicion };

/** Hasta cuántos días para adelante puede empezar (el mismo tope que controla el servidor). */
export const DIAS_MAX_INICIO = 90;

export const TEXTO_ESTADO: Record<EstadoPromocion, string> = {
  PROGRAMADA: "Programada",
  VIGENTE: "Vigente",
  AGOTADA: "Agotada",
  PAUSADA: "Pausada",
  TERMINADA: "Terminada",
};

/** La promoción vale para todos los clientes de la audiencia, sigan o no al proveedor (D2). */
export const OPCIONES_AUDIENCIA: OpcionAudiencia[] = [
  { audiencia: "CLIENTES", titulo: "Todos mis clientes", descripcion: "Te sigan o no" },
  { audiencia: "ZONAS", titulo: "Por zona de reparto", descripcion: "Clientes de esas zonas" },
  { audiencia: "LOCALIDADES", titulo: "Por localidad", descripcion: "Clientes de esos lugares" },
  { audiencia: "LISTA_PRECIO", titulo: "Por lista de precios", descripcion: "Clientes con esas listas" },
];

/** "Por zona de reparto: Centro, Norte". */
export function textoAudiencia(p: Pick<Promocion, "audiencia" | "audienciaRefs">): string {
  const base = OPCIONES_AUDIENCIA.find((o) => o.audiencia === p.audiencia)?.titulo ?? "";
  if (p.audienciaRefs.length === 0) return base;
  return `${base}: ${p.audienciaRefs.map((r) => r.nombre ?? "ya no existe").join(", ")}`;
}

/** "AAAA-MM-DD" como "07/12", con el año si no es el de `hoy`. No pasa por `Date`. */
export function fechaCorta(fecha: string, hoy: string): string {
  const [anio, mes, dia] = fecha.split("-");
  return anio === hoy.slice(0, 4) ? `${dia}/${mes}` : `${dia}/${mes}/${anio}`;
}

/** "del 07/12 al 13/12" o "solo el 07/12". */
export function textoVigencia(p: { fechaDesde: string; fechaHasta: string }, hoy: string): string {
  if (p.fechaDesde === p.fechaHasta) return `solo el ${fechaCorta(p.fechaDesde, hoy)}`;
  return `del ${fechaCorta(p.fechaDesde, hoy)} al ${fechaCorta(p.fechaHasta, hoy)}`;
}

export const formatearNumero = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 3 });

/** "20 %" o "Precio especial". */
export const textoRebaja = (p: Pick<Promocion, "tipo" | "porcentaje">) =>
  p.tipo === "PORCENTAJE" ? `${formatearNumero(p.porcentaje ?? 0)} %` : "Precio especial";

/** Cómo quedó el aviso, sin el problema (que se muestra aparte). `null` = nada para decir. */
export function textoAviso(aviso: Pick<ResultadoAviso, "estado" | "fecha" | "alcanzados" | "pendientes"> | null, hoy: string): string | null {
  if (!aviso) return null;
  switch (aviso.estado) {
    case "PROGRAMADO":
      return aviso.fecha !== null && aviso.fecha > hoy
        ? `El aviso a tus seguidores sale el ${textoDia(aviso.fecha)} a la mañana, desde las 8:00.`
        : "El aviso a tus seguidores sale en el próximo envío de las 8:00.";
    case "ENVIADO":
      if (aviso.alcanzados === undefined) {
        return aviso.fecha === null ? "El aviso ya salió." : `El aviso ya salió el ${fechaCorta(aviso.fecha, hoy)}.`;
      }
      return (
        `El aviso ya salió: le llega a ${plural(aviso.alcanzados, "tienda", "tiendas")}.` +
        (aviso.pendientes ? ` Faltan ${plural(aviso.pendientes, "aviso", "avisos")}: se completan solos.` : "")
      );
    case "BORRADOR":
      return "El aviso está como borrador: no sale solo.";
    case "RETIRADO":
      return "El aviso salió y después lo retiraste.";
    default:
      return null;
  }
}
