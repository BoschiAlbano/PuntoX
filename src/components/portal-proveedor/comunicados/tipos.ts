/**
 * Tipos y textos de la pantalla de comunicados del proveedor (SPEC-PROV-012, §5.4).
 * Funciones puras, seguras para el navegador: de los módulos del servidor, solo tipos.
 */
import type { ComunicadoDelProveedor } from "@/lib/comunicados/comunicados";
import type { cupoDelDia } from "@/lib/comunicados/limite";
import type { ResumenSeguidores, Seguidor } from "@/lib/comunicados/seguidores";
import type { AUDIENCIAS_MANUALES, TIPOS_COMUNICADO_MANUAL } from "@/lib/validations/comunicados.schema";

/** Un comunicado como llega en el JSON. */
export type Comunicado = Omit<ComunicadoDelProveedor, "fechaEnvio"> & { fechaEnvio: string | null };
/** Fila para `GenericCrud`, que pide un `Id`. */
export type ComunicadoRow = Comunicado & { Id: number };

export type Cupo = Awaited<ReturnType<typeof cupoDelDia>>;
export type TipoComunicado = Comunicado["tipo"];
export type TipoManual = (typeof TIPOS_COMUNICADO_MANUAL)[number];
export type EstadoComunicado = Comunicado["estado"];
export type Audiencia = Comunicado["audiencia"];
export type AudienciaManual = (typeof AUDIENCIAS_MANUALES)[number];
export type AudienciaConRefs = "LOCALIDADES" | "ZONAS" | "LISTA_PRECIO";

/** Localidad, zona o lista elegida. */
export interface Ref {
  id: number;
  nombre: string;
}

export interface ArticuloEnlazado {
  id: number;
  descripcion: string;
}

export type SeguidorFila = Omit<Seguidor, "fechaSeguimiento" | "invitadoEl"> & {
  Id: number;
  fechaSeguimiento: string;
  invitadoEl: string | null;
};
export type { ResumenSeguidores };

/** Hasta cuántos días para adelante se programa (el mismo tope que controla el servidor). */
export const DIAS_MAX_PROGRAMAR = 90;

export const TEXTO_TIPO: Record<TipoComunicado, string> = {
  AVISO: "Aviso",
  NUEVO_PRODUCTO: "Productos nuevos",
  CAMBIO_PRECIO: "Cambio de precios",
  PROMOCION: "Promoción",
  REPOSICION: "Reposición",
  VISITA: "Visita",
};

export const TEXTO_ESTADO: Record<EstadoComunicado, string> = {
  BORRADOR: "Borrador",
  PROGRAMADO: "Programado",
  ENVIADO: "Enviado",
  RETIRADO: "Retirado",
};

export const TEXTO_AUDIENCIA: Record<Audiencia, string> = {
  SEGUIDORES: "Todos mis seguidores",
  CLIENTES: "Solo mis clientes",
  LOCALIDADES: "Por localidad",
  ZONAS: "Por zona de reparto",
  LISTA_PRECIO: "Por lista de precios",
  PIDIERON_AVISO: "Tiendas que pidieron el aviso",
};

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** "Por zona de reparto: Centro, Norte". */
export function textoAudiencia(audiencia: Audiencia, refs: Ref[]): string {
  const base = TEXTO_AUDIENCIA[audiencia];
  return refs.length > 0 ? `${base}: ${refs.map((r) => r.nombre).join(", ")}` : base;
}

/** "AAAA-MM-DD" como "lunes 28/12". */
export function textoDia(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return fecha;
  const dia = d.toLocaleDateString("es-AR", { weekday: "long", timeZone: "UTC" });
  return `${dia} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** Lo que queda del cupo de hoy, en palabras. */
export function textoCupo({ limite, quedan }: Pick<Cupo, "limite" | "quedan">): string {
  if (limite <= 0) return "Tu plan solo incluye avisos automáticos";
  if (quedan <= 0) return `Ya usaste ${limite === 1 ? "tu comunicado" : `tus ${limite} comunicados`} de hoy`;
  return `Te ${quedan === 1 ? "queda" : "quedan"} ${quedan} hoy`;
}

/** Lo mismo para el aviso de una promoción, que les llega solo a clientes (SPEC-PROV-013 D11). */
export const MOTIVO_SIN_CLIENTES =
  "El aviso de una promoción les llega solo a los clientes que te siguen, y no hay ninguno en lo que elegiste, o silenciaron las promociones.";

/** Por qué una audiencia no alcanza a nadie. */
export const MOTIVO_SIN_TIENDAS: Record<AudienciaManual, string> = {
  SEGUIDORES: "Todavía no te sigue ninguna tienda que reciba este tipo de comunicado.",
  CLIENTES: "Ninguno de tus clientes te sigue, o silenciaron este tipo de comunicado.",
  LOCALIDADES: "Ninguna tienda que te sigue está en esas localidades, o silenciaron este tipo de comunicado.",
  ZONAS: "Las zonas llegan solo a clientes que te siguen, y no hay ninguno en las que elegiste.",
  LISTA_PRECIO: "Las listas llegan solo a clientes que te siguen, y ninguno usa las que elegiste.",
};
