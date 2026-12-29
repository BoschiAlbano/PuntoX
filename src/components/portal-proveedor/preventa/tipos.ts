/** Tipos y textos de las pantallas de preventa (SPEC-CALLE-001 §5.2, §5.4). */
import type { FilaCartera as CarteraServidor } from "@/lib/preventa/cartera";
import type { leerRuta } from "@/lib/preventa/cartera";
import type { PreventistaAsignado } from "@/lib/preventa/preventistas";
import type { listarPreventistas } from "@/lib/preventa/preventistas";
import type { VisitaDelDia as VisitaServidor } from "@/lib/preventa/visitas";
import type { FilaZonaVenta } from "@/lib/preventa/zonas";
import { DIAS_SEMANA } from "@/components/portal-proveedor/reparto/tipos";

export type { PanelPreventa } from "@/lib/preventa/panel";
/** Una fila de "Visitas del día": la fecha llega como texto. */
export type VisitaDelDia = Omit<VisitaServidor, "fechaHora"> & { fechaHora: string };
export type ZonaVenta = FilaZonaVenta;
export type ZonaVentaRow = ZonaVenta & { Id: number; EstaEliminado: boolean };
export type FilaCartera = CarteraServidor;
export type CarteraRow = FilaCartera & { Id: number };
export type RutaDelDia = Awaited<ReturnType<typeof leerRuta>>;
export type ClienteDeLaRuta = RutaDelDia["clientes"][number];
export type ListaPreventistas = Awaited<ReturnType<typeof listarPreventistas>>;

/** Qué cambió al guardar una zona, para preguntar por sus clientes (D7). */
export interface CambiosDeZona {
  preventista: boolean;
  dias: boolean;
  diasAnteriores: number[];
  clientesConDiasPropios: number;
}

export interface OpcionUbicacion {
  etiqueta: string;
  latitud: number;
  longitud: number;
}

export const FRECUENCIAS = [
  { valor: 1, texto: "Todas las semanas" },
  { valor: 2, texto: "Cada 2 semanas" },
  { valor: 4, texto: "Cada 4 semanas" },
] as const;

export const textoFrecuencia = (semanas: number): string =>
  FRECUENCIAS.find((f) => f.valor === semanas)?.texto ?? `Cada ${semanas} semanas`;

/** "lunes y jueves", "lunes, martes y jueves". */
export function textoDias(dias: readonly number[]): string {
  const nombres = DIAS_SEMANA.filter((d) => dias.includes(d.valor)).map((d) => d.largo.toLowerCase());
  return nombres.length < 2
    ? (nombres[0] ?? "")
    : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}

/** "Sin preventista", "Juan Pérez" o "Juan Pérez (ya no es preventista)". */
export function textoPreventista(p: PreventistaAsignado | null): string {
  if (!p) return "Sin preventista";
  return p.vigente ? p.nombre : `${p.nombre} (ya no es preventista)`;
}

export const cantidadDeClientes = (n: number): string => (n === 1 ? "1 cliente" : `${n} clientes`);
