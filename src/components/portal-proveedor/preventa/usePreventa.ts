"use client";

/** Hooks de las pantallas de preventa (SPEC-CALLE-001). El comercio sale de la sesión. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorDeRespuesta } from "@/components/portal-proveedor/reparto/useReparto";
import type { AltaDeLaCalle } from "@/lib/preventa/altas";
import { useUserStore } from "@/store/useUserStore";
import type {
  CambiosDeZona,
  ListaPreventistas,
  OpcionUbicacion,
  PanelPreventa,
  RutaDelDia,
  VisitaDelDia,
  ZonaVenta,
} from "./tipos";

const BASE = "/api/portal-proveedor/preventa";
export const URL_ZONAS_VENTA = `${BASE}/zonas`;
export const URL_CARTERA = `${BASE}/cartera`;
export const ZONAS_VENTA_QUERY_KEY = "preventa-zonas";
export const CARTERA_QUERY_KEY = "preventa-cartera";

/** `puedeEscribir`: administrador o `preventa:set`. `puedeInvitar`: `vinculos:set` (C7). */
export function usePermisoPreventa() {
  const administra = useUserStore((s) =>
    s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN"),
  );
  const permisos = useUserStore((s) => s.permissions);
  return {
    puedeEscribir: administra || permisos.includes("preventa:set"),
    puedeInvitar: administra || permisos.includes("vinculos:set"),
  };
}

export async function pedir<T>(url: string, porDefecto: string, cuerpo?: unknown, metodo = "PATCH"): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    ...(cuerpo !== undefined && {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    }),
  });
  if (!res.ok) throw await errorDeRespuesta(res, porDefecto);
  return res.json();
}

/** Todo lo de preventa sale de los mismos datos: un cambio refresca todas las pantallas. */
function useCambio<Entrada, Salida>(hacer: (entrada: Entrada) => Promise<Salida>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: hacer,
    onSuccess: () =>
      queryClient.invalidateQueries({
        predicate: (q) => String(q.queryKey[0]).startsWith("preventa-"),
      }),
  });
}

export const usePreventistas = (habilitado = true) =>
  useQuery({
    queryKey: ["preventa-preventistas"],
    enabled: habilitado,
    queryFn: () =>
      pedir<ListaPreventistas>(`${BASE}/preventistas`, "No se pudieron cargar los preventistas"),
  });

export const useZonasDeVenta = (habilitado = true) =>
  useQuery({
    queryKey: ["preventa-zonas-activas"],
    enabled: habilitado,
    queryFn: async () =>
      (await pedir<{ data: ZonaVenta[] }>(`${URL_ZONAS_VENTA}?limit=500`, "No se pudieron cargar las zonas"))
        .data,
  });

export const useLocalidadesDeCartera = () =>
  useQuery({
    queryKey: ["preventa-localidades"],
    queryFn: async () =>
      (
        await pedir<{ data: { id: number; nombre: string }[] }>(
          `${URL_CARTERA}?opciones=localidades`,
          "No se pudieron cargar las localidades",
        )
      ).data,
  });

export const useRuta = (preventistaId: number | null, fecha: string) =>
  useQuery({
    queryKey: ["preventa-ruta", preventistaId, fecha],
    enabled: preventistaId !== null && fecha !== "",
    queryFn: () =>
      pedir<RutaDelDia>(
        `${BASE}/ruta?preventistaId=${preventistaId}&fecha=${fecha}`,
        "No se pudo cargar la ruta",
      ),
  });

/** `fecha`: qué día mirar cuando el período es un solo día (SPEC-CALLE-002 PQ5). */
export const usePanel = (periodo: string, preventistaId: number | null, fecha?: string) =>
  useQuery({
    queryKey: ["preventa-panel", periodo, preventistaId, fecha],
    placeholderData: (anterior: PanelPreventa | undefined) => anterior,
    queryFn: () =>
      pedir<PanelPreventa>(
        `${BASE}/panel?periodo=${periodo}${preventistaId ? `&preventistaId=${preventistaId}` : ""}${fecha ? `&fecha=${fecha}` : ""}`,
        "No se pudo cargar el panel",
      ),
  });

export const VISITAS_POR_PAGINA = 20;

