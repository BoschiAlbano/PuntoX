import { useQuery } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import { Caja, leerErrorCaja } from "./useCaja";
import { dynamicDataQueryOptions } from "@/lib/react-query/queryDefaults";

export type CajaModalidadFiltro = "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";
export type CajaTipoCierreFiltro = "ORDINARIO" | "EXCEPCIONAL";

export interface CajasFilters {
  q?: string;
  estado?: "todas" | "abierta" | "cerrada";
  /** Usuario que abrió la caja (titular). */
  responsableId?: number | string;
  modalidad?: CajaModalidadFiltro;
  tipoCierre?: CajaTipoCierreFiltro;
  /** Usuario que cerró la caja. */
  usuarioCierreId?: number | string;
  fechaDesde?: string;
  fechaHasta?: string;
  page?: number;
  limit?: number;
}

/** Paginación estándar de la API (`createPaginationResponse`). */
export interface CajasPagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage?: boolean;
  hasPreviousPage?: boolean;
}

export interface CajasResponse {
  data: Caja[];
  pagination: CajasPagination;
}

const fetchCajas = async (
  filters: CajasFilters,
  sucursalId: string | number,
): Promise<CajasResponse> => {
  const params = new URLSearchParams();
  params.set("sucursalId", String(sucursalId));

  if (filters.q) params.set("q", filters.q);
  if (filters.estado && filters.estado !== "todas")
    params.set("estado", filters.estado);
  if (filters.responsableId)
    params.set("responsableId", String(filters.responsableId));
  if (filters.modalidad) params.set("modalidad", filters.modalidad);
  if (filters.tipoCierre) params.set("tipoCierre", filters.tipoCierre);
  if (filters.usuarioCierreId)
    params.set("usuarioCierreId", String(filters.usuarioCierreId));
  if (filters.fechaDesde) params.set("fechaDesde", filters.fechaDesde);
  if (filters.fechaHasta) params.set("fechaHasta", filters.fechaHasta);
  params.set("page", String(filters.page || 1));
  params.set("limit", String(filters.limit || 10));

  const response = await fetch(`/api/cajas?${params.toString()}`);

  if (!response.ok) {
    throw await leerErrorCaja(response, "Error al obtener las cajas");
  }

  // La API responde `{ data, pagination }`.
  const json = await response.json();
  const pagination: CajasPagination = json.pagination ?? {
    total: 0,
    page: filters.page || 1,
    limit: filters.limit || 10,
    totalPages: 0,
  };
  return { ...json, pagination };
};

export function useCajasQuery(filters: CajasFilters) {
  const { currentBranch } = useUserStore();
  const sucursalId = currentBranch?.Id;

  return useQuery({
    queryKey: ["cajas", sucursalId, filters],
    queryFn: () => fetchCajas(filters, sucursalId!),
    enabled: !!sucursalId,
    ...dynamicDataQueryOptions,
  });
}
