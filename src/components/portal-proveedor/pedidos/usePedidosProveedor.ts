"use client";

/**
 * Hooks de la pantalla de pedidos del proveedor (SPEC-PROV-005, T11, §5.2).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { tipoComercioDe } from "@/lib/tenant/modulos";
import {
  PEDIDOS_QUERY_KEY,
  PEDIDOS_RESUMEN_QUERY_KEY,
  PEDIDO_DETALLE_QUERY_KEY,
} from "./claves";
import type { PendienteCajaDto, RespuestaPendientes } from "./entrega";
import type {
  CuerpoPedidoInterno,
  FormaEntrega,
  PedidoCreadoInterno,
  PedidoDetalle,
  ResultadoAceptarDiferencia,
  ResultadoAnularPedido,
  ResultadoVolverAReservar,
  ValidacionInterna,
} from "./tipos";

export { PEDIDOS_QUERY_KEY, PEDIDOS_RESUMEN_QUERY_KEY, PEDIDO_DETALLE_QUERY_KEY };

const URL_PEDIDOS = "/api/portal-proveedor/pedidos";

/** Arma el error con el mensaje de la API; en un 400 de Zod, el de la primera validación. */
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

/**
 * Qué puede hacer el usuario con los pedidos: `puedeEscribir` si es administrador o tiene
 * `pedidos_b2b:set`; `puedeAnular` además pide `ventas:set` (la anulación emite la NC, D7).
 */
export function usePermisoPedidos() {
  const esProveedor = useUserStore((s) => tipoComercioDe(s.tenant?.Tipo) === "PROVEEDOR");
  const esAdmin = useUserStore((s) =>
    s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN"),
  );
  const puedeEscribir = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("pedidos_b2b:set"),
  );
  const puedeVender = useUserStore((s) => s.permissions.includes("ventas:set"));
  return {
    esProveedor,
    puedeEscribir,
    puedeAnular: puedeEscribir && (esAdmin || puedeVender),
    // SPEC-PROV-009, D11: "Aceptar con NC" emite la NC (pide también `ventas:set`); "Rechazar" no emite nada
    puedeAceptarDiferencia: puedeEscribir && (esAdmin || puedeVender),
    puedeRechazarDiferencia: puedeEscribir,
  };
}

/** Cuántos pedidos esperan revisión (`GET .../pedidos/resumen`). */
export function useResumenPedidos() {
  return useQuery<{ enRevision: number }>({
    queryKey: PEDIDOS_RESUMEN_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(`${URL_PEDIDOS}/resumen`, { credentials: "include" });
      if (!res.ok) return { enRevision: 0 };
      return res.json();
    },
    staleTime: 10_000,
  });
}

