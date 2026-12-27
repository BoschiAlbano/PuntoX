"use client";

/**
 * Datos de la pantalla de promociones del proveedor (SPEC-PROV-013, §5.2).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRefrescarComunicados } from "@/components/portal-proveedor/comunicados/useComunicados";
import type { PublicacionFila } from "@/components/portal-proveedor/publicaciones/usePublicaciones";
import { errorDeRespuesta } from "@/components/portal-proveedor/reparto/useReparto";
import { useDebounce } from "@/hooks/useDebounce";
import type { Accion } from "./acciones";
import type { CuerpoPromocion } from "./formulario";
import type { AudienciaPromocion, EstadoPromocion, PromocionDetalle, ResultadoAviso, Superposicion } from "./tipos";

export const URL_PROMOCIONES = "/api/portal-proveedor/promociones";
const URL_PUBLICACIONES = "/api/portal-proveedor/publicaciones";

/** Tabla (`GenericCrud`). */
export const PROMOCIONES_QUERY_KEY = "promociones-proveedor";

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

/** Una promoción recién leída, para editar sobre lo último guardado. */
export function usePromocion(id: number | null) {
  return useQuery<PromocionDetalle>({
    queryKey: ["promocion-detalle", id],
    enabled: id !== null,
    staleTime: Infinity,
    gcTime: 0,
    queryFn: () => pedir(`${URL_PROMOCIONES}?Id=${id}`, "No pudimos abrir la promoción"),
  });
}

export interface RespuestaGuardar {
  Id: number;
  estado: EstadoPromocion;
  aviso: ResultadoAviso | null;
}

/** Crea la promoción o, con `id`, la reemplaza completa. */
export function guardarPromocion(id: number | null, cuerpo: CuerpoPromocion) {
  return pedir<RespuestaGuardar>(
    URL_PROMOCIONES,
    "No se pudo guardar la promoción",
    id === null ? conJson("POST", cuerpo) : conJson("PATCH", { Id: id, accion: "EDITAR", ...cuerpo }),
  );
}

/** Pausar, reanudar, terminar hoy o borrar. Al borrar no hay aviso para contar. */
export async function ejecutarAccion(id: number, accion: Accion): Promise<ResultadoAviso | null> {
  const porDefecto = "No se pudo completar la acción";
  if (accion === "BORRAR") {
    await pedir(`${URL_PROMOCIONES}?Id=${id}`, porDefecto, { method: "DELETE" });
    return null;
  }
  return (await pedir<RespuestaGuardar>(URL_PROMOCIONES, porDefecto, conJson("PATCH", { Id: id, accion }))).aviso;
}

/** Refresca la tabla y, por el aviso, los comunicados y su cupo. */
export function useRefrescarPromociones() {
  const queryClient = useQueryClient();
  const refrescarComunicados = useRefrescarComunicados();
  return () => {
    void queryClient.invalidateQueries({ queryKey: [PROMOCIONES_QUERY_KEY] });
    refrescarComunicados();
  };
}

/** Solo lo que se puede poner en promoción: ni pausado ni dado de baja. */
export async function buscarPublicados(q: string): Promise<PublicacionFila[]> {
  const params = new URLSearchParams({ page: "1", limit: "30", ...(q && { q }) });
  const { data } = await pedir<{ data?: PublicacionFila[] }>(
    `${URL_PUBLICACIONES}?${params}`,
    "No pudimos cargar tus publicaciones",
  );
  return (data ?? []).filter((p) => p.visibilidad !== "PAUSADA" && !p.articulo.dadoDeBaja);
}

export interface AlcancePromocion {
  articuloIds: number[];
  fechaDesde: string;
  fechaHasta: string;
  audiencia: AudienciaPromocion;
  audienciaRefIds: number[];
  excluirId: number | null;
}

/** Aviso de D5. `null` = todavía falta completar algo. Si falla, se sigue sin aviso. */
export function useSuperposiciones(alcance: AlcancePromocion | null): Superposicion[] {
  // Como texto: un objeto nuevo en cada dibujo reiniciaría la demora
  const actual = alcance && JSON.stringify(alcance);
  const cuerpo = useDebounce(actual, 400);
  const { data } = useQuery({
    queryKey: ["promociones-superposiciones", cuerpo],
    enabled: cuerpo !== null,
    staleTime: 0,
    retry: false,
    queryFn: async () =>
      (
        await pedir<{ superposiciones: Superposicion[] }>(
          `${URL_PROMOCIONES}/superposiciones`,
          "No pudimos revisar las superposiciones",
          conJson("POST", JSON.parse(cuerpo!)),
        )
      ).superposiciones,
  });
  // Lo que se calculó para otros datos ya no vale
  return cuerpo === actual ? (data ?? []) : [];
}
