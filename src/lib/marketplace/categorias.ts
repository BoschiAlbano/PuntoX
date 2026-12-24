/**
 * Categorías del Marketplace (SPEC-PROV-011: D8, A1, A2, F3).
 *
 * Funciones puras: reciben los datos ya leídos y no tocan la base. Las rutas del proveedor y
 * del superadmin, y `catalogo.ts`, usan estas reglas para no repetirlas.
 */
import type { Prisma } from "../../../prisma/generated/prisma";

/** Pantalla del proveedor donde se relaciona cada rubro con una categoría. */
export const RUTA_CATEGORIAS = "/portal-proveedor/categorias";

// ─── Categoría válida ────────────────────────────────────────────────────────

/** Relación rubro → categoría tal como se lee de la base (`null` = el rubro no tiene). */
export interface RelacionRubroCategoria {
  categoriaEliminada: boolean;
  rubroEliminado: boolean;
}

export type EstadoCategoriaRubro =
  | "VALIDA"
  | "SIN_CATEGORIA"
  | "CATEGORIA_DESHABILITADA"
  | "RUBRO_ELIMINADO";

/**
 * Estado de la categoría de un rubro. Es válida si existe la relación y ni la categoría ni el
 * rubro están eliminados.
 */
export function estadoCategoriaDeRubro(
  relacion: RelacionRubroCategoria | null | undefined,
): EstadoCategoriaRubro {
  if (!relacion) return "SIN_CATEGORIA";
  if (relacion.rubroEliminado) return "RUBRO_ELIMINADO";
  if (relacion.categoriaEliminada) return "CATEGORIA_DESHABILITADA";
  return "VALIDA";
}

export const tieneCategoriaValida = (relacion: RelacionRubroCategoria | null | undefined) =>
  estadoCategoriaDeRubro(relacion) === "VALIDA";

/**
 * Guarda para quien explora (no es cliente): ve una publicación `PUBLICA` solo con categoría
 * válida. Un cliente la ve igual, sin exigirla (F3).
 */
export function visibleParaQuienExplora(params: {
  visibilidad: string;
  relacion: RelacionRubroCategoria | null | undefined;
}): boolean {
  return params.visibilidad === "PUBLICA" && tieneCategoriaValida(params.relacion);
}

/**
 * Misma guarda como filtro de `Articulo` para SQL: el rubro del artículo tiene una relación
 * con una categoría habilitada del mismo comercio (el rubro no eliminado ya lo exige el
 * propio filtro del rubro).
 */
export function whereArticuloConCategoriaValida(
  proveedorTenantId: number | bigint,
): Prisma.ArticuloWhereInput {
  return {
    Rubro: {
      is: {
        EstaEliminado: false,
        CategoriaMarketplace: {
          some: {
            TenantId: BigInt(proveedorTenantId),
            Categoria: { is: { EstaEliminado: false } },
          },
        },
      },
    },
  };
}

// ─── Mensajes de error (con la forma de resolverlo) ──────────────────────────

/** Hacer pública una publicación, o cambiar su rubro, sin categoría válida (400). */
export function mensajeRubroSinCategoria(rubro: string): string {
  return `Elegí la categoría del Marketplace para el rubro «${rubro}» en Portal → Categorías.`;
}

/** Rubros distintos sin categoría en un masivo (se rechaza entero). */
export function mensajeRubrosSinCategoria(rubros: string[]): string {
  if (rubros.length === 1) return mensajeRubroSinCategoria(rubros[0]);
  const lista = rubros.map((r) => `«${r}»`).join(", ");
  return `Elegí la categoría del Marketplace para los rubros ${lista} en Portal → Categorías.`;
}

/** Quitar la categoría de un rubro con publicaciones públicas (409). */
export function mensajeQuitarCategoriaConPublicas(rubro: string, cantidad: number): string {
  const publicaciones = cantidad === 1 ? "1 publicación pública" : `${cantidad} publicaciones públicas`;
  return `El rubro «${rubro}» tiene ${publicaciones}. Elegí otra categoría o pasalas a «Solo clientes» y volvé a intentar.`;
}

/** La categoría elegida no existe o está deshabilitada (400). */
export function mensajeCategoriaNoDisponible(): string {
  return "La categoría elegida no existe o está deshabilitada. Elegí otra habilitada.";
}

/** Detalles estándar de un error de categoría: a dónde ir a resolverlo. */
export function detallesDeResolucion(extra?: Record<string, unknown>): Record<string, unknown> {
  return { ruta: RUTA_CATEGORIAS, ...extra };
}

/** Un lock de categorías venció (`55P03`): hay otro cambio en curso (409). */
export const MENSAJE_CAMBIO_EN_CURSO =
  "Hay otro cambio de categorías en curso; probá de nuevo en unos segundos.";

// ─── Alcance de deshabilitar una categoría (A1) ──────────────────────────────

/** Una relación rubro → categoría con sus publicaciones públicas asociadas. */
export interface RelacionConPublicas {
  tenantId: number | bigint;
  rubroId: number | bigint;
  publicacionesPublicas: number;
}

export interface AlcanceCategoria {
  rubros: number;
  /** Comercios distintos. */
  comercios: number;
  publicacionesPublicas: number;
}

/** Cuenta rubros, comercios distintos y publicaciones públicas de un conjunto de relaciones. */
export function calcularAlcance(relaciones: readonly RelacionConPublicas[]): AlcanceCategoria {
  const comercios = new Set(relaciones.map((r) => String(r.tenantId)));
  return {
    rubros: relaciones.length,
    comercios: comercios.size,
    publicacionesPublicas: relaciones.reduce((s, r) => s + r.publicacionesPublicas, 0),
  };
}
