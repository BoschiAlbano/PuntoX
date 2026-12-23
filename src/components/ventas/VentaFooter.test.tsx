/**
 * Tests para VentaFooter: totales, formato es-AR y descuento porcentual.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import VentaFooter from "./VentaFooter";

vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: vi.fn(),
}));
vi.mock("@/hooks/useCaja", () => ({
  useCaja: vi.fn(),
}));
vi.mock("@/store/ventaStore", () => ({
  useVentaStore: vi.fn(),
}));
vi.mock("react-to-print", () => ({
  useReactToPrint: () => ({ contentRef: null }),
}));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";

const defaultProps = {
  subtotal: 100,
  descuento: 0,
  setDescuento: vi.fn(),
  total: 100,
  items: [],
  cliente: null,
  tipoComprobante: 1,
  handleLimpiar: vi.fn(),
};

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

describe("VentaFooter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: {
        tipoFormaPagoPorDefectoVenta: 1,
      },
    } as any);
    vi.mocked(useCaja).mockReturnValue({
      cajaActual: { Id: 1 },
      abrirCaja: vi.fn(),
      isLoading: false,
    } as any);
    vi.mocked(useVentaStore).mockReturnValue({
      pagos: [],
      addPago: vi.fn(),
      removePago: vi.fn(),
      setPagos: vi.fn(),
    } as any);
  });

  it("muestra los totales y el botón de pago", () => {
    renderWithProviders(<VentaFooter {...defaultProps} />);
    expect(screen.getByText("Totales")).toBeInTheDocument();
    expect(screen.getByText("Subtotal")).toBeInTheDocument();
    expect(screen.getByText("Descuento")).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
    // Sin items el botón principal no se puede confirmar
    expect(screen.getByRole("button", { name: /Completar pago/i })).toBeDisabled();
  });

  it("formatea subtotal, descuento (%) y total en es-AR", () => {
    renderWithProviders(
      <VentaFooter
        {...defaultProps}
        subtotal={1000}
        descuento={10}
        total={900}
      />
    );
    expect(screen.getByText("$1.000,00")).toBeInTheDocument();
    // El descuento es un porcentaje: 10% de 1000
    expect(screen.getByText("− $100,00")).toBeInTheDocument();
    // El total destacado está junto a la etiqueta "Total" (el monto también
    // aparece en el resumen de pagos)
    expect(screen.getByText("Total").nextElementSibling).toHaveTextContent("$900,00");
  });

  it("el input de descuento muestra el % y lo limita a 0..100", () => {
    const setDescuento = vi.fn();
    renderWithProviders(
      <VentaFooter
        {...defaultProps}
        subtotal={100}
        descuento={25}
        total={75}
        setDescuento={setDescuento}
      />
    );
    const input = screen.getByTestId("descuento-input");
    expect(input).toHaveValue(25);
    fireEvent.change(input, { target: { value: "150" } });
    expect(setDescuento).toHaveBeenLastCalledWith(100);
    fireEvent.change(input, { target: { value: "-5" } });
    expect(setDescuento).toHaveBeenLastCalledWith(0);
  });

  describe("aviso de deuda del cliente (SPEC-CTA-001, Q3 y R6)", () => {
    const clienteCon = (persona: Record<string, unknown>) => ({
      Id: 7,
      Nombre: "Kiosco",
      Apellido: "Norte",
      Persona_Cliente: {
        ActivarCtaCte: true,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        SaldoActual: 0,
        Vencido: 0,
        DiasAtraso: 0,
        MargenDisponible: null,
        ...persona,
      },
    });

    it("avisa cuánto tiene vencido y hace cuántos días, debajo del saldo", () => {
      renderWithProviders(
        <VentaFooter
          {...defaultProps}
          cliente={clienteCon({ SaldoActual: 120000, Vencido: 85000, DiasAtraso: 12 })}
        />,
      );

      expect(screen.getByText("Tiene $85.000 vencidos hace 12 días")).toBeInTheDocument();
      expect(screen.getByText("$120.000")).toBeInTheDocument();
      expect(screen.getByTestId("aviso-vencido")).toHaveClass("text-red-600");
    });

    it("usa el singular con un solo día", () => {
      renderWithProviders(
        <VentaFooter
          {...defaultProps}
          cliente={clienteCon({ SaldoActual: 100, Vencido: 100, DiasAtraso: 1 })}
        />,
      );

      expect(screen.getByText("Tiene $100 vencidos hace 1 día")).toBeInTheDocument();
    });

    it("no bloquea: con deuda vencida la venta se puede confirmar", () => {
      vi.mocked(useVentaStore).mockReturnValue({
        pagos: [{ tipoPago: 1, monto: 100 }],
        addPago: vi.fn(),
        removePago: vi.fn(),
        setPagos: vi.fn(),
      } as any);
      renderWithProviders(
        <VentaFooter
          {...defaultProps}
          items={[{ id: 1, cantidad: 1, precio: 100, subtotal: 100 }]}
          cliente={clienteCon({ SaldoActual: 85000, Vencido: 85000, DiasAtraso: 12 })}
        />,
      );

      expect(screen.getByTestId("aviso-vencido")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Confirmar venta/i })).toBeEnabled();
    });

    it("sin deuda vencida muestra el saldo pero no el aviso", () => {
      renderWithProviders(
        <VentaFooter {...defaultProps} cliente={clienteCon({ SaldoActual: 5000 })} />,
      );

      expect(screen.getByTestId("aviso-deuda-cliente")).toHaveTextContent("$5.000");
      expect(screen.queryByTestId("aviso-vencido")).not.toBeInTheDocument();
    });

    it("el saldo se ve aunque el cliente no tenga la cuenta corriente activa (D11)", () => {
      renderWithProviders(
        <VentaFooter
          {...defaultProps}
          cliente={clienteCon({ ActivarCtaCte: false, SaldoActual: 24000, Vencido: 24000, DiasAtraso: 3 })}
        />,
      );

      expect(screen.getByTestId("aviso-deuda-cliente")).toHaveTextContent("$24.000");
      expect(screen.getByText("Tiene $24.000 vencidos hace 3 días")).toBeInTheDocument();
    });

    it("solo ofrece cuenta corriente como forma de pago si el cliente la tiene activa (D11)", () => {
      const opciones = () =>
        Array.from(document.querySelectorAll("select option")).map((o) => o.textContent);

      const { unmount } = renderWithProviders(
        <VentaFooter
          {...defaultProps}
          cliente={clienteCon({ ActivarCtaCte: false, SaldoActual: 24000, Vencido: 24000, DiasAtraso: 3 })}
        />,
      );
      expect(opciones()).toContain("Efectivo");
      expect(opciones()).not.toContain("Cta. Corriente");
      unmount();

      renderWithProviders(
        <VentaFooter {...defaultProps} cliente={clienteCon({ ActivarCtaCte: true })} />,
      );
      expect(opciones()).toContain("Cta. Corriente");
    });

    it("el saldo a favor se ve como tal y no hay aviso", () => {
      renderWithProviders(
        <VentaFooter {...defaultProps} cliente={clienteCon({ SaldoActual: -300 })} />,
      );

      expect(screen.getByTestId("aviso-deuda-cliente")).toHaveTextContent("−$300 (a favor)");
      expect(screen.queryByTestId("aviso-vencido")).not.toBeInTheDocument();
    });

    it("no muestra nada para el Consumidor Final ni para un cliente sin saldo", () => {
      const { rerender } = renderWithProviders(
        <VentaFooter {...defaultProps} cliente={{ Id: 0, Persona_Cliente: { SaldoActual: 0 } }} />,
      );
      expect(screen.queryByTestId("aviso-deuda-cliente")).not.toBeInTheDocument();

      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <VentaFooter {...defaultProps} cliente={clienteCon({})} />
        </QueryClientProvider>,
      );
      expect(screen.queryByTestId("aviso-deuda-cliente")).not.toBeInTheDocument();
    });
  });
});
