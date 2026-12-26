"use client";

/**
 * Hooks de la pantalla "Categorías" del proveedor (SPEC-PROV-011, D8, A2).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { extractErrorMessage } from "@/lib/auth/errorHandler";

export type EstadoCategoriaRubro =
  | "VALIDA"
  | "SIN_CATEGORIA"
  | "CATEGORIA_DESHABILITADA"
  | "RUBRO_ELIMINADO";

export interface RubroCategoria {
  rubroId: number;
  nombre: string;
  categoria: { id: number; nombre: string } | null;
  estado: EstadoCategoriaRubro;
  publicacionesPublicas: number;
}

export interface CategoriaOpcion {
  id: number;
  nombre: string;
}

export interface RespuestaCategorias {
  rubros: RubroCategoria[];
  categorias: CategoriaOpcion[];
}

/** Un rubro que no se pudo dejar sin categoría porque tiene publicaciones públicas (409). */
export interface RubroBloqueado {
  rubroId: number;
  rubro: string;
  publicacionesPublicas: number;
}

export interface Asignacion {
  rubroId: number;
  categoriaId: number | null;
}

/** Error del guardado; el 409 trae los rubros bloqueados para avisar uno por uno. */
export class ErrorGuardarCategorias extends Error {
  constructor(
    mensaje: string,
    readonly bloqueados: RubroBloqueado[] = [],
  ) {
    super(mensaje);
  }
}

export const CATEGORIAS_QUERY_KEY = ["portal-proveedor", "categorias"] as const;
const URL_CATEGORIAS = "/api/portal-proveedor/categorias";

/** Puede editar si es administrador o tiene `publicaciones:set`. */
export function usePermisoCategorias() {
  const puedeEscribir = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("publicaciones:set"),
  );
  return { puedeEscribir };
}

export function useCategorias() {
  const queryClient = useQueryClient();

  const query = useQuery<RespuestaCategorias>({
    queryKey: CATEGORIAS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(URL_CATEGORIAS, { credentials: "include" });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(extractErrorMessage(payload, "No se pudieron cargar las categorías"));
      }
      return res.json();
    },
  });

  const guardar = useMutation({
    mutationFn: async (asignaciones: Asignacion[]) => {
      const res = await fetch(URL_CATEGORIAS, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ asignaciones }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        const mensaje = extractErrorMessage(payload, "No se pudieron guardar las categorías");
        const rubros = payload?.error?.details?.rubros;
        throw new ErrorGuardarCategorias(
          mensaje,
          res.status === 409 && Array.isArray(rubros) ? (rubros as RubroBloqueado[]) : [],
        );
      }
      return res.json() as Promise<{ asignados: number; quitados: number }>;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CATEGORIAS_QUERY_KEY }),
  });

  return { query, guardar };
}
