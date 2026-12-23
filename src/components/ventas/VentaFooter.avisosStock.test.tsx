/**
 * Aviso de stock del POS (SPEC-PROV-005 D25): si /api/comprobantes responde
 * `avisosStock`, se muestra un toast de advertencia después de cobrar; sin
 * avisos no aparece ninguno (R9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const { imprimir } = vi.hoisted(() => ({ imprimir: vi.fn() }));

vi.mock("./TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock() {
    return null;
  }),
}));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("@/hooks/useCaja", () => ({ useCaja: vi.fn() }));
vi.mock("@/store/ventaStore", () => ({ useVentaStore: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => imprimir }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

import { addToast } from "@heroui/react";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";
import VentaFooter from "./VentaFooter";

const TIPO_FACTURA_B = 2;

const propsBase = {
  subtotal: 100,
  descuento: 0,
  setDescuento: vi.fn(),
  total: 100,
  items: [
    {
      ArticuloId: 1,
      Codigo: "A1",
      Descripcion: "Coca Cola",
      cantidad: 1,
      precio: 100,
      subtotal: 100,
    },
  ],
  cliente: null as any,
  tipoComprobante: TIPO_FACTURA_B,
  handleLimpiar: vi.fn(),
};

const comprobante = {
  id: 99,
  numero: 25,
  tipoComprobante: TIPO_FACTURA_B,
  fecha: "2026-12-01T12:00:00.000Z",
  esDiferido: false,
};

function simularApi(respuesta: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).startsWith("/api/comprobantes/enlace")) {
        return { ok: true, json: async () => ({ enlace: null }) };
      }
      return { ok: true, json: async () => respuesta };
    }),
  );
}

async function cobrar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <VentaFooter {...propsBase} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));
  await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1));
}

describe("VentaFooter: avisosStock después de cobrar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { tipoFormaPagoPorDefectoVenta: 1 },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
    vi.mocked(useCaja).mockReturnValue({
      cajaActual: { Id: 1 },
      abrirCaja: vi.fn(),
      isLoading: false,
    } as any);
    vi.mocked(useVentaStore).mockReturnValue({
      pagos: [{ tipoPago: 1, monto: 100 }],
      addPago: vi.fn(),
      removePago: vi.fn(),
      setPagos: vi.fn(),
    } as any);
    useUserStore.setState({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:set"],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("con avisosStock muestra un toast de advertencia con el texto del servidor", async () => {
    simularApi({
      comprobante,
      avisosStock: ["Hay 3 reservadas para pedidos de Coca Cola"],
    });

    await cobrar();

    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Stock comprometido",
        description: "Hay 3 reservadas para pedidos de Coca Cola",
        color: "warning",
      }),
    );
    // La venta igual se registra y se imprime
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "✅ Venta registrada" }),
    );
  });

  it("junta varios avisos en un solo toast", async () => {
    simularApi({
      comprobante,
      avisosStock: ["Hay 3 reservadas para pedidos de A", "Hay 1 reservadas para pedidos de B"],
    });

    await cobrar();

    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Stock comprometido",
        description:
          "Hay 3 reservadas para pedidos de A. Hay 1 reservadas para pedidos de B",
      }),
    );
  });

  it("sin avisosStock no hay toast de stock (R9)", async () => {
    simularApi({ comprobante });

    await cobrar();

    const titulos = vi.mocked(addToast).mock.calls.map((c) => (c[0] as any).title);
    expect(titulos).not.toContain("Stock comprometido");
  });
});
