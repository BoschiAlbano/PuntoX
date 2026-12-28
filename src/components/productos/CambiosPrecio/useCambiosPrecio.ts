"use client";

/** Datos de la pantalla Cambios de precio (SPEC-PREC-001, §5.2). El comercio sale de la sesión. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRefrescarComunicados } from "@/components/portal-proveedor/comunicados/useComunicados";
import { errorDeRespuesta } from "@/components/portal-proveedor/reparto/useReparto";
import type { PaginationMeta } from "@/hooks/useProductos";
import type {
  CambioAdelantado,
  CambioDelHistorial,
  RenglonDelHistorial,
} from "@/lib/precios/cambios";
import { useUserStore } from "@/store/useUserStore";
import type { AccionCambio, EstadoCambio } from "./textos";

const URL_CAMBIOS = "/api/precios/cambios";
const QUERY_KEY = "cambios-precio";

/** Administrador o con `productos:set`. */
export function usePuedeCambiarPrecios(): boolean {
  return useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("productos:set"),
  );
}

async function pedir<T>(
  url: string,
  { sinConexion, porDefecto }: { sinConexion: string; porDefecto: string },
  init?: RequestInit,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", ...init });
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new Error(sinConexion);
  }
  if (!res.ok) throw await errorDeRespuesta(res, porDefecto);
  return res.json();
}

const LEER = {
  sinConexion: "No pudimos conectarnos. Revisá tu conexión y probá de nuevo",
  porDefecto: "No pudimos cargar los cambios de precio",
};

export interface FiltrosListado {
  q: string;
  estado: EstadoCambio | null;
  sortBy: string;
  sortOrder: "asc" | "desc";
  page: number;
  limit: number;
}

export function useCambiosPrecio(f: FiltrosListado) {
  return useQuery({
    queryKey: [QUERY_KEY, "listado", f],
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        page: String(f.page),
        limit: String(f.limit),
        sortBy: f.sortBy,
        sortOrder: f.sortOrder,
        ...(f.q && { q: f.q }),
        ...(f.estado && { estado: f.estado }),
      });
      return pedir<{ data: CambioDelHistorial[]; pagination: PaginationMeta }>(
        `${URL_CAMBIOS}?${params}`,
        LEER,
        { signal },
      );
    },
  });
}

/** Lo que se puede filtrar en el detalle. */
export type FiltroResultado = "HABIA_CAMBIADO" | "OMITIDO";

export function useDetalleCambio(id: number, resultado: FiltroResultado | null, page: number) {
  return useQuery({
    queryKey: [QUERY_KEY, "detalle", id, resultado, page],
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        Id: String(id),
        page: String(page),
        limit: "20",
        ...(resultado && { resultado }),
      });
      return pedir<{
        cambio: CambioDelHistorial;
        data: RenglonDelHistorial[];
        pagination: PaginationMeta;
      }>(`${URL_CAMBIOS}?${params}`, LEER, { signal });
    },
  });
}

type RespuestaAccion = CambioAdelantado | { id: number; estado: "CANCELADO" };

export function useAccionCambio() {
  const queryClient = useQueryClient();
  const refrescarComunicados = useRefrescarComunicados();
  return useMutation({
    mutationFn: ({ id, accion }: { id: number; accion: AccionCambio }) =>
      pedir<RespuestaAccion>(
        URL_CAMBIOS,
        {
          // Pudo haberse hecho igual: no se invita a repetir a ciegas
          sinConexion: "No pudimos confirmar si se completó. Fijate cómo quedó en el listado.",
          porDefecto: "No se pudo completar la acción",
        },
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, accion }),
        },
      ),
    // También si falla: otro lo pudo haber cancelado o aplicado, o se aplicó una parte
    onSettled: (_data, _error, { accion }) => {
      const claves = [
        QUERY_KEY,
        ...(accion === "APLICAR_AHORA"
          ? ["articulos-con-precios", "productos-generic", "producto-detail"]
          : []),
      ];
      for (const clave of claves) void queryClient.invalidateQueries({ queryKey: [clave] });
      // El aviso que no salió vuelve a borrador
      refrescarComunicados();
    },
  });
}