/** Detalle de un pedido con su línea de tiempo (`GET ?Id=`). */
export function usePedidoDetalle(id: number | null) {
  return useQuery<PedidoDetalle>({
    queryKey: [PEDIDO_DETALLE_QUERY_KEY, id],
    queryFn: async () => {
      const res = await fetch(`${URL_PEDIDOS}?Id=${id}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cargar el pedido");
      return res.json();
    },
    enabled: id !== null,
    // Al volver del POS (que invalida este detalle) tiene que mostrar el pedido facturado:
    // el default global no refresca al montar (PROV-006 T11)
    refetchOnMount: true,
  });
}

/** Refresca la bandeja, el detalle y el número del menú. */
function useRefrescar() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [PEDIDOS_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [PEDIDO_DETALLE_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: PEDIDOS_RESUMEN_QUERY_KEY }),
    ]);
}

async function patch<T>(cuerpo: unknown, mensajeError: string): Promise<T> {
  const res = await fetch(URL_PEDIDOS, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  if (!res.ok) throw await errorDeRespuesta(res, mensajeError);
  return res.json();
}

/** Respuesta de aceptar: lo que quedó reservado y si algo está "a reponer". */
export interface ResultadoAceptarPedido {
  id: number;
  numeroTexto: string;
  estado: string;
  hayAReponer: boolean;
}

/** PATCH `{ id, accion: "ACEPTAR" }`. */
export function useAceptarPedido() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (id: number) =>
      patch<ResultadoAceptarPedido>({ id, accion: "ACEPTAR" }, "No se pudo aceptar el pedido"),
    onSuccess: refrescar,
  });
}

/** PATCH `{ id, accion: "VOLVER_A_RESERVAR" }`: reserva lo que alcance con un vencimiento nuevo (PROV-006, D13). */
export function useVolverAReservar() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (id: number) =>
      patch<ResultadoVolverAReservar>({ id, accion: "VOLVER_A_RESERVAR" }, "No se pudo volver a reservar"),
    onSuccess: refrescar,
  });
}

/** PATCH `{ id, accion: "RECHAZAR", motivo }`. */
export function useRechazarPedido() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: { id: number; motivo: string }) =>
      patch<{ id: number; numeroTexto: string }>(
        { id: datos.id, accion: "RECHAZAR", motivo: datos.motivo },
        "No se pudo rechazar el pedido",
      ),
    onSuccess: refrescar,
  });
}

/** Claves de la pestaña "Pendientes de entregas" de la caja (las mutaciones de acá la refrescan). */
export const PENDIENTES_ENTREGAS_QUERY_KEY = "caja-pendientes-entregas";

/**
 * PATCH `{ id, accion: "ANULAR", motivo? }` (SPEC-PROV-008, D7): acredita el total con una NC (o una
 * devolución) y deja el pedido `ANULADO`. Si no hay caja del depósito o la factura no tiene CAE, la
 * NC queda como pendiente para la caja.
 */
export function useAnularPedido() {
  const refrescar = useRefrescar();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (datos: { id: number; motivo?: string }) =>
      patch<ResultadoAnularPedido>(
        { id: datos.id, accion: "ANULAR", ...(datos.motivo ? { motivo: datos.motivo } : {}) },
        "No se pudo anular el pedido",
      ),
    onSuccess: async () => {
      await refrescar();
      await queryClient.invalidateQueries({ queryKey: [PENDIENTES_ENTREGAS_QUERY_KEY] });
    },
  });
}

/**
 * PATCH `{ id, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito }` (SPEC-PROV-009, D11): emite la NC o la
 * devolución por lo que la tienda contó de menos; sin caja o sin CAE queda por emitir. Se refresca
 * también al fallar: un 409 casi siempre es que la diferencia ya estaba resuelta.
 */
export function useAceptarDiferencia() {
  const refrescar = useRefrescar();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (datos: { id: number; volvioAlDeposito: boolean }) =>
      patch<ResultadoAceptarDiferencia>(
        { id: datos.id, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: datos.volvioAlDeposito },
        "No se pudo aceptar la diferencia",
      ),
    onSettled: async () => {
      await refrescar();
      await queryClient.invalidateQueries({ queryKey: [PENDIENTES_ENTREGAS_QUERY_KEY] });
    },
  });
}

/** PATCH `{ id, accion: "RECHAZAR_DIFERENCIA", comentario }` (SPEC-PROV-009, D11): la tienda ve el comentario. */
export function useRechazarDiferencia() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: { id: number; comentario: string }) =>
      patch<{ pedidoId: number; estadoDiferencia: "RECHAZADA" }>(
        { id: datos.id, accion: "RECHAZAR_DIFERENCIA", comentario: datos.comentario },
        "No se pudo rechazar la diferencia",
      ),
    onSettled: refrescar,
  });
}

/**
 * Pendientes para la caja de un pedido (D15): los de la sucursal activa que esperan. Si el usuario
 * no puede ver la caja o no hay sucursal activa, la API responde error y no se muestra nada.
 */
export function usePendientesDelPedido(pedidoId: number | null, habilitado: boolean) {
  return useQuery<PendienteCajaDto[]>({
    queryKey: [PENDIENTES_ENTREGAS_QUERY_KEY, "pedido", pedidoId],
    enabled: habilitado && pedidoId !== null,
    retry: false,
    queryFn: async () => {
      const res = await fetch("/api/caja/pendientes-entregas?estado=PENDIENTE&limit=100", {
        credentials: "include",
      });
      if (!res.ok) return [];
      const cuerpo = (await res.json()) as RespuestaPendientes;
      return (cuerpo.data ?? []).filter((p) => p.pedidoId === pedidoId);
    },
  });
}

/** PATCH `{ id, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega }`. */
export function useCambiarFormaEntrega() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: (datos: { id: number; formaEntrega: FormaEntrega }) =>
      patch<{ id: number; formaEntrega: FormaEntrega }>(
        { id: datos.id, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: datos.formaEntrega },
        "No se pudo cambiar la forma de entrega",
      ),
    onSuccess: refrescar,
  });
}

/** POST `?validar=true`: errores y avisos del pedido interno, sin guardar nada. */
export function useValidarPedidoInterno() {
  return useMutation({
    mutationFn: async (cuerpo: CuerpoPedidoInterno): Promise<ValidacionInterna> => {
      const res = await fetch(`${URL_PEDIDOS}?validar=true`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo revisar el pedido");
      const body = (await res.json()) as { validacion: ValidacionInterna };
      return body.validacion;
    },
  });
}

/** POST: guarda el pedido interno (queda `PENDIENTE` y reserva). */
export function useCrearPedidoInterno() {
  const refrescar = useRefrescar();
  return useMutation({
    mutationFn: async (cuerpo: CuerpoPedidoInterno) => {
      const res = await fetch(URL_PEDIDOS, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo guardar el pedido");
      return (await res.json()) as { guardado: true; pedido: PedidoCreadoInterno };
    },
    onSuccess: refrescar,
  });
}
