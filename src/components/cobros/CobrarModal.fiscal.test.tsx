/**
 * CobrarModal: el aviso del cobro sale del estado fiscal REAL (`fiscal.estadoVisible` y
 * `fiscal.mensaje`, SPEC-FISC-003 T12). Éxito solo en `Sí` y `No aplica`.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@/components/ventas/TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock() {
    return null;
  }),
}));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

import { useConfiguracion } from "@/hooks/useConfiguracion";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import { CobrarModal } from "./CobrarModal";

const comprobante = {
  id: 10,
  numero: 25,
  tipoComprobante: 2,
  fecha: "2026-12-01T12:00:00.000Z",
  total: 100,
  subtotal: 100,
  descuento: 0,
  cliente: { id: 3, nombre: "Kiosco", apellido: "Monotributista", dni: "20123456786" },
  activarCtaCte: false,
  detalles: [],
};

async function cobrarCon(extra: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        cobro: {
          numero: 25,
          tipoComprobante: 2,
          fecha: "2026-12-01T12:00:00.000Z",
          subtotal: 100,
          descuento: 0,
          total: 100,
          detalles: [],
          formasPago: [{ tipoPago: 1, monto: 100 }],
          ...extra,
        },
      }),
    }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CobrarModal isOpen onClose={vi.fn()} comprobante={comprobante} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByLabelText("Agregar pago"));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar cobro/i }));
  await waitFor(() => expect(addToast).toHaveBeenCalled());
}

const ultimoToast = () => addToast.mock.calls.at(-1)?.[0];

describe("CobrarModal: aviso según el estado fiscal real", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { observacionPieFactura: "" },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Sí: toast de éxito con el CAE", async () => {
    await cobrarCon({
      arcaStatus: "AUTORIZADO",
      cae: "7777",
      cbteNumero: 5,
      fiscal: { estadoVisible: "Sí", mensaje: "El cobro quedó registrado y la factura fue autorizada por ARCA." },
    });
    expect(ultimoToast().title).toBe("Cobro registrado");
    expect(ultimoToast().description).toContain("CAE: 7777");
    expect(ultimoToast().color).toBeUndefined();
  });

  it("No aplica: toast de éxito", async () => {
    await cobrarCon({
      arcaStatus: null,
      fiscal: { estadoVisible: "No aplica", mensaje: "El cobro quedó registrado. Este comprobante no requiere autorización de ARCA." },
    });
    expect(ultimoToast().title).toBe("Cobro registrado");
    expect(ultimoToast().color).toBeUndefined();
  });

  const advertencias: EstadoVisibleFiscal[] = ["Por verificar", "No", "Inconsistente", "Pendiente", "Procesando"];
  for (const estado of advertencias) {
    it(`${estado}: advertencia con el mensaje del servidor (nunca éxito)`, async () => {
      await cobrarCon({
        arcaStatus: "PENDIENTE",
        fiscal: { estadoVisible: estado, mensaje: `Mensaje del servidor para ${estado}.` },
      });
      expect(ultimoToast().color).toBe("warning");
      expect(ultimoToast().description).toContain(`Mensaje del servidor para ${estado}.`);
      expect(ultimoToast().title).not.toBe("Cobro registrado");
    });
  }

  it("Rechazada: error (rojo)", async () => {
    await cobrarCon({
      arcaStatus: "RECHAZADO",
      arcaErrores: "10016",
      fiscal: { estadoVisible: "Rechazada", mensaje: "El cobro quedó registrado, pero ARCA rechazó la factura: 10016." },
    });
    expect(ultimoToast().color).toBe("danger");
    expect(ultimoToast().description).toContain("ARCA rechazó la factura: 10016");
  });

  it("sin bloque fiscal (servidor viejo): RECHAZADO avisa en amarillo con el error de siempre", async () => {
    await cobrarCon({ arcaStatus: "RECHAZADO", arcaErrores: "Error viejo" });
    expect(ultimoToast().color).toBe("warning");
    expect(ultimoToast().description).toContain("Error viejo");
  });
});
