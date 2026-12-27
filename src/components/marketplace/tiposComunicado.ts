/** Nombres de los tipos de comunicado, como los lee la tienda (SPEC-PROV-012, D2, D11). */
import type { Novedad } from "@/lib/marketplace/novedades";

export type TipoNovedad = Novedad["tipo"];

export const NOMBRE_TIPO: Record<TipoNovedad, string> = {
  NUEVO_PRODUCTO: "Productos nuevos",
  PROMOCION: "Promociones",
  CAMBIO_PRECIO: "Cambios de precio",
  AVISO: "Avisos",
  REPOSICION: "Volvió el stock",
  VISITA: "Visitas",
};

/** "Silenciado", "Sin avisos de: Promociones, Avisos" o `null` si recibe todo. */
export function textoSilencio(s: { silenciado: boolean; tiposSilenciados: string[] }): string | null {
  if (s.silenciado) return "Silenciado: no recibís sus novedades";
  if (s.tiposSilenciados.length === 0) return null;
  const nombres = s.tiposSilenciados.map((t) => NOMBRE_TIPO[t as TipoNovedad] ?? t);
  return `Silenciaste: ${nombres.join(", ")}`;
}
