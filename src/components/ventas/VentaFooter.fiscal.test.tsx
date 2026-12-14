/**
 * VentaFooter: el aviso de la venta sale del estado fiscal REAL (`fiscal.estadoVisible` y
 * `fiscal.mensaje`, SPEC-FISC-003 T12): éxito solo en `Sí` y `No aplica`, advertencia en
 * por verificar, no, inconsistente, pendiente y procesando, error en rechazada.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const { imprimir, addToast } = vi.hoisted(() => ({ imprimir: vi.fn(), addToast: vi.fn() }));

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
  return { ...actual, addToast };
});

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import VentaFooter from "./VentaFooter";

const TIPO_FACTURA_B = 2;

const propsBase = {
  subtotal: 100,
  descuento: 0,
  setDescuento: vi.fn(),
  total: 100,
  items: [
    { ArticuloId: 1, Codigo: "A1", Descripcion: "Coca Cola", cantidad: 1, precio: 100, subtotal: 100 },
  ],
  cliente: null as any,
  tipoComprobante: TIPO_FACTURA_B,
  handleLimpiar: vi.fn(),
};

/** Venta con el bloque `fiscal` y los campos de compatibilidad que arma el servidor. */
function venta(extra: Record<string, unknown>) {
  return {
    id: 99,
    numero: 25,
    tipoComprobante: TIPO_FACTURA_B,
    fecha: "2026-12-01T12:00:00.000Z",
    esDiferido: false,
    ...extra,
  };
}

async function venderCon(comprobante: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ comprobante }) })),
  );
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

const ultimoToast = () => addToast.mock.calls.at(-1)?.[0];

describe("VentaFooter: aviso según el estado fiscal real", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { tipoFormaPagoPorDefectoVenta: 1 },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
    vi.mocked(useCaja).mockReturnValue({ cajaActual: { Id: 1 }, abrirCaja: vi.fn(), isLoading: false } as any);
    vi.mocked(useVentaStore).mockReturnValue({
      pagos: [{ tipoPago: 1, monto: 100 }],
      addPago: vi.fn(),
      removePago: vi.fn(),
      setPagos: vi.fn(),
    } as any);
    useUserStore.setState({ isAdministrador: false, isSuperAdmin: false, permissions: ["ventas:set"] });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Sí: toast de éxito con el CAE", async () => {
    await venderCon(
      venta({
        arcaStatus: "AUTORIZADO",
        cae: "12345678901234",
        cbteNumero: 456,
        fiscal: { estadoVisible: "Sí", mensaje: "La venta quedó registrada y la factura fue autorizada por ARCA.", cae: "12345678901234" },
      }),
    );
    expect(ultimoToast()).toMatchObject({ title: "✅ Venta registrada" });
    expect(ultimoToast().description).toContain("CAE: 12345678901234");
    expect(ultimoToast().color).toBeUndefined();
  });

  it("No aplica: toast de éxito normal de venta registrada", async () => {
    await venderCon(
      venta({
        arcaStatus: null,
        fiscal: { estadoVisible: "No aplica", mensaje: "La venta quedó registrada. Este comprobante no requiere autorización de ARCA." },
      }),
    );
    expect(ultimoToast()).toMatchObject({
      title: "✅ Venta registrada",
      description: "Venta #25 registrada con éxito",
    });
  });

  const advertencias: [EstadoVisibleFiscal, string][] = [
    ["Por verificar", "La venta quedó registrada; la factura quedó por verificar en ARCA. No la vuelvas a emitir: verificala desde Caja."],
    ["No", "La venta quedó registrada, pero la factura no se autorizó en ARCA. Podés autorizarla desde Caja."],
    ["Inconsistente", "La venta quedó registrada; la factura quedó inconsistente con ARCA y requiere la revisión de un supervisor."],
    ["Pendiente", "La venta quedó registrada; la factura quedó pendiente de autorización en ARCA."],
    ["Procesando", "La venta quedó registrada; la factura se está autorizando en ARCA en este momento. Consultá su estado en unos segundos."],
  ];

  for (const [estado, mensaje] of advertencias) {
    it(`${estado}: advertencia con el mensaje del servidor (nunca éxito)`, async () => {
      await venderCon(venta({ arcaStatus: "PENDIENTE", fiscal: { estadoVisible: estado, mensaje } }));
      expect(ultimoToast().color).toBe("warning");
      expect(ultimoToast().description).toContain(mensaje);
      expect(ultimoToast().title).not.toBe("✅ Venta registrada");
    });
  }

  it("Rechazada: error (rojo) con el motivo de ARCA", async () => {
    await venderCon(
      venta({
        arcaStatus: "RECHAZADO",
        arcaErrores: "10016: fecha fuera de rango",
        fiscal: { estadoVisible: "Rechazada", mensaje: "La venta quedó registrada, pero ARCA rechazó la factura: 10016: fecha fuera de rango. Corregí lo que corresponda y reprocesala desde Caja." },
      }),
    );
    expect(ultimoToast().color).toBe("danger");
    expect(ultimoToast().title).toContain("ARCA rechazó el comprobante");
    expect(ultimoToast().description).toContain("10016: fecha fuera de rango");
  });

  it("sin bloque fiscal (servidor viejo) usa los campos de siempre: RECHAZADO avisa en amarillo con el error", async () => {
    await venderCon(venta({ arcaStatus: "RECHAZADO", arcaErrores: "Error viejo" }));
    expect(ultimoToast()).toMatchObject({ title: "⚠️ ARCA rechazó el comprobante", color: "warning" });
    expect(ultimoToast().description).toContain("Error viejo");
  });

  it("sin bloque fiscal y autorizada: toast de éxito de siempre", async () => {
    await venderCon(venta({ arcaStatus: "AUTORIZADO", cae: "999", cbteNumero: 7 }));
    expect(ultimoToast()).toMatchObject({ title: "✅ Venta registrada" });
    expect(ultimoToast().description).toContain("CAE: 999");
  });
});
