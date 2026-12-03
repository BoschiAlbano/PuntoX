/**
 * CobrarModal pasa al ticket el `datosImpresion` que devuelve
 * POST /api/cobros/[id] (SPEC-COMP-001, §5.5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const { ticketProps } = vi.hoisted(() => ({
  ticketProps: vi.fn(),
}));

vi.mock("@/components/ventas/TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock(
    props,
    _ref,
  ) {
    ticketProps(props);
    return null;
  }),
}));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { CobrarModal } from "./CobrarModal";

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
  receptor: {
    nombre: "Kiosco",
    apellido: "Monotributista",
    documento: "20123456786",
    tipoDocumento: "CUIT",
    condicionIva: null,
    domicilio: null,
  },
  leyendaFiscal: null,
  pie: null,
};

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

function respuestaApi(cobro: Record<string, unknown>) {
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
          ...cobro,
        },
      }),
    }),
  );
}

async function cobrar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CobrarModal isOpen onClose={vi.fn()} comprobante={comprobante} />
    </QueryClientProvider>,
  );
  // El monto ya viene con el total: se agrega el pago y se confirma
  fireEvent.click(await screen.findByLabelText("Agregar pago"));
  fireEvent.click(screen.getByRole("button", { name: /Confirmar cobro/i }));
}

const ultimoDatosVenta = () =>
  ticketProps.mock.calls.at(-1)?.[0]?.datosVenta;

describe("CobrarModal: datosImpresion hacia el ticket", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { observacionPieFactura: "Pie actual" },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pasa al ticket el datosImpresion de la factura cobrada", async () => {
    respuestaApi({ datosImpresion });

    await cobrar();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toEqual(datosImpresion);
  });

  it("si la API devuelve datosImpresion null, el ticket recibe null", async () => {
    respuestaApi({ datosImpresion: null });

    await cobrar();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toBeNull();
  });

  it("si la respuesta no trae datosImpresion, el ticket recibe null", async () => {
    respuestaApi({});

    await cobrar();

    await waitFor(() => expect(ultimoDatosVenta()).toBeTruthy());
    expect(ultimoDatosVenta().datosImpresion).toBeNull();
  });
});
