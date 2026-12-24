"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { mensajeDeErrorApi } from "@/hooks/useAccionFiscal";
import type { FilaListado } from "@/lib/comprobantes/listado";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

/** Filtros del listado, tal como viajan en la dirección y a la API. */
export const CLAVES_FILTRO = [
  "q", "estado", "tipo", "pago", "sucursalId", "usuarioId", "cajaId",
  "fechaDesde", "fechaHasta", "cobroDesde", "cobroHasta", "fiscalDesde", "fiscalHasta",
] as const;
const CLAVES_PAGINA = ["page", "limit", "sortBy", "sortOrder"] as const;

export type ClaveFiltro = (typeof CLAVES_FILTRO)[number];
export type ClaveListado = ClaveFiltro | (typeof CLAVES_PAGINA)[number];

export const COMPROBANTES_QUERY_KEY = "comprobantes-listado";

export interface ResumenComprobantes {
  porEstado: Record<EstadoVisibleFiscal, number>;
  total: number;
  arcaActiva: boolean;
  usuarios: { id: number; nombre: string }[];
}

export interface RespuestaListado {
  data: FilaListado[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
  arcaActiva: boolean;
}

export async function pedirJson<T>(url: string, porDefecto: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(mensajeDeErrorApi(body, porDefecto));
  return body as T;
}

/**
 * Estado de la pantalla guardado en la dirección: se puede compartir, recargar y volver atrás.
 * Cambiar cualquier filtro vuelve a la primera página.
 */
export function useParametrosUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const cambiar = useCallback(
    (cambios: Record<string, string | number | null>) => {
      const siguiente = new URLSearchParams(params.toString());
      if (!("page" in cambios)) siguiente.delete("page");
      for (const [clave, valor] of Object.entries(cambios)) {
        if (valor === null || valor === "") siguiente.delete(clave);
        else siguiente.set(clave, String(valor));
      }
      const query = siguiente.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  return { params, cambiar };
}

/** Solo las claves pedidas, en orden fijo: la misma búsqueda da la misma clave de caché. */
function consulta(params: URLSearchParams, claves: readonly string[]) {
  const limpia = new URLSearchParams();
  for (const clave of claves) {
    const valor = params.get(clave);
    if (valor) limpia.set(clave, valor);
  }
  return limpia.toString();
}

export function useFiltrosComprobantes() {
  const { params, cambiar } = useParametrosUrl();
  const filtros = useMemo(
    () =>
      Object.fromEntries(
        CLAVES_FILTRO.map((c) => [c, params.get(c)]).filter(([, v]) => v),
      ) as Partial<Record<ClaveFiltro, string>>,
    [params],
  );
  const limpiar = useCallback(
    () => cambiar(Object.fromEntries(CLAVES_FILTRO.map((c) => [c, null]))),
    [cambiar],
  );
  return { params, filtros, cambiar, limpiar };
}

export function useListadoComprobantes(params: URLSearchParams) {
  const query = consulta(params, [...CLAVES_FILTRO, ...CLAVES_PAGINA]);
  return useQuery({
    queryKey: [COMPROBANTES_QUERY_KEY, "lista", query],
    queryFn: () =>
      pedirJson<RespuestaListado>(`/api/comprobantes?${query}`, "No se pudieron cargar los comprobantes"),
    placeholderData: keepPreviousData,
  });
}

/** Contadores por estado, con los mismos filtros salvo el de estado. */
export function useResumenComprobantes(params: URLSearchParams) {
  const query = consulta(params, CLAVES_FILTRO.filter((c) => c !== "estado"));
  return useQuery({
    queryKey: [COMPROBANTES_QUERY_KEY, "resumen", query],
    queryFn: () =>
      pedirJson<ResumenComprobantes>(
        `/api/comprobantes/resumen?${query}`,
        "No se pudieron contar los comprobantes",
      ),
    placeholderData: keepPreviousData,
  });
}
