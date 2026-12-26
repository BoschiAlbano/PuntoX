/**
 * Qué se completa en "Nuevo artículo" al copiar una entrada de la base común
 * (SPEC-ART-001 D9, D10 y D12; plan PD9 y PD10).
 *
 * Funciones puras: comparan la entrada con las marcas, rubros, unidades e IVA que ya tiene el
 * comercio. No crean nada: lo que no existe se propone y se crea recién al guardar.
 */
import type { TiposVenta } from "../../../prisma/generated/prisma";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";

/** Una marca, rubro o unidad del comercio, tal como la devuelven las rutas. */
export interface OpcionCatalogo {
  Id: number;
  Descripcion: string;
  EstaEliminado?: boolean;
}

export interface OpcionRubro extends OpcionCatalogo {
  /** Categoría común relacionada con el rubro (spec 14), si tiene. */
  CategoriaId?: number | null;
}

export interface OpcionIva {
  Id: number;
  /** Prisma manda los decimales como texto en el JSON. */
  Porcentaje: number | string;
  EstaEliminado?: boolean;
}

export type PropuestaReferencia =
  | { tipo: "EXISTENTE"; id: number; nombre: string }
  /** No existe: se crea al guardar el artículo. */
  | { tipo: "CREAR"; nombre: string }
  /** Existe pero está desactivada: hay que reactivarla o elegir otra. */
  | { tipo: "DESACTIVADA"; nombre: string }
  | { tipo: "SIN_DATO" };

const existente = (o: OpcionCatalogo): PropuestaReferencia => ({
  tipo: "EXISTENTE",
  id: o.Id,
  nombre: o.Descripcion,
});

/** Busca por nombre, sin distinguir mayúsculas, acentos ni espacios. */
export function proponerReferencia(
  nombre: string | null | undefined,
  opciones: readonly OpcionCatalogo[],
): PropuestaReferencia {
  const limpio = nombre?.trim().replace(/\s+/g, " ");
  if (!limpio) return { tipo: "SIN_DATO" };

  const buscado = normalizarTexto(limpio);
  const iguales = opciones.filter((o) => normalizarTexto(o.Descripcion) === buscado);
  const activa = iguales.find((o) => !o.EstaEliminado);
  if (activa) return existente(activa);
  if (iguales.length > 0) return { tipo: "DESACTIVADA", nombre: iguales[0].Descripcion };
  return { tipo: "CREAR", nombre: limpio };
}

/** El único rubro activo relacionado con la categoría; si no hay uno solo, por nombre. */
export function proponerRubro(
  categoria: { Id: number; Nombre: string } | null | undefined,
  rubros: readonly OpcionRubro[],
): PropuestaReferencia {
  if (!categoria) return { tipo: "SIN_DATO" };
  const relacionados = rubros.filter((r) => !r.EstaEliminado && r.CategoriaId === categoria.Id);
  if (relacionados.length === 1) return existente(relacionados[0]);
  return proponerReferencia(categoria.Nombre, rubros);
}

/** El IVA activo con ese porcentaje, solo si hay uno; si no, lo elige el comercio. */
export function proponerIva(
  porcentaje: number | string | null | undefined,
  ivas: readonly OpcionIva[],
): number | null {
  if (porcentaje == null || porcentaje === "") return null;
  const iguales = ivas.filter(
    (i) => !i.EstaEliminado && Number(i.Porcentaje) === Number(porcentaje),
  );
  return iguales.length === 1 ? iguales[0].Id : null;
}

/** Lo que se necesita de una entrada de la base para copiarla. */
export interface EntradaParaCopiar {
  CodigoBarra: string;
  Descripcion: string | null;
  Marca: string | null;
  Categoria: { Id: number; Nombre: string } | null;
  IvaPorcentaje: number | string | null;
  TipoVenta: TiposVenta | null;
  UnidadMedida: string | null;
  Revisado: boolean;
}

export interface CatalogosComercio {
  marcas: readonly OpcionCatalogo[];
  rubros: readonly OpcionRubro[];
  unidades: readonly OpcionCatalogo[];
  ivas: readonly OpcionIva[];
}

export interface PropuestaCopia {
  codigoBarra: string;
  descripcion: string | null;
  tipoVenta: TiposVenta | null;
  marca: PropuestaReferencia;
  rubro: PropuestaReferencia;
  unidad: PropuestaReferencia;
  ivaId: number | null;
  /** El IVA sugerido viene de una entrada sin revisar: hay que confirmarlo antes de guardar. */
  confirmarIva: boolean;
}

export function armarPropuesta(
  entrada: EntradaParaCopiar,
  catalogos: CatalogosComercio,
): PropuestaCopia {
  const ivaId = proponerIva(entrada.IvaPorcentaje, catalogos.ivas);
  return {
    codigoBarra: entrada.CodigoBarra,
    descripcion: entrada.Descripcion?.trim() || null,
    tipoVenta: entrada.TipoVenta,
    marca: proponerReferencia(entrada.Marca, catalogos.marcas),
    rubro: proponerRubro(entrada.Categoria, catalogos.rubros),
    unidad: proponerReferencia(entrada.UnidadMedida, catalogos.unidades),
    ivaId,
    confirmarIva: ivaId !== null && !entrada.Revisado,
  };
}
