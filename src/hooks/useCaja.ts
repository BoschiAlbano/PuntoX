import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useUserStore } from "@/store/useUserStore";
import {
  dynamicDataQueryOptions,
  staticDataQueryOptions,
} from "@/lib/react-query/queryDefaults";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import type { EntradaResumenCierre } from "@/lib/caja/presentacionCierre";

// Tipos
export type UsuarioCaja = {
  Id: number;
  Nombre: string;
  NombreCompleto: string | null;
};

export type DetalleCaja = {
  Id: number;
  CajaId: number;
  TipoPago: number;
  Monto: number;
  EstaEliminado: boolean;
  TenantId: number;
};

export type Caja = {
  Id: number;
  UsuarioAperturaId: number;
  MontoInicial: number;
  FechaApertura: string;
  UsuarioCierreId: number | null;
  FechaCierre: string | null;
  MontoCierre: number | null;
  TotalEntradaEfectivo: number;
  TotalSalidaEfectivo: number;
  TotalEntradaTarjeta: number;
  TotalSalidaTarjeta: number;
  TotalEntradaCheque: number;
  TotalSalidaCheque: number;
  TotalEntradaCtaCte: number;
  TotalSalidaCtaCte: number;
  TotalEntradaTransf: number;
  TotalSalidaTransf: number;
  Ganancia: number;
  GananciaVentas?: number;
  EstaEliminado: boolean;
  SucursalId?: number | string | null;
  /** Modalidad con la que se abrió la sesión (copia efectiva al abrir). */
  ModalidadCaja?: ModalidadCaja | null;
  // Arqueo del cierre (T12): Decimal como texto; vacíos en cajas anteriores (legacy).
  EfectivoEsperadoCierre?: string | number | null;
  DiferenciaCierre?: string | number | null;
  MotivoDiferencia?: string | null;
  TipoCierre?: "ORDINARIO" | "EXCEPCIONAL" | null;
  MotivoCierreExcepcional?: string | null;
  ResumenFinancieroCierre?: unknown;
  VersionResumenCierre?: number | null;
  UsuarioApertura?: UsuarioCaja | null;
  UsuarioCierre?: UsuarioCaja | null;
  DetalleCaja?: DetalleCaja[];
  Movimiento?: Movimiento[];
  Gasto?: Gasto[];
};

export type Movimiento = {
  Id: number;
  CajaId: number;
  ComprobanteId: number;
  UsuarioId: number;
  Monto: number;
  Fecha: string;
  Descripcion: string;
  TipoMovimiento: number;
  EstaEliminado: boolean;
  Comprobante?: {
    Id: number;
    Numero: number;
    TipoComprobante: number;
    Total: number;
    Fecha: string;
    FacturaElectronica?: {
      Estado: string;
      CAE: string | null;
      Observaciones: string | null;
      /** Subestado técnico (SPEC-FISC-003): con él se calcula el estado visible. */
      EstadoTecnico?: string | null;
      CbteNumero?: number | null;
      /** Si el servidor ya calculó el estado visible, manda sobre el cálculo local. */
      estadoVisible?: string | null;
    } | null;
  };
  Usuario?: {
    Id: number;
    Nombre: string;
  };
};

export type Gasto = {
  Id: number;
  CajaId: number;
  /** Quién registró el gasto; vacío en los anteriores a la autoría (SPEC-CAJA-001 D4). */
  UsuarioId?: number | string | null;
  ConceptoGastoId: number;
  Fecha: string;
  Descripcion: string;
  Monto: number;
  EstaEliminado: boolean;
  ConceptoGastos?: {
    Id: number;
    Descripcion: string;
  };
  FormaPago?: {
    Id: number;
    Monto: number;
    TipoPago: number;
    /** Detalle del pago (SPEC-PAGO-001): se lee con `lineaDeFormaPago`. */
    TipoTarjeta?: string | null;
    PlataformaPagoId?: number | null;
    PlataformaNombre?: string | null;
    FormaPago_Tarjeta?: {
      TarjetaId: number | null;
      CuponPago: string | null;
      CantidadCuotas: number | null;
      Tarjeta: { Descripcion: string } | null;
    } | null;
  }[];
};

export type ConceptoGasto = {
  Id: number;
  Descripcion: string;
};


// ---------------------------------------------------------------------------
// Sesión de caja y respuestas del backend (SPEC-CAJA-001 T12–T14)
// ---------------------------------------------------------------------------

export type ModalidadCaja = "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";

/**
 * Lo que puede hacer el usuario en la sesión, calculado por el backend. La UI
 * sólo lo lee: nunca deduce permisos por su cuenta.
 */
export type CapacidadesSesionCaja = {
  consultar: boolean;
  operar: boolean;
  cerrarOrdinariamente: boolean;
  cerrarExcepcionalmente: boolean;
};

