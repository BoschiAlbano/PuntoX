"use client";

/** Novedades de la tienda (SPEC-PROV-012, D11): listado, detalle, lectura y clics. */
import { useCallback, useEffect, useRef } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { enviar, leer, type ErrorApi } from "@/hooks/useMarketplace";
import type { DetalleNovedad, Novedad } from "@/lib/marketplace/novedades";
import { NOVEDADES_QUERY_KEY, NOVEDADES_SIN_LEER_QUERY_KEY } from "./claves-novedades";
import type { TipoNovedad } from "./tiposComunicado";
import type { ItemGeneralDto } from "./useCatalogoGeneral";

export type NovedadDto = Omit<Novedad, "fecha"> & { fecha: string | null };
export type DetalleNovedadDto = Omit<DetalleNovedad, "fecha" | "articulos"> & {
  fecha: string | null;
  articulos: ItemGeneralDto[];
};

export interface RespuestaNovedades {
  data: NovedadDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  sinLeer: number;
  filtros: { proveedores: { id: number; nombre: string }[] };
}

export interface ConsultaNovedades {
  proveedorId?: number;
  tipo?: TipoNovedad;
  sinLeer?: boolean;
  page: number;
  limit: number;
}

const RUTA = "/api/marketplace/novedades";
const LISTA_QUERY_KEY = [...NOVEDADES_QUERY_KEY, "lista"] as const;

export function useNovedades(consulta: ConsultaNovedades) {
  return useQuery<RespuestaNovedades, ErrorApi>({
    queryKey: [...LISTA_QUERY_KEY, consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (consulta.proveedorId) params.set("proveedorId", String(consulta.proveedorId));
      if (consulta.tipo) params.set("tipo", consulta.tipo);
      if (consulta.sinLeer) params.set("sinLeer", "true");
      params.set("page", String(consulta.page));
      params.set("limit", String(consulta.limit));
      const res = await fetch(`${RUTA}?${params}`, { credentials: "include" });
      return leer<RespuestaNovedades>(res, "No se pudieron cargar las novedades");
    },
  });
}

/** Renglones por página de la tabla de un cambio de precio. */
const ARTICULOS_POR_PAGINA = 10;

/** El detalle de una novedad; `page` es de la tabla del cambio de precio (SPEC-PREC-001). Al abrirla la marca leída y refresca el menú y la campanita. */
export function useDetalleNovedad(id: number | null, abierta: boolean, page = 1) {
  const queryClient = useQueryClient();
  const consulta = useQuery<DetalleNovedadDto, ErrorApi>({
    queryKey: [...NOVEDADES_QUERY_KEY, "detalle", id, page],
    // Al pasar de página queda la anterior; de otra novedad, no
    placeholderData: (previa) => (previa?.id === id ? previa : undefined),
    enabled: abierta && id !== null,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`${RUTA}?Id=${id}&page=${page}&limit=${ARTICULOS_POR_PAGINA}`, { credentials: "include" });
      return leer<DetalleNovedadDto>(res, "No se pudo cargar la novedad");
    },
  });

  const cargada = consulta.data?.id;
  const marcada = useRef<number | null>(null);
  useEffect(() => {
    if (!abierta || cargada === undefined || marcada.current === cargada) return;
    marcada.current = cargada;
    // Si falla queda sin leer: se vuelve a intentar la próxima vez que se abra
    const reintentar = () => {
      marcada.current = null;
    };
    void enviar(RUTA, "PATCH", { comunicadoId: cargada, accion: "LEER" })
      .then((res) => {
        if (!res.ok) return reintentar();
        void queryClient.invalidateQueries({ queryKey: LISTA_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: NOVEDADES_SIN_LEER_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["notificaciones"] });
      })
      .catch(reintentar);
  }, [abierta, cargada, queryClient]);

  return consulta;
}

/** Cuenta el clic en un artículo sin demorar la navegación: `keepalive` lo termina aunque se salga. */
export function useContarClic(comunicadoId: number) {
  return useCallback(() => {
    void fetch(RUTA, {
      method: "PATCH",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comunicadoId, accion: "CLIC" }),
    }).catch(() => undefined);
  }, [comunicadoId]);
}
