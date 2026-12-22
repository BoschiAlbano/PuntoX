"use client";

/**
 * Hooks de la tienda para lo que pasa después de recibir un pedido y para los artículos asociados
 * (SPEC-PROV-009, D13, D16): la recepción del pedido con lo que el proveedor registró y la tienda
 * todavía no (pago y notas de crédito), "Registrar pago", "Registrar nota de crédito" y la lista de
 * asociaciones. El comercio sale siempre de la sesión.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  enviar,
  ErrorApi,
  leer,
  PEDIDOS_TIENDA_QUERY_KEY,
  type EstadoDiferenciaDto,
} from "@/hooks/useMarketplace";

// ---------------------------------------------------------------------------
// Recepción del pedido (`GET /api/marketplace/pedidos/[id]/recepcion`)
// ---------------------------------------------------------------------------

/** Un cobro o pago por registrar (D16, D21). */
export interface PagoPendienteDto {
  monto: number;
  tipoPago: number;
  medio: string;
  cobroProveedorId: number | null;
  fechaCobro: string;
}

/** Una NC o devolución del proveedor que la tienda todavía no registró (D16, R11). */
export interface NcPendienteDto {
  id: number;
  origen: "PARADA" | "ANULACION" | "DIFERENCIA";
  esDevolucion: boolean;
  tipoTexto: string;
  numeroTexto: string;
  fecha: string;
  total: number;
}

/** Lo que el proveedor registró y la tienda no (`pendientes` de la respuesta). */
export interface PendientesRecepcionDto {
  recepcionConfirmada: boolean;
  proveedor: string | null;
  pago: PagoPendienteDto | null;
  notasCredito: NcPendienteDto[];
  /** `TIENDA-6`: "Según Distribuidora Norte". */
  saldoSegunProveedor: { proveedor: string | null; saldo: number };
}

/** Lo que usa el detalle del pedido de la pantalla de recepción (el resto lo usa la pantalla de la T11). */
export interface PantallaRecepcionResumenDto {
  pedido: {
    id: number;
    estado: string;
    enReparto: boolean;
    sucursalEntrega: { id: number; nombre: string } | null;
    recepcionConfirmada: boolean;
    fechaRecepcion: string | null;
    /** `null` con la recepción confirmada: se marcó "recibido" sin cargar la compra (D19). */
    comprobanteCompraId: number | null;
    estadoDiferencia: EstadoDiferenciaDto | null;
    comentarioRechazo: string | null;
  };
  proveedor: { tenantId: number; local: { id: number; razonSocial: string } | null };
  /** NC y devoluciones del proveedor sobre el pedido; la de la diferencia aceptada trae el número. */
  notasCredito: Array<{
    id: number;
    origen: "PARADA" | "ANULACION" | "DIFERENCIA";
    numeroTexto: string;
    tipoTexto: string;
  }>;
  conteo: { guardado: boolean; fecha: string | null };
}

export interface RecepcionDelPedidoDto {
  pantalla: PantallaRecepcionResumenDto;
  /** `null` mientras la recepción no se confirmó. */
  pendientes: PendientesRecepcionDto | null;
}

/** Clave de la recepción de un pedido: cuelga de los pedidos de la tienda, así se invalida junto con ellos. */
export const recepcionPedidoQueryKey = (id: number) =>
  [...PEDIDOS_TIENDA_QUERY_KEY, "recepcion", id] as const;

/**
 * La recepción de un pedido de la tienda (conteo, confirmación y lo que falta registrar). Solo
 * corre cuando `habilitado`: no tiene sentido pedirla antes de que el pedido salga en reparto.
 */
