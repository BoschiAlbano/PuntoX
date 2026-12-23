"use client";

/**
 * Hooks de la pestaña "Pendientes de entregas" de Caja › Cobros (SPEC-PROV-008, D15, PD9). El
 * comercio y la sucursal salen de la sesión y del header `x-sucursal-id` que ya manda el cliente.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  PendienteCajaDto,
  RespuestaPendientes,
  ResultadoResolverPendiente,
} from "@/components/portal-proveedor/pedidos/entrega";
import {
  PEDIDOS_QUERY_KEY,
  PEDIDO_DETALLE_QUERY_KEY,
  PENDIENTES_ENTREGAS_QUERY_KEY,
} from "@/components/portal-proveedor/pedidos/usePedidosProveedor";

export const URL_PENDIENTES_ENTREGAS = "/api/caja/pendientes-entregas";
export const LIMITE_PENDIENTES = 20;

/** Arma el error con el mensaje de la API (el de Zod si es una validación). */
async function errorDeRespuesta(res: Response, porDefecto: string): Promise<Error> {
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

/** Los pendientes de la sucursal activa que esperan a la caja, del más viejo al más nuevo. */
export function usePendientesEntregas(page: number) {
  return useQuery<RespuestaPendientes>({
    queryKey: [PENDIENTES_ENTREGAS_QUERY_KEY, "lista", page],
    // Al volver de otra pantalla (por ejemplo, de resolver una NC) tiene que mostrar lo de ahora
    refetchOnMount: true,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const params = new URLSearchParams({ estado: "PENDIENTE", page: String(page), limit: String(LIMITE_PENDIENTES) });
      const res = await fetch(`${URL_PENDIENTES_ENTREGAS}?${params}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudieron cargar los pendientes de entregas");
      return res.json();
    },
  });
}

export interface DatosCobroCorregido {
  monto: number;
  formasPago: { tipoPago: number; monto: number; chequeId?: number }[];
}

/**
 * PATCH `{ id, accion: "RESOLVER", datos? }`: emite la NC (o la devolución) o registra el cobro con la
 * caja abierta de la sucursal activa. `datos` solo vale en un cobro por registrar.
 */
export function useResolverPendiente() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: { pendiente: Pick<PendienteCajaDto, "id">; datos?: DatosCobroCorregido }) => {
      const res = await fetch(URL_PENDIENTES_ENTREGAS, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: args.pendiente.id,
          accion: "RESOLVER",
          ...(args.datos ? { datos: args.datos } : {}),
        }),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo resolver el pendiente");
      return (await res.json()) as ResultadoResolverPendiente;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [PENDIENTES_ENTREGAS_QUERY_KEY] }),
        queryClient.invalidateQueries({ queryKey: [PEDIDOS_QUERY_KEY] }),
        queryClient.invalidateQueries({ queryKey: [PEDIDO_DETALLE_QUERY_KEY] }),
      ]);
    },
  });
}
