"use client";

/**
 * Hook y tipos del catálogo general del Marketplace (SPEC-PROV-011, D12, R3, F4). Lo que se ve de
 * otro comercio sale solo del DTO de la API (TIENDA-1): el ítem de un no cliente es una lista
 * cerrada, sin precio salvo `precioReferencia`.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { leer, type ErrorApi, type ItemCatalogoDto } from "@/hooks/useMarketplace";

/** Ítem de un proveedor del que la tienda es cliente: el de siempre más la marca de relación. */
export type ItemGeneralClienteDto = ItemCatalogoDto & { relacion: "CLIENTE" };

/** Ítem de un proveedor del directorio sin vínculo (R3). */
export interface ItemGeneralNoClienteDto {
  relacion: "NO_CLIENTE";
  publicacionId: number;
  proveedor: { id: number; nombre: string };
  descripcion: string;
  descripcionLarga: string | null;
  foto: string | null;
  marca: string;
  rubro: string;
  categoria: { id: number; nombre: string } | null;
  unidadVenta: { nombre: string; unidades: number };
  /** Solo si el proveedor muestra su lista por defecto. */
  precioReferencia?: number;
  /** Por qué no hay precio de referencia. */
  motivoSinReferencia?: "OCULTOS" | "NO_CARGADO";
  /** Una promoción para todos los clientes baja su precio (SPEC-PROV-013, D2). */
  enPromocion: boolean;
  /** Solo junto a `precioReferencia`. */
  precioPromocion?: number;
  stock: { tipo: "DISPONIBLE" | "SIN_STOCK"; texto: string };
}

export type ItemGeneralDto = ItemGeneralClienteDto | ItemGeneralNoClienteDto;

export interface RespuestaCatalogoGeneral {
  data: ItemGeneralDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  filtros: {
    proveedores: { id: number; nombre: string; relacion: "CLIENTE" | "NO_CLIENTE" }[];
    categorias: { id: number; nombre: string }[];
  };
  /** `false` si la tienda no tiene localidad: el filtro de zona no se puede usar (F4). */
  zonaDisponible: boolean;
}

export interface ConsultaCatalogoGeneral {
  q?: string;
  categoriaId?: number;
  proveedorId?: number;
  marca?: string;
  soloMisProveedores?: boolean;
  entreganEnMiZona?: boolean;
  enPromocion?: boolean;
  orden?: "az" | "nuevos";
  page?: number;
  limit?: number;
}

export const CATALOGO_GENERAL_QUERY_KEY = ["marketplace", "catalogo-general"] as const;

/** Mínimo de letras para buscar por texto (misma regla que el directorio, D10). */
export const MIN_TEXTO_CATALOGO_GENERAL = 2;

/** Catálogo general; mantiene la página anterior mientras carga la nueva. */
export function useCatalogoGeneral(consulta: ConsultaCatalogoGeneral) {
  return useQuery<RespuestaCatalogoGeneral, ErrorApi>({
    queryKey: [...CATALOGO_GENERAL_QUERY_KEY, consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      const q = consulta.q?.trim();
      if (q && q.length >= MIN_TEXTO_CATALOGO_GENERAL) params.set("q", q);
      const marca = consulta.marca?.trim();
      if (marca) params.set("marca", marca);
      if (consulta.categoriaId) params.set("categoriaId", String(consulta.categoriaId));
      if (consulta.proveedorId) params.set("proveedorId", String(consulta.proveedorId));
      if (consulta.soloMisProveedores) params.set("soloMisProveedores", "true");
      if (consulta.entreganEnMiZona) params.set("entreganEnMiZona", "true");
      if (consulta.enPromocion) params.set("enPromocion", "true");
      params.set("orden", consulta.orden ?? "az");
      params.set("page", String(consulta.page ?? 1));
      params.set("limit", String(consulta.limit ?? 24));
      const res = await fetch(`/api/marketplace/productos?${params.toString()}`, {
        credentials: "include",
      });
      return leer<RespuestaCatalogoGeneral>(res, "No se pudo cargar el catálogo general");
    },
  });
}
