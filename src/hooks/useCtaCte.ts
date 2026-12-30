import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { extractErrorMessage } from "@/lib/auth/errorHandler";
import type { LineaPago } from "@/lib/pagos/medios";

export interface ClienteCtaCte {
  Id: number;
  Nombre: string;
  Apellido: string;
  Dni: string;
  Mail: string;
  saldo?: number;
}

export type EstadoPagoCtaCte = "PAGADA" | "PARCIAL" | "PENDIENTE";

export interface MovimientoCtaCte {
  id: number;
  fecha: string;
  tipo: string;
  detalles: string;
  debe: number;
  haber: number;
  saldo: number;
  /** Vencimiento de la parte en cuenta corriente (AAAA-MM-DD); solo en el debe. */
  vencimiento?: string | null;
  /** Lo que falta cobrar de la factura; null en los cobros. */
  pendiente?: number | null;
  /** Estado de pago de la factura; null en los cobros. */
  estadoPago?: EstadoPagoCtaCte | null;
  /** Tiene algo pendiente con el vencimiento ya pasado. */
  vencida?: boolean;
  /** Cobro que espera la factura de un pedido (cuenta en el saldo, no se imputa). */
  esperaFactura?: boolean;
  /** Lo cobró un preventista o un repartidor (SPEC-CALLE-003 D3). */
  cobradoEnLaCalle?: { por: string; aRendir: boolean; pedido: string | null };
  facturaImputadaId?: number | null;
}

/** Totales de la cuenta corriente (SPEC-CTA-001, D3 y D4). */
export interface ResumenCtaCte {
  saldo: number;
  vencido: number;
  diasAtraso: number;
  /** Cobros que esperan su factura: ya están en el saldo. */
  enEspera: number;
}

/** Factura con algo pendiente: opción del selector "Aplicar a la factura". */
export interface FacturaPendienteCtaCte {
  id: number;
  tipo: string;
  numero: number | null;
  fecha: string | null;
  pendiente: number;
  vencimiento: string | null;
  vencida: boolean;
}

/** Respuesta de `GET /api/CtaCteCliente?clienteId=`. */
export interface CtaCteClienteRespuesta {
  items: MovimientoCtaCte[];
  saldoTotal?: number;
  resumen?: ResumenCtaCte;
  facturasPendientes?: FacturaPendienteCtaCte[];
}

/** Lo que muestran las tarjetas y el selector de cobro de la pantalla. */
export interface EstadoCtaCteCliente {
  resumen: ResumenCtaCte | null;
  facturasPendientes: FacturaPendienteCtaCte[];
}

export interface PagoCtaCteInput {
  clienteId: number;
  monto: number;
  formasPago: LineaPago[];
  /** Factura a la que se aplica el cobro; sin ella, a lo más viejo (D8). */
  facturaImputadaId?: number;
}

const claveMovimientos = (clienteId: number | undefined) =>
  ["ctacte-movimientos", clienteId] as const;

/** Trae la cuenta corriente completa de un cliente (una sola consulta para movimientos y resumen). */
async function fetchCtaCteCliente(
  clienteId: number | undefined,
): Promise<CtaCteClienteRespuesta> {
  if (!clienteId) return { items: [] };
  const res = await fetch(`/api/CtaCteCliente?clienteId=${clienteId}`);
  const data = await res.json();
  return { ...data, items: (data.items as MovimientoCtaCte[]) || [] };
}

export function useCtaCte() {
  const queryClient = useQueryClient();

  // Search Clients
  const useBuscarClientes = (query: string) => {
    return useQuery({
      queryKey: ["clientes-ctacte-search", query],
      queryFn: async () => {
        if (!query) return [];
        const res = await fetch(`/api/clientes?q=${query}`);
        const data = await res.json();
        return (data.data as ClienteCtaCte[]) || [];
      },
      enabled: false, // Manual trigger via refetch
    });
  };

  // Get Movements: solo los movimientos, como siempre
  const useMovimientosCliente = (clienteId: number | undefined) => {
    return useQuery({
      queryKey: claveMovimientos(clienteId),
      queryFn: () => fetchCtaCteCliente(clienteId),
      select: (data) => data.items,
      enabled: !!clienteId,
    });
  };

  // Resumen (saldo, vencido, días de atraso) y facturas pendientes: comparte la
  // consulta de los movimientos, no pega dos veces a la API
  const useEstadoCliente = (clienteId: number | undefined) => {
    return useQuery({
      queryKey: claveMovimientos(clienteId),
      queryFn: () => fetchCtaCteCliente(clienteId),
      select: (data): EstadoCtaCteCliente => ({
        resumen: data.resumen ?? null,
        facturasPendientes: data.facturasPendientes ?? [],
      }),
      enabled: !!clienteId,
    });
  };

  // Register Payment
  const registrarPagoMutation = useMutation({
    mutationFn: async (input: PagoCtaCteInput) => {
      const response = await fetch("/api/CtaCteCliente", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        // El error puede venir como texto o como { code, message }
        throw new Error(extractErrorMessage(body, "Error al registrar el pago"));
      }

      return response.json();
    },
    onSuccess: (_, variables) => {
      // Invalidate movements for the specific client
      queryClient.invalidateQueries({
        queryKey: claveMovimientos(variables.clienteId),
      });
      // Also potentially invalidate client search if it shows balances
      queryClient.invalidateQueries({
        queryKey: ["clientes-ctacte-search"],
      });
    },
  });

  return {
    useBuscarClientes,
    useMovimientosCliente,
    useEstadoCliente,
    registrarPago: registrarPagoMutation.mutateAsync,
    isRegistrandoPago: registrarPagoMutation.isPending,
  };
}