export type SesionCajaDto = {
  modalidad: ModalidadCaja | null;
  /**
   * Modalidad de las cajas abiertas de la sucursal aunque ninguna sea la del usuario
   * (null si no hay ninguna abierta). En POR_USUARIO sin caja propia sirve para
   * decir "Abrí tu caja" en vez de "La caja está cerrada".
   */
  modalidadCajasAbiertas?: ModalidadCaja | null;
  responsable: { id: number; nombre: string | null } | null;
  esResponsable: boolean;
  /** COMPARTIDA con el responsable sin autorización: nadie opera ni cierra de forma ordinaria. */
  suspendida: boolean;
  capacidades: CapacidadesSesionCaja;
};

/** Resumen financiero del GET /api/caja (ledger vigente, snapshot v1 o legacy). */
export type ResumenFinancieroCaja = EntradaResumenCierre & {
  legacy?: boolean;
  integro?: boolean;
};

/** La lista de movimientos que trae la API está acotada; los importes no. */
export type ListaMovimientosInfo = {
  total: number;
  mostrados: number;
  truncada: boolean;
};

export type EstadoCajaActual = {
  caja: Caja | null;
  sesion: SesionCajaDto | null;
  resumenFinanciero: ResumenFinancieroCaja | null;
  listaMovimientos: ListaMovimientosInfo | null;
  desfases: unknown[];
  inconsistencias: unknown[];
};

export type DetalleCajaHistorial = Omit<EstadoCajaActual, "sesion" | "caja"> & {
  caja: Caja;
};

/** Arqueo que devuelve el cierre (importes como texto con 2 decimales). */
export type ArqueoCierre = {
  efectivoEsperado: string;
  montoContado: string;
  diferencia: string;
  motivoDiferencia: string | null;
  tipoCierre: "ORDINARIO" | "EXCEPCIONAL" | null;
  motivoCierreExcepcional: string | null;
};

export type RespuestaCierreCaja = {
  caja: Caja;
  arqueo: ArqueoCierre;
  resumenFinanciero: ResumenFinancieroCaja;
  desfases: unknown[];
  /** Cobros pendientes históricos sin sucursal: informativos, no bloquearon el cierre. */
  pendientesNoAsignados: number;
  /** Pendientes de la sucursal que un cierre excepcional dejó sin cobrar (V11). */
  pendientesExceptuados?: number;
  /**
   * Pendientes de la sucursal que un cierre ordinario dejó sin tocar porque quedan
   * otras cajas operativas (POR_USUARIO, CAJA2-RN-07).
   */
  pendientesInformados?: number;
};

/** Datos del cierre: ordinario, o excepcional si viene `cajaId` + `motivoCierreExcepcional`. */
export type CierreCajaParams = {
  montoCierre: number;
  motivoDiferencia?: string;
  cajaId?: number;
  motivoCierreExcepcional?: string;
};

// ---------------------------------------------------------------------------
// Errores de la API: `{ error: { code, message, details } }` (o texto, en algunas rutas)
// ---------------------------------------------------------------------------

export class CajaApiError extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CajaApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Arma el error de una respuesta no exitosa, sin mostrar nunca "[object Object]". */
export async function leerErrorCaja(
  response: Pick<Response, "json" | "status">,
  mensajePorDefecto: string,
): Promise<CajaApiError> {
  let cuerpo: unknown = null;
  try {
    cuerpo = await response.json();
  } catch {
    cuerpo = null;
  }
  const error = (cuerpo as { error?: unknown } | null)?.error;
  const detalle =
    error && typeof error === "object"
      ? (error as { code?: unknown; details?: unknown })
      : null;
  return new CajaApiError(
    extractErrorMessage(cuerpo, mensajePorDefecto),
    response.status,
    typeof detalle?.code === "string" ? detalle.code : undefined,
    detalle?.details && typeof detalle.details === "object"
      ? (detalle.details as Record<string, unknown>)
      : undefined,
  );
}

/** Cantidad de cobros pendientes si el error es el 409 `COBROS_PENDIENTES`; si no, null. */
export function pendientesDeError(error: unknown): number | null {
  if (!(error instanceof CajaApiError)) return null;
  if (error.details?.codigo !== "COBROS_PENDIENTES") return null;
  const cantidad = Number(error.details.pendientesCount);
  return Number.isFinite(cantidad) ? cantidad : 0;
}

/**
 * El 409 `COBROS_PENDIENTES` que bloqueó el cierre porque es la última caja
 * operativa de la sucursal (POR_USUARIO): sólo supervisión puede cerrarla.
 */
export function esUltimaCajaOperativaError(error: unknown): boolean {
  return (
    pendientesDeError(error) !== null &&
    (error as CajaApiError).details?.ultimaCajaOperativa === true
  );
}

// ---------------------------------------------------------------------------
// Fetchers
// ---------------------------------------------------------------------------

