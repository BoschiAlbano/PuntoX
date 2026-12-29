"use client";

/**
 * Hooks de las pantallas de entregas del proveedor (SPEC-PROV-008, T11, §5.2).
 * El comercio sale de la sesión en el servidor: acá nunca se manda.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { PEDIDOS_QUERY_KEY, PEDIDO_DETALLE_QUERY_KEY } from "@/components/portal-proveedor/pedidos/claves";
import type {
  CuerpoArmarCarga,
  CuerpoEntregaLocal,
  CuerpoMarcarParada,
  CuerpoModificarCarga,
  DatosHoja,
  FilaParaEntregar,
  OrdenHoja,
  ResultadoArmarCarga,
  ResultadoEntrega,
} from "./tipos";

/** Tabla "Para entregar" y "Para retirar" (`GenericCrud`): `[clave, formaEntrega]` en los filtros. */
export const PARA_ENTREGAR_QUERY_KEY = "entregas-para-entregar";
export const PARA_RETIRAR_QUERY_KEY = "entregas-para-retirar";
/** Tabla de cargas. */
export const CARGAS_QUERY_KEY = "entregas-cargas";
/** Detalle de una carga: `[clave, id, orden]`. */
export const CARGA_DETALLE_QUERY_KEY = "entregas-carga-detalle";

export const URL_ENTREGAS = "/api/portal-proveedor/entregas";
export const URL_CARGAS = `${URL_ENTREGAS}/cargas`;
const URL_PARADAS = `${URL_ENTREGAS}/paradas`;
const URL_LOCAL = `${URL_ENTREGAS}/local`;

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

/** Qué puede hacer el usuario: `puedeEscribir` si es administrador o tiene `entregas:set`. */
export function usePermisoEntregas() {
  const puedeEscribir = useUserStore(
    (s) =>
      s.roles.some((r) => r.Tipo === "ADMINISTRADOR" || r.Tipo === "SUPERADMIN") ||
      s.permissions.includes("entregas:set"),
  );
  return { puedeEscribir };
}

/** URL de la hoja impresa (A4 devuelve el PDF; el ticket, un HTML que llama a `window.print`). */
export function urlImprimirHoja(cargaId: number, formato: "a4" | "ticket", orden: OrdenHoja): string {
  return `${URL_CARGAS}/${cargaId}/imprimir?formato=${formato}&orden=${orden}`;
}

/** Detalle de una carga: total por artículo y paradas (`GET cargas?Id=`). */
export function useCargaDetalle(id: number | null, orden: OrdenHoja) {
  return useQuery<DatosHoja>({
    queryKey: [CARGA_DETALLE_QUERY_KEY, id, orden],
    queryFn: async () => {
      const res = await fetch(`${URL_CARGAS}?Id=${id}&orden=${orden}`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudo cargar la carga");
      return res.json();
    },
    enabled: id !== null,
    refetchOnMount: true,
  });
}

/** Pedidos para entregar de un reparto, para sumar a una carga ya armada (hasta 100). */
export function usePedidosParaAgregar(habilitado: boolean) {
  return useQuery<FilaParaEntregar[]>({
    queryKey: ["entregas-para-agregar"],
    enabled: habilitado,
    staleTime: 0,
    queryFn: async () => {
      const res = await fetch(`${URL_ENTREGAS}?limit=100`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudieron cargar los pedidos");
      const json = await res.json();
      return Array.isArray(json.data) ? json.data : [];
    },
  });
}

/** Repartidores para elegir el chofer (SPEC-CALLE-003 PQ6); sin ninguno, se escribe el nombre. */
export function useRepartidores() {
  return useQuery<{ empleadoId: number; nombre: string; tieneAccesoDeposito: boolean }[]>({
    queryKey: ["entregas-repartidores"],
    queryFn: async () => {
      const res = await fetch(`${URL_ENTREGAS}/repartidores`, { credentials: "include" });
      if (!res.ok) throw await errorDeRespuesta(res, "No se pudieron cargar los repartidores");
      return (await res.json()).data ?? [];
    },
  });
}

/** Refresca las listas, la carga y lo que muestran los pedidos y la caja después de un cambio. */
export function useRefrescarEntregas() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [PARA_ENTREGAR_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [PARA_RETIRAR_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [CARGAS_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [CARGA_DETALLE_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: ["entregas-para-agregar"] }),
      queryClient.invalidateQueries({ queryKey: [PEDIDOS_QUERY_KEY] }),
      queryClient.invalidateQueries({ queryKey: [PEDIDO_DETALLE_QUERY_KEY] }),
    ]);
}

async function enviar<T>(
  url: string,
  metodo: "POST" | "PATCH",
  cuerpo: unknown,
  mensajeError: string,
): Promise<T> {
  const res = await fetch(url, {
    method: metodo,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  if (!res.ok) throw await errorDeRespuesta(res, mensajeError);
  return res.json();
}

/** POST `cargas`: arma la carga con los pedidos elegidos. */
export function useArmarCarga() {
  const refrescar = useRefrescarEntregas();
  return useMutation({
    mutationFn: (cuerpo: CuerpoArmarCarga) =>
      enviar<ResultadoArmarCarga>(URL_CARGAS, "POST", cuerpo, "No se pudo armar la carga"),
    onSuccess: refrescar,
  });
}

/** PATCH `cargas`: agregar, quitar, ordenar, "Salió" o cambiar el chofer. */
export function useModificarCarga() {
  const refrescar = useRefrescarEntregas();
  return useMutation({
    mutationFn: (cuerpo: CuerpoModificarCarga) =>
      enviar<Record<string, unknown>>(URL_CARGAS, "PATCH", cuerpo, "No se pudo modificar la carga"),
    onSuccess: refrescar,
  });
}

/** PATCH `paradas`: marca una parada (entregado, parcial o no entregado). */
export function useMarcarParada() {
  const refrescar = useRefrescarEntregas();
  return useMutation({
    mutationFn: (cuerpo: CuerpoMarcarParada) =>
      enviar<ResultadoEntrega>(URL_PARADAS, "PATCH", { accion: "MARCAR", ...cuerpo }, "No se pudo marcar la parada"),
    onSuccess: refrescar,
  });
}

/** PATCH `paradas` con `CORREGIR`: deshace el resultado de una parada. */
export function useCorregirParada() {
  const refrescar = useRefrescarEntregas();
  return useMutation({
    mutationFn: (paradaId: number) =>
      enviar<{ paradaId: number; pedidoId: number; estadoPedido: string }>(
        URL_PARADAS,
        "PATCH",
        { accion: "CORREGIR", paradaId },
        "No se pudo corregir la parada",
      ),
    onSuccess: refrescar,
  });
}

/** POST `local`: entrega en el local un pedido para retirar. */
export function useEntregarEnLocal() {
  const refrescar = useRefrescarEntregas();
  return useMutation({
    mutationFn: (cuerpo: CuerpoEntregaLocal) =>
      enviar<ResultadoEntrega>(URL_LOCAL, "POST", cuerpo, "No se pudo entregar en el local"),
    onSuccess: refrescar,
  });
}
