"use client";

/**
 * Hooks de la pantalla de reparto del proveedor (SPEC-PROV-007, §5.2, §5.4).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import type {
  ConfiguracionReparto,
  CuerpoZona,
  FormaEntregaReparto,
  LocalidadOcupada,
  ResultadoCambioEstadoZona,
  VistaPreviaReparto,
  Zona,
} from "./tipos";

/** Tabla de zonas (`GenericCrud`); las mutaciones la invalidan. */
export const ZONAS_QUERY_KEY = "reparto-zonas";
/** Zonas activas para los filtros (la bandeja de pedidos). */
export const ZONAS_ACTIVAS_QUERY_KEY = "reparto-zonas-activas";
/** Localidades que ya están en una zona: `[clave, excluirZonaId]`. */
export const OCUPADAS_QUERY_KEY = "reparto-localidades-ocupadas";
export const CONFIGURACION_QUERY_KEY = ["reparto-configuracion"] as const;
/** Vista previa: `[clave, params]`. */
export const VISTA_PREVIA_QUERY_KEY = "reparto-vista-previa";

export const URL_ZONAS = "/api/portal-proveedor/reparto/zonas";
const URL_CONFIGURACION = "/api/portal-proveedor/reparto/configuracion";
const URL_VISTA_PREVIA = "/api/portal-proveedor/reparto/vista-previa";

/** Arma el error con el mensaje de la API; en un 400 de Zod, el de la primera validación. */
export async function errorDeRespuesta(res: Response, porDefecto: string): Promise<Error> {
  const payload = await res.json().catch(() => null);
  const error = payload && typeof payload === "object" ? payload.error : null;
  const detalle = error?.details?.issues?.[0]?.message;
  const mensaje =
    (typeof detalle === "string" && detalle) ||
    (typeof error?.message === "string" && error.message) ||
    (typeof error === "string" && error) ||
    porDefecto;
  return new Error(mensaje);
}

/** Qué puede hacer el usuario: `puedeEscribir` si es administrador o tiene `reparto:set`. */
export function usePermisoReparto() {
  const puedeEscribir = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("reparto:set"),
  );
  return { puedeEscribir };
}

/** Las zonas activas del proveedor (para el filtro de la bandeja); vacío si no se pueden leer. */
export function useZonasActivas(habilitado = true) {
  return useQuery<Zona[]>({
    queryKey: [ZONAS_ACTIVAS_QUERY_KEY],
    enabled: habilitado,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await fetch(`${URL_ZONAS}?limit=200`, { credentials: "include" });
      if (!res.ok) return [];
      const json = await res.json().catch(() => null);
      return Array.isArray(json?.data) ? (json.data as Zona[]) : [];
    },
  });
}

/** Localidades ya usadas por las zonas (menos la que se está editando). */
export function useLocalidadesOcupadas(excluirZonaId: number | null, habilitado: boolean) {
  return useQuery<LocalidadOcupada[]>({
    queryKey: [OCUPADAS_QUERY_KEY, excluirZonaId],
    enabled: habilitado,
    // Siempre fresco: otra persona pudo ocupar una localidad
    staleTime: 0,
    queryFn: async () => {
      const params = new URLSearchParams({ localidades: "ocupadas" });
      if (excluirZonaId !== null) params.set("excluirZonaId", String(excluirZonaId));
      const res = await fetch(`${URL_ZONAS}?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudieron cargar las localidades ocupadas");
      const json = await res.json();
      return Array.isArray(json?.data) ? (json.data as LocalidadOcupada[]) : [];
    },
  });
}

/** Refresca la tabla de zonas, el filtro de la bandeja, las localidades ocupadas y la configuración. */
function useRefrescarZonas() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [ZONAS_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [ZONAS_ACTIVAS_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [OCUPADAS_QUERY_KEY] }),
      // `hayZonas` (aviso D13) y la vista previa dependen de las zonas
      queryClient.invalidateQueries({ queryKey: CONFIGURACION_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: [VISTA_PREVIA_QUERY_KEY] }),
    ]);
}

/** Crea (POST) o edita (PATCH) una zona. Los 409 llegan con el texto de pantalla de la API. */
export function useGuardarZona() {
  const refrescar = useRefrescarZonas();
  return useMutation({
    mutationFn: async (cuerpo: CuerpoZona): Promise<Zona> => {
      const edita = cuerpo.id !== undefined;
      const res = await fetch(URL_ZONAS, {
        method: edita ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo guardar la zona");
      return res.json();
    },
    onSuccess: refrescar,
  });
}

/** Alterna la baja lógica de una zona (`DELETE ?Id=`): desactivar libera sus localidades. */
export function useCambiarEstadoZona() {
  const refrescar = useRefrescarZonas();
  return useMutation({
    mutationFn: async (id: number): Promise<ResultadoCambioEstadoZona> => {
      const res = await fetch(`${URL_ZONAS}?Id=${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cambiar el estado de la zona");
      return res.json();
    },
    onSuccess: refrescar,
  });
}

/** La configuración de reparto del proveedor. */
export function useConfiguracionReparto() {
  return useQuery<ConfiguracionReparto>({
    queryKey: CONFIGURACION_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(URL_CONFIGURACION, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cargar la configuración");
      return res.json();
    },
  });
}

/** Cuerpo del PUT: los cuatro campos, siempre. */
export interface CuerpoConfiguracion {
  horarioCorte: string | null;
  diasPreparacion: number;
  diasEntregaFueraZona: number | null;
  fechasSinReparto: { fecha: string; motivo: string | null }[];
}

/** PUT de la configuración; sin perfil comercial responde 409 "Completá primero tu perfil comercial". */
export function useGuardarConfiguracion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (cuerpo: CuerpoConfiguracion): Promise<ConfiguracionReparto> => {
      const res = await fetch(URL_CONFIGURACION, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo guardar la configuración");
      return res.json();
    },
    onSuccess: (guardada) => {
      queryClient.setQueryData(CONFIGURACION_QUERY_KEY, guardada);
      // La vista previa usa la configuración guardada
      return queryClient.invalidateQueries({ queryKey: [VISTA_PREVIA_QUERY_KEY] });
    },
  });
}

export interface ParamsVistaPrevia {
  formaEntrega: FormaEntregaReparto;
  /** Obligatoria con reparto; con retiro no se usa. */
  localidadId: number | null;
  /** ISO con zona; `null` = ahora. */
  momento: string | null;
}

/** La fecha que daría la configuración guardada (D9). Sin parámetros suficientes no consulta. */
export function useVistaPrevia(params: ParamsVistaPrevia) {
  const listo = params.formaEntrega === "RETIRO" || params.localidadId !== null;
  return useQuery<VistaPreviaReparto>({
    queryKey: [VISTA_PREVIA_QUERY_KEY, params],
    enabled: listo,
    staleTime: 0,
    queryFn: async () => {
      const query = new URLSearchParams({ formaEntrega: params.formaEntrega });
      if (params.formaEntrega === "REPARTO" && params.localidadId !== null) {
        query.set("localidadId", String(params.localidadId));
      }
      if (params.momento) query.set("momento", params.momento);
      const res = await fetch(`${URL_VISTA_PREVIA}?${query.toString()}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo calcular la vista previa");
      return res.json();
    },
  });
}