export function useRecepcionDelPedido(id: number, habilitado: boolean) {
  return useQuery<RecepcionDelPedidoDto, ErrorApi>({
    queryKey: recepcionPedidoQueryKey(id),
    enabled: habilitado && Number.isInteger(id) && id > 0,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/marketplace/pedidos/${id}/recepcion`, { credentials: "include" });
      return leer<RecepcionDelPedidoDto>(res, "No se pudo cargar la recepción del pedido");
    },
  });
}

/** Cuerpo de "Registrar pago": sin nada, paga todo lo pendiente con el medio sugerido. */
export interface RegistroPagoPedido {
  monto?: number;
  formasPago?: Array<{ tipoPago: number; monto: number }>;
}

/** Refresca el pedido, su recepción, "Mis pedidos" y el número del menú. */
function useRefrescarPedidos() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: PEDIDOS_TIENDA_QUERY_KEY });
    // La cuenta corriente del proveedor cambia con un pago o una nota de crédito
    void queryClient.invalidateQueries({ queryKey: ["ctacte-movimientos-proveedor"] });
    void queryClient.invalidateQueries({ queryKey: ["proveedores-ctacte-search"] });
  };
}

/** "Registrar pago" (D16): crea el pago al proveedor por lo que el proveedor cobró. 409 si ya está registrado. */
export function useRegistrarPagoPedido(pedidoId: number) {
  const refrescar = useRefrescarPedidos();
  return useMutation<unknown, ErrorApi, RegistroPagoPedido | undefined>({
    mutationFn: async (datos) => {
      const res = await enviar(`/api/marketplace/pedidos/${pedidoId}/pago`, "POST", datos ?? {});
      return leer(res, "No se pudo registrar el pago");
    },
    onSuccess: refrescar,
    // Un 409 ("ya está registrado") también cambia lo que hay que mostrar
    onError: (error) => {
      if (error.status === 409) refrescar();
    },
  });
}

/** "Registrar nota de crédito" (D16, D24): crea la NC de proveedor, sin caja. 409 si ya está registrada. */
export function useRegistrarNotaCreditoPedido(pedidoId: number) {
  const refrescar = useRefrescarPedidos();
  return useMutation<unknown, ErrorApi, number>({
    mutationFn: async (ncId) => {
      const res = await enviar(`/api/marketplace/pedidos/${pedidoId}/nota-credito`, "POST", { ncId });
      return leer(res, "No se pudo registrar la nota de crédito");
    },
    onSuccess: refrescar,
    onError: (error) => {
      if (error.status === 409) refrescar();
    },
  });
}

// ---------------------------------------------------------------------------
// Artículos asociados (`/api/marketplace/asociaciones`, D13)
// ---------------------------------------------------------------------------

/** Una fila de "Artículos asociados". */
export interface AsociacionDto {
  id: number;
  proveedorTenantId: number;
  /** Razón social del proveedor local de la tienda; `null` si no se encontró. */
  proveedor: string | null;
  articuloProveedorId: number;
  /** Foto del último renglón de pedido del artículo del proveedor. */
  codigoProveedor: number | null;
  descripcionProveedor: string | null;
  articulo: {
    id: number;
    codigo: number;
    descripcion: string;
    codigoBarra: string;
    estaEliminado: boolean;
  };
  factor: number;
  fechaActualizacion: string;
}

export interface ConsultaAsociaciones {
  q?: string;
  proveedorTenantId?: number;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface RespuestaAsociaciones {
  data: AsociacionDto[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

const ASOCIACIONES_QUERY_KEY = ["marketplace", "asociaciones"] as const;

/** Artículos asociados de la tienda, paginados en el servidor; mantiene la página anterior mientras carga. */
export function useAsociaciones(consulta: ConsultaAsociaciones) {
  return useQuery<RespuestaAsociaciones, ErrorApi>({
    queryKey: [...ASOCIACIONES_QUERY_KEY, consulta],
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => {
      const params = new URLSearchParams();
      const q = consulta.q?.trim();
      if (q) params.set("q", q);
      if (consulta.proveedorTenantId) params.set("proveedorTenantId", String(consulta.proveedorTenantId));
      if (consulta.sortBy) params.set("sortBy", consulta.sortBy);
      if (consulta.sortOrder) params.set("sortOrder", consulta.sortOrder);
      params.set("page", String(consulta.page ?? 1));
      params.set("limit", String(consulta.limit ?? 10));
      const res = await fetch(`/api/marketplace/asociaciones?${params.toString()}`, {
        credentials: "include",
      });
      return leer<RespuestaAsociaciones>(res, "No se pudieron cargar los artículos asociados");
    },
  });
}

/** Cambia el artículo de la tienda o el factor de una asociación (R5). */
export function useActualizarAsociacion() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ErrorApi, { Id: number; articuloId?: number; factor?: number }>({
    mutationFn: async (cambio) => {
      const res = await enviar("/api/marketplace/asociaciones", "PATCH", cambio);
      return leer(res, "No se pudo guardar la asociación");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ASOCIACIONES_QUERY_KEY });
    },
  });
}

/** Borra una asociación: las próximas recepciones vuelven a preguntar. */
export function useBorrarAsociacion() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ErrorApi, number>({
    mutationFn: async (id) => {
      const res = await fetch(`/api/marketplace/asociaciones?Id=${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      return leer(res, "No se pudo borrar la asociación");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ASOCIACIONES_QUERY_KEY });
    },
  });
}
