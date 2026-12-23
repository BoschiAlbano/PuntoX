import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { dynamicDataQueryOptions } from "@/lib/react-query/queryDefaults";
import {
  CajaApiError,
  fetchCajaById,
  leerErrorCaja,
  type RespuestaCierreCaja,
} from "./useCaja";
import type { CajaMonitorDto, ConsolidadoDto } from "@/lib/caja/consolidadoCaja";

/**
 * Supervisión de cajas (SPEC-CAJA-002 T13): monitor de cajas abiertas, consolidados
 * y cierre excepcional. Todo es lectura salvo el cierre excepcional, que usa el mismo
 * `PATCH /api/caja?accion=cerrar` con `cajaId` + motivo. Los tipos son los DTO que
 * arma el servidor (sólo tipos: no se importa código de servidor).
 */

export type { CajaMonitorDto, ConsolidadoDto };

/** Respuesta de `GET /api/cajas/abiertas`. */
export interface MonitorCajasResponse {
  data: CajaMonitorDto[];
  total: number;
  /** Lo que puede hacer quien supervisa; lo decide el servidor, la UI sólo lo lee. */
  permisos: { cierreExcepcional: boolean };
}

export interface FiltrosConsolidado {
  /** Sin sucursal: todas las autorizadas (el comercio). */
  sucursalId?: string | number;
  /** `YYYY-MM-DD` en hora Argentina; vacío = hoy. */
  desde?: string;
  hasta?: string;
}

/** Prefijo bajo `["caja"]`: lo invalida el cierre de caja de `useCaja`. */
const CLAVE_BASE = ["caja", "supervision"] as const;

/** Un 400/403/404 no se arregla reintentando: sólo se reintenta una vez lo transitorio. */
const reintentarSoloTransitorios = (intentos: number, error: unknown) =>
  !(error instanceof CajaApiError && error.status < 500) && intentos < 1;

const sucursalSeleccionada = (sucursalId?: string | number) =>
  sucursalId === undefined || sucursalId === "" ? undefined : String(sucursalId);

const fetchMonitor = async (
  sucursalId?: string | number,
): Promise<MonitorCajasResponse> => {
  const params = new URLSearchParams();
  const sucursal = sucursalSeleccionada(sucursalId);
  if (sucursal) params.set("sucursalId", sucursal);
  const consulta = params.toString();

  const response = await fetch(`/api/cajas/abiertas${consulta ? `?${consulta}` : ""}`);
  if (!response.ok) {
    throw await leerErrorCaja(response, "No se pudieron obtener las cajas abiertas");
  }
  const json = await response.json();
  return {
    data: json.data ?? [],
    total: json.total ?? json.data?.length ?? 0,
    permisos: { cierreExcepcional: json.permisos?.cierreExcepcional === true },
  };
};

const fetchConsolidado = async (
  filtros: FiltrosConsolidado,
): Promise<ConsolidadoDto> => {
  const params = new URLSearchParams();
  const sucursal = sucursalSeleccionada(filtros.sucursalId);
  if (sucursal) params.set("sucursalId", sucursal);
  if (filtros.desde) params.set("desde", filtros.desde);
  if (filtros.hasta) params.set("hasta", filtros.hasta);
  const consulta = params.toString();

  const response = await fetch(
    `/api/cajas/consolidado${consulta ? `?${consulta}` : ""}`,
  );
  if (!response.ok) {
    throw await leerErrorCaja(response, "No se pudo obtener el consolidado");
  }
  const json = await response.json();
  return json.data as ConsolidadoDto;
};

/** Cajas abiertas de las sucursales que el usuario puede supervisar. */
export function useCajasAbiertas(filtros: { sucursalId?: string | number } = {}) {
  const sucursal = sucursalSeleccionada(filtros.sucursalId);
  return useQuery({
    queryKey: [...CLAVE_BASE, "abiertas", sucursal ?? "todas"],
    queryFn: () => fetchMonitor(sucursal),
    ...dynamicDataQueryOptions,
    retry: reintentarSoloTransitorios,
  });
}

/** Consolidado de sólo lectura (abiertas, flujos del período y arqueos cerrados). */
export function useConsolidadoCajas(
  filtros: FiltrosConsolidado = {},
  options: { enabled?: boolean } = {},
) {
  const sucursal = sucursalSeleccionada(filtros.sucursalId);
  const desde = filtros.desde || undefined;
  const hasta = filtros.hasta || undefined;
  return useQuery({
    queryKey: [...CLAVE_BASE, "consolidado", sucursal ?? "todas", desde ?? "", hasta ?? ""],
    queryFn: () => fetchConsolidado({ sucursalId: sucursal, desde, hasta }),
    enabled: options.enabled ?? true,
    ...dynamicDataQueryOptions,
    retry: reintentarSoloTransitorios,
  });
}

/**
 * Detalle fresco de una caja abierta para armar su cierre excepcional (esperado y
 * totales del servidor). Se lee una sola vez y no se recarga al volver al foco, así
 * no cambia mientras la persona escribe el conteo y el motivo.
 */
export function useDetalleCajaParaCierre(cajaId: number, sucursalId: number) {
  return useQuery({
    queryKey: [...CLAVE_BASE, "detalle", cajaId],
    queryFn: () => fetchCajaById(cajaId, sucursalId),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Datos del cierre excepcional de una caja ajena. */
export interface CierreExcepcionalParams {
  cajaId: number;
  /** Sucursal de la caja que se cierra (no la del selector del header). */
  sucursalId: number;
  montoCierre: number;
  motivoDiferencia?: string;
  /** Obligatorio: queda registrado junto con el usuario que supervisa. */
  motivoCierreExcepcional: string;
}

/**
 * Cierre excepcional: supervisión sobre la caja abierta de otra persona, con motivo.
 * Manda `cajaId` y `motivoCierreExcepcional`, y la sucursal de ESA caja.
 */
export function useCierreExcepcionalCaja() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      params: CierreExcepcionalParams,
    ): Promise<RespuestaCierreCaja> => {
      const body: Record<string, unknown> = {
        montoCierre: params.montoCierre,
        cajaId: params.cajaId,
        motivoCierreExcepcional: params.motivoCierreExcepcional.trim(),
      };
      if (params.motivoDiferencia?.trim()) {
        body.motivoDiferencia = params.motivoDiferencia.trim();
      }
      const response = await fetch(
        `/api/caja?accion=cerrar&sucursalId=${params.sucursalId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        throw await leerErrorCaja(response, "Error al cerrar la caja");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["caja"] });
      queryClient.invalidateQueries({ queryKey: ["cajas"] });
    },
  });
}
