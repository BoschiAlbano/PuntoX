/**
 * Tests de CuentasCorrientesCRUD (SPEC-CTA-001, §5.4): tarjetas de saldo, vencido y
 * días de atraso, columnas "Vence" y "Estado", y cobro aplicado a una factura.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import CuentasCorrientesCRUD from "./CuentasCorrientesCRUD";
import type {
  FacturaPendienteCtaCte,
  MovimientoCtaCte,
  ResumenCtaCte,
} from "@/hooks/useCtaCte";

const mocks = vi.hoisted(() => ({
  movimientos: [] as unknown[],
  resumen: null as unknown,
  facturasPendientes: [] as unknown[],
  registrarPago: vi.fn(),
  addToast: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams("clienteId=7&nombre=Ana%20G%C3%B3mez&dni=123"),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});

vi.mock("@/hooks/useMediosPago", async () => {
  const { mediosDePrueba } = await import("@/test/mediosPago");
  return { useMediosPago: () => mediosDePrueba() };
});

vi.mock("@/hooks/useCtaCte", () => ({
  useCtaCte: () => ({
    useBuscarClientes: () => ({ data: [], refetch: vi.fn(), isLoading: false }),
    useMovimientosCliente: () => ({
      data: mocks.movimientos,
      isLoading: false,
      refetch: vi.fn(),
    }),
    useEstadoCliente: () => ({
      data: {
        resumen: mocks.resumen,
        facturasPendientes: mocks.facturasPendientes,
      },
    }),
    registrarPago: mocks.registrarPago,
    isRegistrandoPago: false,
  }),
}));

const factura = (extra: Partial<MovimientoCtaCte>): MovimientoCtaCte => ({
  id: 1,
  fecha: "2026-12-01T15:00:00.000Z",
  tipo: "Factura B",
  detalles: "Venta",
  debe: 100,
  haber: 0,
  saldo: 100,
  vencimiento: null,
  pendiente: 100,
  estadoPago: "PENDIENTE",
  vencida: false,
  esperaFactura: false,
  facturaImputadaId: null,
  ...extra,
});

const resumenBase: ResumenCtaCte = {
  saldo: 85000,
  vencido: 60000,
  diasAtraso: 12,
  enEspera: 0,
};

const facturasPendientes: FacturaPendienteCtaCte[] = [
  {
    id: 11,
    tipo: "Factura B",
    numero: 12,
    fecha: "2026-11-20T15:00:00.000Z",
    pendiente: 50000,
    vencimiento: "2026-12-02",
    vencida: true,
  },
  {
    id: 12,
    tipo: "Factura B",
    numero: 15,
    fecha: "2026-12-05T15:00:00.000Z",
    pendiente: 35000,
    vencimiento: "2026-12-30",
    vencida: false,
  },
];

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

describe("CuentasCorrientesCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.movimientos = [];
    mocks.resumen = resumenBase;
    mocks.facturasPendientes = [];
    mocks.registrarPago.mockResolvedValue({ success: true });
  });

  describe("tarjetas de arriba", () => {
    it("muestra saldo, vencido y días de atraso, las dos últimas en rojo si hay vencido", () => {
      render(<CuentasCorrientesCRUD />);

      expect(screen.getByTestId("tarjeta-saldo")).toHaveTextContent("85.000,00");
      expect(screen.getByTestId("tarjeta-vencido")).toHaveTextContent("60.000,00");
      expect(screen.getByTestId("tarjeta-atraso")).toHaveTextContent("12 días");
      expect(screen.getByTestId("tarjeta-vencido")).toHaveClass("text-red-600");
      expect(screen.getByTestId("tarjeta-atraso")).toHaveClass("text-red-600");
      expect(screen.getByTestId("tarjeta-saldo")).not.toHaveClass("text-red-600");
    });

    it("sin deuda vencida las tarjetas de vencido y atraso no van en rojo", () => {
      mocks.resumen = { saldo: 500, vencido: 0, diasAtraso: 0, enEspera: 0 };
      render(<CuentasCorrientesCRUD />);

      expect(screen.getByTestId("tarjeta-vencido")).not.toHaveClass("text-red-600");
      expect(screen.getByTestId("tarjeta-atraso")).not.toHaveClass("text-red-600");
      expect(screen.getByTestId("tarjeta-atraso")).toHaveTextContent("0 días");
    });

    it("usa el singular con un solo día de atraso", () => {
      mocks.resumen = { ...resumenBase, diasAtraso: 1 };
      render(<CuentasCorrientesCRUD />);

      expect(screen.getByTestId("tarjeta-atraso")).toHaveTextContent("1 día");
      expect(screen.getByTestId("tarjeta-atraso")).not.toHaveTextContent("1 días");
    });

    it("con cobros en espera muestra 'A cuenta de pedidos sin facturar' debajo del saldo", () => {
      mocks.resumen = { ...resumenBase, enEspera: 24000 };
      render(<CuentasCorrientesCRUD />);

      expect(
        screen.getByText(/A cuenta de pedidos sin facturar:.*24\.000,00/),
      ).toBeInTheDocument();
    });

    it("sin cobros en espera no muestra esa línea", () => {
      render(<CuentasCorrientesCRUD />);

      expect(screen.queryByText(/A cuenta de pedidos sin facturar/)).not.toBeInTheDocument();
    });
  });

  describe("movimientos", () => {
    it("muestra el vencimiento en dd/mm/aaaa o un guion, y el estado de cada factura", () => {
      mocks.movimientos = [
        factura({ id: 1, vencimiento: "2026-12-05", estadoPago: "PAGADA", pendiente: 0 }),
        factura({ id: 2, vencimiento: "2026-12-31", estadoPago: "PENDIENTE", pendiente: 100 }),
        factura({ id: 3, vencimiento: null, estadoPago: "PARCIAL", pendiente: 40 }),
      ];
      render(<CuentasCorrientesCRUD />);

      expect(tabla().getByText("05/12/2026")).toBeInTheDocument();
      expect(tabla().getByText("31/12/2026")).toBeInTheDocument();
      expect(tabla().getByText("Pagada")).toBeInTheDocument();
      expect(tabla().getByText("Pendiente")).toBeInTheDocument();
      expect(tabla().getByText(/Pago parcial: faltan.*40,00/)).toBeInTheDocument();
    });

    it("marca 'Vencida' en rojo solo en lo pendiente vencido", () => {
      mocks.movimientos = [
        factura({ id: 1, vencimiento: "2026-12-02", estadoPago: "PENDIENTE", vencida: true }),
        factura({ id: 2, vencimiento: "2026-12-31", estadoPago: "PENDIENTE", vencida: false }),
      ];
      render(<CuentasCorrientesCRUD />);

      const marcas = tabla().getAllByText("Vencida");
      expect(marcas).toHaveLength(1);
      expect(marcas[0].closest("div")).toHaveClass("text-red-600");
      // La fecha vencida también va en rojo
      expect(tabla().getByText("02/12/2026")).toHaveClass("text-red-600");
      expect(tabla().getByText("31/12/2026")).not.toHaveClass("text-red-600");
    });

    it("marca 'Espera la factura' en los cobros en espera y no les pone estado de pago", () => {
      mocks.movimientos = [
        factura({
          id: 9,
          tipo: "Pago",
          debe: 0,
          haber: 24000,
          saldo: -24000,
          vencimiento: null,
          pendiente: null,
          estadoPago: null,
          esperaFactura: true,
        }),
      ];
      render(<CuentasCorrientesCRUD />);

      expect(tabla().getByText("Espera la factura")).toBeInTheDocument();
      expect(tabla().queryByText("Pagada")).not.toBeInTheDocument();
      expect(tabla().queryByText("Pendiente")).not.toBeInTheDocument();
    });

    it("dice quién cobró en la calle, si está a rendir y qué pedido espera (SPEC-CALLE-003 D3)", () => {
      const pago = { tipo: "Pago", debe: 0, haber: 100, saldo: 0, vencimiento: null, pendiente: null, estadoPago: null };
      mocks.movimientos = [
        factura({ ...pago, id: 9, cobradoEnLaCalle: { por: "Pedro", aRendir: true, pedido: null } }),
        factura({ ...pago, id: 10, esperaFactura: true, cobradoEnLaCalle: { por: "Juan", aRendir: false, pedido: "PED-000123" } }),
      ];
      render(<CuentasCorrientesCRUD />);
      expect(tabla().getByText("Cobrado por Pedro · a rendir")).toBeInTheDocument();
      expect(tabla().getByText("Cobrado por Juan · espera la factura del pedido PED-000123")).toBeInTheDocument();
    });
  });

  describe("cobro aplicado a una factura", () => {
    const abrirCobro = async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nuevo Pago/i }));
      return screen.findByText("Registrar Pago", { selector: "h2" });
    };

    const ingresarMonto = (valor: string) => {
      fireEvent.change(screen.getByPlaceholderText("0.00"), {
        target: { value: valor },
      });
    };

    const elegirFactura = (id: string) => {
      const selector = screen
        .getAllByRole("combobox", { hidden: true })
        .find((el) => el.tagName === "SELECT" && el.querySelector('option[value="11"]'));
      fireEvent.change(selector as HTMLElement, { target: { value: id } });
    };

    it("sin facturas pendientes no ofrece el selector", async () => {
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      expect(screen.queryByText("Aplicar a la factura")).not.toBeInTheDocument();
    });

    it("ofrece 'Aplicar a la factura' con las facturas pendientes", async () => {
      mocks.facturasPendientes = facturasPendientes;
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      expect(screen.getAllByText("Aplicar a la factura").length).toBeGreaterThan(0);
      const opciones = Array.from(
        document.querySelectorAll("select option"),
      ).map((o) => o.textContent);
      expect(opciones).toContain("Factura B #00000012");
      expect(opciones).toContain("Factura B #00000015");
    });

    it("sin elegir factura manda el cobro sin facturaImputadaId (a lo más viejo)", async () => {
      mocks.facturasPendientes = facturasPendientes;
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      ingresarMonto("1000");
      fireEvent.click(screen.getByRole("button", { name: "Registrar Pago" }));

      await waitFor(() => expect(mocks.registrarPago).toHaveBeenCalledTimes(1));
      const enviado = mocks.registrarPago.mock.calls[0][0];
      expect(enviado).toMatchObject({ clienteId: 7, monto: 1000 });
      expect(enviado).not.toHaveProperty("facturaImputadaId");
    });

    it("con una factura elegida manda su id", async () => {
      mocks.facturasPendientes = facturasPendientes;
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      elegirFactura("11");
      ingresarMonto("20000");
      fireEvent.click(screen.getByRole("button", { name: "Registrar Pago" }));

      await waitFor(() => expect(mocks.registrarPago).toHaveBeenCalledTimes(1));
      expect(mocks.registrarPago.mock.calls[0][0]).toMatchObject({
        clienteId: 7,
        monto: 20000,
        facturaImputadaId: 11,
      });
    });

    it("avisa que el resto va a las más viejas si el monto supera lo pendiente de la factura", async () => {
      mocks.facturasPendientes = facturasPendientes;
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      elegirFactura("11");
      ingresarMonto("55000");

      const aviso = await screen.findByTestId("aviso-sobrante");
      expect(aviso).toHaveTextContent(/El resto \(.*5\.000,00\) se aplica a las facturas más viejas/);
    });

    it("no avisa si el monto no supera lo pendiente, ni sin factura elegida", async () => {
      mocks.facturasPendientes = facturasPendientes;
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      ingresarMonto("90000");
      expect(screen.queryByTestId("aviso-sobrante")).not.toBeInTheDocument();

      elegirFactura("11");
      ingresarMonto("50000");
      expect(screen.queryByTestId("aviso-sobrante")).not.toBeInTheDocument();
    });

    it("muestra el mensaje real del error de la API", async () => {
      mocks.registrarPago.mockRejectedValue(new Error("La factura elegida ya está pagada"));
      render(<CuentasCorrientesCRUD />);
      await abrirCobro();

      ingresarMonto("100");
      fireEvent.click(screen.getByRole("button", { name: "Registrar Pago" }));

      await waitFor(() =>
        expect(mocks.addToast).toHaveBeenCalledWith(
          expect.objectContaining({ description: "La factura elegida ya está pagada" }),
        ),
      );
    });
  });

  describe("formatDiaComprobante", () => {
    it("toma el día en hora Argentina: una venta de las 22:30 no pasa al día siguiente", async () => {
      const { formatDiaComprobante } = await import("./CuentasCorrientesCRUD");
      // 14/12 22:30 en Argentina = 15/12 01:30 UTC
      expect(formatDiaComprobante("2026-12-15T01:30:00.000Z")).toBe("14/12/2026");
      expect(formatDiaComprobante("2026-12-14T15:00:00.000Z")).toBe("14/12/2026");
      expect(formatDiaComprobante(null)).toBe("—");
      expect(formatDiaComprobante("no es fecha")).toBe("—");
    });
  });
});
