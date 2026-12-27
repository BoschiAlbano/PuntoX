"use client";

/**
 * Hooks y tipos de "Explorar proveedores" (SPEC-PROV-011, D9 a D11, F4). Lo que se ve de otro
 * comercio sale solo del DTO de la API (TIENDA-1). El comercio sale de la sesión.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { leer, type ErrorApi, type EstadoVinculo } from "@/hooks/useMarketplace";
import type { Seguimiento } from "@/lib/marketplace/seguimiento";

/** Un proveedor del directorio, como lo arma `GET /api/marketplace/proveedores`. */
export interface ProveedorDirectorioDto {
  id: number;
  nombre: string;
  logo: string | null;
  localidad: string | null;
  descripcion: string | null;
  verificado?: boolean;
  /** Estado del vínculo de la tienda con él; `null` si nunca hubo uno. */
  estadoVinculo: EstadoVinculo | null;
  /** SPEC-PROV-012: `null` si la tienda no lo sigue. */
  seguimiento?: Seguimiento | null;
  montoMinimo: number;
  diasEntregaFueraZona: number | null;
  /** `null` si la tienda no tiene localidad (no se puede calcular). */
  repartoEnTuZona: boolean | null;
  diasReparto: string | null;
}

export interface RespuestaDirectorio {
  data: ProveedorDirectorioDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  /** `false` si la tienda no tiene localidad: el filtro por zona no se puede aplicar (F4). */
  zonaDisponible: boolean;
  aviso: string | null;
}

export interface ConsultaDirectorio {
  q?: string;
  categoriaId?: number;
  soloMiZona?: boolean;
  page?: number;
  limit?: number;
}

/** Condiciones de D11 de la página de un proveedor (lista cerrada). */
export interface CondicionesProveedorDto {
  montoMinimo: number;
  aceptaContraEntrega: boolean;
  aceptaAnticipado: boolean;
  diasEntregaFueraZona: number | null;
  zonaDisponible: boolean;
  repartoEnTuZona: boolean | null;
  diasReparto: string | null;
  preciosPublicos: "OCULTOS" | "LISTA_POR_DEFECTO";
}

/** Lo que suman SPEC-PROV-011 y SPEC-PROV-012 a `GET /api/marketplace/proveedores/[id]`. */
export interface DatosDirectorioProveedor {
  relacion?: "CLIENTE" | "NO_CLIENTE";
  verificado?: boolean;
  condiciones?: CondicionesProveedorDto | null;
  /** `null` si la tienda no lo sigue. */
  seguimiento?: Seguimiento | null;
}

export interface CategoriaMarketplaceDto {
  id: number;
  nombre: string;
}

export const DIRECTORIO_QUERY_KEY = ["marketplace", "directorio"] as const;

/** Mínimo de letras para filtrar por texto (D10). */
export const MIN_TEXTO_DIRECTORIO = 2;

/** Lista del directorio; mantiene la página anterior mientras carga la nueva. */
export function useExplorarProveedores(consulta: ConsultaDirectorio) {
  return useQuery<RespuestaDirectorio, ErrorApi>({
    queryKey: [...DIRECTORIO_QUERY_KEY, "lista", consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      const q = consulta.q?.trim();
      if (q && q.length >= MIN_TEXTO_DIRECTORIO) params.set("q", q);
      if (consulta.categoriaId) params.set("categoriaId", String(consulta.categoriaId));
      if (consulta.soloMiZona) params.set("soloMiZona", "true");
      params.set("page", String(consulta.page ?? 1));
      params.set("limit", String(consulta.limit ?? 12));
      const res = await fetch(`/api/marketplace/proveedores?${params.toString()}`, {
        credentials: "include",
      });
      return leer<RespuestaDirectorio>(res, "No se pudo cargar el directorio de proveedores");
    },
  });
}

/**
 * Categorías para el filtro. Si la lista no está disponible, la pantalla oculta el filtro y el
 * resto sigue andando.
 */
export function useCategoriasMarketplace() {
  return useQuery<CategoriaMarketplaceDto[], ErrorApi>({
    queryKey: [...DIRECTORIO_QUERY_KEY, "categorias"],
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: async () => {
      const res = await fetch("/api/marketplace/categorias", { credentials: "include" });
      const cuerpo = await leer<{ data: CategoriaMarketplaceDto[] }>(
        res,
        "No se pudieron cargar las categorías",
      );
      return cuerpo.data ?? [];
    },
  });
}
