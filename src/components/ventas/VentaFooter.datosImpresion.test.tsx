/**
 * VentaFooter pasa al ticket el `datosImpresion` que devuelve la API
 * (SPEC-COMP-001, §5.5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

// Captura lo que recibe el ticket en cada render
const { ticketProps } = vi.hoisted(() => ({
  ticketProps: vi.fn(),
}));

vi.mock("./TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock(
    props,
    _ref,
  ) {
    ticketProps(props);
    return null;
  }),
}));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("@/hooks/useCaja", () => ({ useCaja: vi.fn() }));
vi.mock("@/store/ventaStore", () => ({ useVentaStore: vi.fn() }));
// Se imprime a los 500 ms; el mock tiene que ser invocable
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";
import VentaFooter from "./VentaFooter";

const datosImpresion = {
  version: 1,
  tomadaEn: "2026-12-01T12:00:00.000Z",
  origen: "EMISION",
  emisor: {
    razonSocial: "Almacén Don Pepe SA",
    nombreFantasia: null,
    cuit: "30-11111111-1",
    condicionIva: null,
    ingresosBrutos: null,
    inicioActividades: null,
    domicilio: "Calle 1",
    telefono: null,
  },
  sucursal: null,
  receptor: null,
  leyendaFiscal: null,
  pie: "Pie de la emisión",
};

const props = {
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
  cliente: null,
  tipoComprobante: 2,
  handleLimpiar: vi.fn(),
};

function respuestaApi(comprobante: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ comprobante }) }),
  );
}

async function confirmarVenta() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <VentaFooter {...props} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));
}

/** Último `datosVenta` con el que se renderizó el ticket. */
const ultimoDatosVenta = () =>
  ticketProps.mock.calls.at(-1)?.[0]?.datosVenta;

describe("VentaFooter: datosImpresion hacia el ticket", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { tipoFormaPagoPorDefectoVenta: 1, observacionPieFactura: "Pie actual" },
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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pasa al ticket el datosImpresion de la respuesta de la API", async () => {
    respuestaApi({
      numero: 25,
      fecha: "2026-12-01T12:00:00.000Z",
      datosImpresion,
    });

    await confirmarVenta();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toEqual(datosImpresion);
  });

  it("si la API devuelve datosImpresion null, el ticket recibe null (usa la configuración)", async () => {
    respuestaApi({
      numero: 26,
      fecha: "2026-12-01T12:00:00.000Z",
      datosImpresion: null,
    });

    await confirmarVenta();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toBeNull();
  });

  it("si la respuesta no trae datosImpresion, el ticket recibe null", async () => {
    respuestaApi({ numero: 27, fecha: "2026-12-01T12:00:00.000Z" });

    await confirmarVenta();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toBeNull();
  });
});