const fetchCajaActual = async (
  sucursalId: number | undefined,
): Promise<EstadoCajaActual | null> => {
  if (!sucursalId) return null;
  const response = await fetch(
    `/api/caja?soloAbierta=true&sucursalId=${sucursalId}`,
  );
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) return null;
    throw await leerErrorCaja(response, "Error al obtener caja actual");
  }
  const data = await response.json();
  return {
    caja: data.caja ?? null,
    sesion: data.sesion ?? null,
    resumenFinanciero: data.resumenFinanciero ?? null,
    listaMovimientos: data.listaMovimientos ?? null,
    desfases: data.desfases ?? [],
    inconsistencias: data.inconsistencias ?? [],
  };
};

export const fetchCajaById = async (
  id: number | string,
  sucursalId: number | undefined,
): Promise<DetalleCajaHistorial | null> => {
  if (!id || !sucursalId) return null;
  const response = await fetch(
    `/api/caja?id=${id}&historial=true&sucursalId=${sucursalId}`,
  );
  if (!response.ok) {
    if (response.status === 401) return null;
    throw await leerErrorCaja(response, "Error al obtener caja histórica");
  }
  const data = await response.json();
  if (!data.caja) return null;
  return {
    caja: data.caja,
    resumenFinanciero: data.resumenFinanciero ?? null,
    listaMovimientos: data.listaMovimientos ?? null,
    desfases: data.desfases ?? [],
    inconsistencias: data.inconsistencias ?? [],
  };
};

export function useCajaByIdQuery(id: number | string | undefined) {
  const { currentBranch } = useUserStore();
  const sucursalId = currentBranch?.Id ? Number(currentBranch.Id) : undefined;

  return useQuery({
    queryKey: ["caja", "historial", id, sucursalId],
    queryFn: () => fetchCajaById(id!, sucursalId),
    enabled: !!id && !!sucursalId,
    ...dynamicDataQueryOptions,
  });
}

export function useCaja(options?: { enableCaja?: boolean }) {
  const { enableCaja = false } = options || {};

  const { currentBranch } = useUserStore();
  const queryClient = useQueryClient();
  const sucursalId = currentBranch?.Id ? Number(currentBranch.Id) : undefined;

  // Query Caja Actual: la caja abierta de la sucursal (cualquier turno) con la
  // sesión (responsable, modalidad, capacidades) y el resumen financiero completo.
  const cajaQuery = useQuery({
    queryKey: ["caja", "actual", sucursalId],
    queryFn: () => fetchCajaActual(sucursalId),
    enabled: !!sucursalId && enableCaja,
    ...dynamicDataQueryOptions,
  });

  // Mutations
  const abrirCajaMutation = useMutation({
    mutationFn: async (montoInicial: number) => {
      if (!sucursalId) throw new Error("No hay sucursal seleccionada");
      const response = await fetch(`/api/caja?sucursalId=${sucursalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ montoInicial }),
      });
      if (!response.ok) {
        throw await leerErrorCaja(response, "Error al abrir la caja");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["caja"] });
    },
  });

  const cerrarCajaMutation = useMutation({
    mutationFn: async (
      params: CierreCajaParams,
    ): Promise<RespuestaCierreCaja> => {
      if (!sucursalId) throw new Error("No hay sucursal seleccionada");
      const body: Record<string, unknown> = { montoCierre: params.montoCierre };
      if (params.motivoDiferencia?.trim()) {
        body.motivoDiferencia = params.motivoDiferencia.trim();
      }
      if (params.cajaId !== undefined) {
        body.cajaId = params.cajaId;
        body.motivoCierreExcepcional = (params.motivoCierreExcepcional ?? "").trim();
      }
      const response = await fetch(
        `/api/caja?accion=cerrar&sucursalId=${sucursalId}`,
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

  const estado = cajaQuery.data;

  return {
    // Data
    cajaActual: estado?.caja,
    sesion: estado?.sesion ?? null,
    resumenFinanciero: estado?.resumenFinanciero ?? null,
    listaMovimientos: estado?.listaMovimientos ?? null,
    inconsistencias: estado?.inconsistencias ?? [],

    // Status
    isLoading: cajaQuery.isLoading,
    isError: cajaQuery.isError,
    error: cajaQuery.error,
    isFetching: cajaQuery.isFetching,

    // Helper para verificar estado
    isCajaAbierta: !!estado?.caja && !estado.caja.FechaCierre,

    // Mutations
    abrirCaja: abrirCajaMutation.mutateAsync,
    cerrarCaja: cerrarCajaMutation.mutateAsync,

    // Loading states for actions
    isOpening: abrirCajaMutation.isPending,
    isClosing: cerrarCajaMutation.isPending,

    // Refetch
    refetch: async () => {
      if (enableCaja) await cajaQuery.refetch();
    },

    // Helper fetcher
    fetchDetalleComprobante: async (id: number) => {
      if (!sucursalId) return null;
      return queryClient.fetchQuery({
        queryKey: ["comprobante", id, { detalle: true }],
        queryFn: async () => {
          const response = await fetch(
            `/api/comprobantes?id=${id}&detalle=true`,
          );
          if (!response.ok) throw new Error("Error fetching comprobante");
          return response.json();
        },
      });
    },
  };
}