export const useVisitasDelDia = (fecha: string, preventistaId: number | null, page: number) =>
  useQuery({
    queryKey: ["preventa-visitas", fecha, preventistaId, page],
    // Los links de las fotos vencen a los 10 minutos
    refetchInterval: 8 * 60_000,
    staleTime: 60_000,
    refetchOnMount: true,
    queryFn: () =>
      pedir<{ data: VisitaDelDia[]; pagination: { total: number; totalPages: number } }>(
        `${BASE}/visitas?fecha=${fecha}&page=${page}&limit=${VISITAS_POR_PAGINA}${preventistaId ? `&preventistaId=${preventistaId}` : ""}`,
        "No se pudieron cargar las visitas",
      ),
  });

export const useDarAccesoDeposito = () =>
  useCambio((usuarioId: number) =>
    pedir<{ agregado: boolean }>(`${BASE}/preventistas`, "No se pudo dar acceso al depósito", {
      usuarioId,
      accion: "DAR_ACCESO_DEPOSITO",
    }),
  );

/** Clientes nuevos de la calle sin revisar (SPEC-CALLE-004 D5). */
export const useClientesNuevos = (page: number) =>
  useQuery({
    queryKey: ["preventa-altas", page],
    refetchOnMount: true,
    queryFn: () =>
      pedir<{
        data: (Omit<AltaDeLaCalle, "fecha"> & { fecha: string | null })[];
        pagination: { total: number; totalPages: number };
      }>(`${BASE}/altas?page=${page}&limit=20`, "No se pudieron cargar los clientes nuevos"),
  });

export const useMarcarRevisado = () =>
  useCambio((clienteId: number) =>
    pedir<{ revisada: true }>(`${BASE}/altas`, "No se pudo marcar como revisado", {
      clienteId,
      accion: "REVISADA",
    }),
  );

export interface CuerpoZonaVenta {
  id?: number;
  nombre: string;
  diasVisita: number[];
  preventistaId: number | null;
  zonaRepartoId: number | null;
}

export const useGuardarZonaVenta = () =>
  useCambio((zona: CuerpoZonaVenta) =>
    pedir<ZonaVenta & { cambios?: CambiosDeZona }>(
      URL_ZONAS_VENTA,
      "No se pudo guardar la zona",
      zona,
      zona.id === undefined ? "POST" : "PATCH",
    ),
  );

export const useReasignarZona = () =>
  useCambio(
    (cuerpo: {
      id: number;
      preventista: boolean;
      dias: boolean;
      diasAnteriores: number[];
      incluirDiasPropios: boolean;
    }) =>
      pedir<{ conPreventista: number; conDias: number }>(
        URL_ZONAS_VENTA,
        "No se pudieron pasar los clientes",
        { ...cuerpo, accion: "REASIGNAR_CLIENTES" },
      ),
  );

export const useCambiarEstadoZonaVenta = () =>
  useCambio(async (id: number): Promise<{ estaEliminado: boolean }> => {
    const res = await fetch(`${URL_ZONAS_VENTA}?Id=${id}`, { method: "DELETE", credentials: "include" });
    if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cambiar el estado de la zona");
    return res.json();
  });

/** Edita un cliente, asigna a varios o los quita de la cartera, según el cuerpo. */
export const useCambiarCartera = () =>
  useCambio((cuerpo: Record<string, unknown>) =>
    pedir<{ clientes?: number }>(URL_CARTERA, "No se pudo guardar la cartera", cuerpo),
  );

export const useGuardarOrden = () =>
  useCambio((cuerpo: { preventistaId: number; fecha: string; ids: number[] }) =>
    pedir<{ success: true }>(`${BASE}/ruta`, "No se pudo guardar el orden", cuerpo),
  );

/**
 * Dónde abrir el mapa de un cliente sin ubicación: la localidad del proveedor. No depende de la
 * cartera, así que se pide una sola vez y los cambios no la refrescan.
 */
export const useCentroMapa = () =>
  useQuery({
    queryKey: ["centro-mapa-proveedor"],
    staleTime: Infinity,
    queryFn: async () =>
      (
        await pedir<{ centro: { latitud: number; longitud: number } | null }>(
          `${BASE}/ubicacion`,
          "No se pudo ubicar la localidad del comercio",
        )
      ).centro ?? null,
  });

/** Propone ubicaciones desde un link o una dirección; no guarda. */
export const useBuscarUbicacion = () =>
  useMutation({
    mutationFn: async (cuerpo: { link: string } | { direccion: string; localidadId: number }) =>
      (
        await pedir<{ opciones: OpcionUbicacion[] }>(
          `${BASE}/ubicacion`,
          "No se pudo buscar la ubicación",
          cuerpo,
          "POST",
        )
      ).opciones,
  });
