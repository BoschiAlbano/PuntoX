"use client";

/**
 * Seguir, dejar de seguir y silenciar a un proveedor (SPEC-PROV-012, D1, D2, D12). El cambio se ve al
 * instante en todas las pantallas que lo muestran y vuelve atrás con un mensaje si la API falla.
 */
import { addToast } from "@heroui/react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { enviar, leer, type ErrorApi } from "@/hooks/useMarketplace";
import type { ProveedorSeguido, Seguimiento } from "@/lib/marketplace/seguimiento";
import type { TipoSilenciable } from "@/lib/validations/comunicados.schema";
import { DIRECTORIO_QUERY_KEY, type RespuestaDirectorio } from "./useExplorarProveedores";

export type SeguimientoDto = Seguimiento;

/** Un ítem de `GET /api/marketplace/seguidos`. */
export type ProveedorSeguidoDto = Omit<ProveedorSeguido, "fechaSeguimiento"> & {
  fechaSeguimiento: string;
  /** Solo en pantalla: se acaba de dejar de seguir y todavía no se refrescó la lista. */
  quitado?: boolean;
};

export interface RespuestaSeguidos {
  data: ProveedorSeguidoDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

export type CambioSeguimiento =
  | { accion: "SEGUIR" }
  | { accion: "DEJAR" }
  | { accion: "PREFERENCIAS"; silenciado: boolean; tiposSilenciados: TipoSilenciable[] };

export const SEGUIDOS_QUERY_KEY = ["marketplace", "seguidos"] as const;
/** La clave de `usePerfilProveedorMarketplace`. */
const PERFIL_QUERY_KEY = ["marketplace", "proveedor"] as const;

/** Escribe el seguimiento de un proveedor en todo lo que ya está cargado. */
function aplicar(queryClient: QueryClient, proveedorId: number, seguimiento: SeguimientoDto | null) {
  queryClient.setQueryData<{ seguimiento?: SeguimientoDto | null }>(
    [...PERFIL_QUERY_KEY, proveedorId],
    (previo) => previo && { ...previo, seguimiento },
  );
  queryClient.setQueriesData<RespuestaDirectorio>(
    { queryKey: [...DIRECTORIO_QUERY_KEY, "lista"] },
    (previo) =>
      previo && {
        ...previo,
        data: previo.data.map((p) => (p.id === proveedorId ? { ...p, seguimiento } : p)),
      },
  );
  queryClient.setQueriesData<RespuestaSeguidos>(
    { queryKey: SEGUIDOS_QUERY_KEY },
    (previo) =>
      previo && {
        ...previo,
        data: previo.data.map((s) =>
          s.proveedor.id === proveedorId ? { ...s, ...seguimiento, quitado: seguimiento === null } : s,
        ),
      },
  );
}

const esperado = (cambio: CambioSeguimiento): SeguimientoDto | null => {
  if (cambio.accion === "DEJAR") return null;
  if (cambio.accion === "SEGUIR") return { silenciado: false, tiposSilenciados: [] };
  return { silenciado: cambio.silenciado, tiposSilenciados: cambio.tiposSilenciados };
};

/** Cambia el seguimiento de un proveedor. `actual` es a lo que se vuelve si falla. */
export function useCambiarSeguimiento(proveedorId: number, actual: SeguimientoDto | null) {
  const queryClient = useQueryClient();
  return useMutation<
    { seguimiento: SeguimientoDto | null },
    ErrorApi,
    CambioSeguimiento,
    { anterior: SeguimientoDto | null }
  >({
    mutationFn: async (cambio) => {
      const base = `/api/marketplace/proveedores/${proveedorId}`;
      if (cambio.accion === "PREFERENCIAS") {
        const { silenciado, tiposSilenciados } = cambio;
        return leer(
          await enviar(`${base}/preferencias`, "PATCH", { silenciado, tiposSilenciados }),
          "No se pudieron guardar tus preferencias",
        );
      }
      const res = await fetch(`${base}/seguir`, {
        method: cambio.accion === "SEGUIR" ? "POST" : "DELETE",
        credentials: "include",
      });
      return leer(
        res,
        cambio.accion === "SEGUIR"
          ? "No se pudo seguir a este proveedor"
          : "No se pudo dejar de seguir a este proveedor",
      );
    },
    onMutate: (cambio) => {
      aplicar(queryClient, proveedorId, esperado(cambio));
      return { anterior: actual };
    },
    onSuccess: ({ seguimiento }) => aplicar(queryClient, proveedorId, seguimiento),
    onError: (error, _cambio, contexto) => {
      aplicar(queryClient, proveedorId, contexto?.anterior ?? null);
      addToast({ title: "No se guardó el cambio", description: error.message, color: "danger" });
      // Pudo cambiar en otra pestaña: se vuelve a leer lo que dice el servidor
      void queryClient.invalidateQueries({ queryKey: [...PERFIL_QUERY_KEY, proveedorId] });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: SEGUIDOS_QUERY_KEY });
    },
  });
}

/** "Proveedores que sigo" (D12). */
export function useSeguidos(consulta: { q?: string; page: number; limit: number }) {
  return useQuery<RespuestaSeguidos, ErrorApi>({
    queryKey: [...SEGUIDOS_QUERY_KEY, consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (consulta.q) params.set("q", consulta.q);
      params.set("page", String(consulta.page));
      params.set("limit", String(consulta.limit));
      const res = await fetch(`/api/marketplace/seguidos?${params}`, { credentials: "include" });
      return leer<RespuestaSeguidos>(res, "No se pudieron cargar los proveedores que seguís");
    },
  });
}
