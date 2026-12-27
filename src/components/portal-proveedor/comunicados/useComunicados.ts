"use client";

/**
 * Datos de la pantalla de comunicados del proveedor (SPEC-PROV-012, §5.2).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorDeRespuesta } from "@/components/portal-proveedor/reparto/useReparto";
import type { PaginationMeta } from "@/hooks/useProductos";
import { useUserStore } from "@/store/useUserStore";
import type {
  AudienciaManual,
  Comunicado,
  Cupo,
  EstadoComunicado,
  ResumenSeguidores,
  SeguidorFila,
  TipoManual,
} from "./tipos";

export const URL_COMUNICADOS = "/api/portal-proveedor/comunicados";
const URL_SEGUIDORES = "/api/portal-proveedor/seguidores";

/** Tabla (`GenericCrud`). */
export const COMUNICADOS_QUERY_KEY = "comunicados-proveedor";
const CUPO_QUERY_KEY = "comunicados-cupo";
const DETALLE_QUERY_KEY = "comunicado-detalle";
const AUDIENCIA_QUERY_KEY = "comunicados-audiencia";
const SEGUIDORES_QUERY_KEY = "comunicados-seguidores";

/** `fetch` con los errores en castellano, también cuando no hay conexión. */
async function pedir<T>(url: string, porDefecto: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", ...init });
  } catch {
    throw new Error("No pudimos conectarnos. Revisá tu conexión y probá de nuevo");
  }
  if (!res.ok) throw await errorDeRespuesta(res, porDefecto);
  return res.json();
}

const conJson = (method: "POST" | "PATCH", cuerpo: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(cuerpo),
});

/** `puedeEscribir`: administrador o con `comunicados:set`. */
export function usePermisoComunicados() {
  const puedeEscribir = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("comunicados:set"),
  );
  return { puedeEscribir };
}

/** El cupo de hoy. `GenericCrud` solo expone las filas, así que se pide aparte. */
export function useCupo() {
  return useQuery<Cupo>({
    queryKey: [CUPO_QUERY_KEY],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () =>
      (await pedir<{ cupo: Cupo }>(`${URL_COMUNICADOS}?limit=1`, "No pudimos ver cuántos comunicados te quedan"))
        .cupo,
  });
}

/** Un comunicado recién leído, para editar sobre lo último guardado. */
export function useComunicado(id: number | null) {
  return useQuery<Comunicado>({
    queryKey: [DETALLE_QUERY_KEY, id],
    enabled: id !== null,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: () => pedir(`${URL_COMUNICADOS}?Id=${id}`, "No pudimos abrir el comunicado"),
  });
}

/** "Le llega a N tiendas": la misma cuenta que hace el envío. */
export function useAlcance(p: { tipo: TipoManual; audiencia: AudienciaManual; refIds: number[] }, habilitado: boolean) {
  const cuerpo = { ...p, refIds: [...p.refIds].sort((a, b) => a - b) };
  return useQuery<{ tiendas: number; clientes: number }>({
    queryKey: [AUDIENCIA_QUERY_KEY, cuerpo],
    enabled: habilitado,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () =>
      pedir(`${URL_COMUNICADOS}/audiencia`, "No pudimos calcular a cuántas tiendas llega", conJson("POST", cuerpo)),
  });
}

/** Contenido completo: `EDITAR` reemplaza todo, así que van siempre los siete campos. */
export interface CuerpoComunicado {
  tipo: TipoManual;
  titulo: string;
  mensaje: string;
  imagenPath: string | null;
  articuloIds: number[];
  audiencia: AudienciaManual;
  audienciaRefIds: number[];
}

/** Crea el borrador o, con `id`, reemplaza su contenido. */
export function guardarComunicado(id: number | null, cuerpo: CuerpoComunicado) {
  return pedir<{ id: number; estado: EstadoComunicado }>(
    URL_COMUNICADOS,
    "No se pudo guardar el comunicado",
    id === null ? conJson("POST", cuerpo) : conJson("PATCH", { id, accion: "EDITAR", ...cuerpo }),
  );
}

export type AccionComunicado =
  | { id: number; accion: "ENVIAR" | "CANCELAR" | "RETIRAR" }
  | { id: number; accion: "PROGRAMAR"; fecha: string };

/** `alcanzados` y `pendientes` llegan solo al enviar. */
export function accionComunicado(cuerpo: AccionComunicado) {
  return pedir<{ id: number; estado: EstadoComunicado; alcanzados?: number; pendientes?: number }>(
    URL_COMUNICADOS,
    "No se pudo completar la acción",
    conJson("PATCH", cuerpo),
  );
}

export function borrarComunicado(id: number) {
  return pedir<{ ok: true }>(`${URL_COMUNICADOS}?Id=${id}`, "No se pudo borrar el borrador", { method: "DELETE" });
}

export function subirImagen(archivo: File) {
  const datos = new FormData();
  datos.append("imagen", archivo);
  return pedir<{ path: string; url: string }>(`${URL_COMUNICADOS}/imagen`, "No se pudo subir la imagen", {
    method: "POST",
    body: datos,
  });
}

/** Refresca la tabla y el cupo. */
export function useRefrescarComunicados() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: [COMUNICADOS_QUERY_KEY] });
    void queryClient.invalidateQueries({ queryKey: [CUPO_QUERY_KEY] });
  };
}

/** Listas de precios del proveedor, para la audiencia. */
export function useListasDePrecios(habilitado: boolean) {
  return useQuery<{ id: number; nombre: string }[]>({
    queryKey: ["comunicados-listas-precios"],
    enabled: habilitado,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await pedir<{ data?: { Id: number; Nombre: string }[] }>(
        "/api/listas-precios",
        "No pudimos cargar tus listas de precios",
      );
      return (data ?? []).map((l) => ({ id: Number(l.Id), nombre: l.Nombre }));
    },
  });
}

/* ------------------------------ Seguidores ------------------------------ */

export function useSeguidores(p: { q: string; page: number; limit: number }) {
  return useQuery({
    queryKey: [SEGUIDORES_QUERY_KEY, p],
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(p.page), limit: String(p.limit) });
      if (p.q) params.set("q", p.q);
      const json = await pedir<{
        data: Omit<SeguidorFila, "Id">[];
        pagination: PaginationMeta;
        resumen: ResumenSeguidores;
      }>(`${URL_SEGUIDORES}?${params.toString()}`, "No pudimos cargar tus seguidores");
      return { ...json, data: json.data.map((s) => ({ ...s, Id: s.id })) };
    },
  });
}

/** "Invitar a ser cliente": una cada 30 días por seguidor. */
export function useInvitarSeguidor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seguimientoId: number) =>
      pedir<{ invitadoEl: string }>(
        URL_SEGUIDORES,
        "No se pudo mandar la invitación",
        conJson("POST", { seguimientoId }),
      ),
    // También si falla: puede que ya la haya invitado otra persona
    onSettled: () => queryClient.invalidateQueries({ queryKey: [SEGUIDORES_QUERY_KEY] }),
  });
}
