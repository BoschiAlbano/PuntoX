/**
 * Tests mínimos para ClienteCRUD: render sin crash.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ClienteCRUD from "./ClienteCRUD";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
    useDisclosure: () => ({ isOpen: false, onOpen: vi.fn(), onClose: vi.fn() }),
    Modal: ({ children, isOpen }: any) => isOpen ? <div data-testid="modal">{typeof children === 'function' ? children(() => {}) : children}</div> : null,
    ModalContent: ({ children }: any) => <div>{typeof children === 'function' ? children(() => {}) : children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

// Los datos de la tabla los controla cada test
const filas = vi.hoisted(() => ({ clientes: [] as unknown[] }));

vi.mock("@/hooks/useGenericApi", () => ({
  useGenericApi: vi.fn(() => ({
    data: filas.clientes,
    paginationMeta: { page: 1, limit: 10, total: 0, totalPages: 0 },
    isLoading: false,
    isFetching: false,
    isError: false,
    saveMutation: { mutateAsync: vi.fn(), isPending: false },
    deleteMutation: { mutateAsync: vi.fn(), isPending: false },
    hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
    refetch: vi.fn(),
    prefetchWithParams: vi.fn(),
  })),
}));

vi.mock("@/lib/auth/errorHandler", () => ({ handleError: vi.fn() }));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

const clienteBase = {
  Id: 1,
  Nombre: "Ana",
  Apellido: "Gómez",
  Dni: "12345678",
  Direccion: "Calle 1",
  Telefono: null,
  Mail: "ana@ejemplo.com",
  LocalidadId: 1,
  Localidad: "Centro",
  ProvinciaId: 1,
  Provincia: "Buenos Aires",
  DepartamentoId: 1,
  Departamento: "Capital",
  CondicionIvaId: 5,
  CondicionIva: "Consumidor Final",
  ActivarCtaCte: true,
  TieneLimiteCompra: false,
  MontoMaximoCtaCte: 0,
  EstaEliminado: false,
};

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

describe("ClienteCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    filas.clientes = [];
  });

  it("renderiza sin crash", () => {
    renderWithProviders(<ClienteCRUD />);
    expect(screen.getByPlaceholderText(/buscar por nombre, email, dni/i)).toBeInTheDocument();
  });

  describe("deuda vencida (SPEC-CTA-001, D5)", () => {
    it("marca 'Vencida' en rojo con el monto y los días si hay deuda vencida", () => {
      filas.clientes = [
        { ...clienteBase, SaldoCtaCte: 90000, VencidoCtaCte: 85000, DiasAtrasoCtaCte: 12 },
      ];
      renderWithProviders(<ClienteCRUD />);

      expect(tabla().getByText("Vencida")).toHaveClass("text-red-600");
      expect(tabla().getByText(/85\.000,00.*12 días/)).toHaveClass("text-red-600");
      expect(
        tabla().getByRole("button", { name: "Ver cuenta corriente" }),
      ).toHaveClass("text-red-500");
    });

    it("usa el singular con un solo día de atraso", () => {
      filas.clientes = [
        { ...clienteBase, SaldoCtaCte: 100, VencidoCtaCte: 100, DiasAtrasoCtaCte: 1 },
      ];
      renderWithProviders(<ClienteCRUD />);

      expect(tabla().getByText(/1 día$/)).toBeInTheDocument();
    });

    it("la marca va aunque el cliente ya no tenga la cuenta corriente activa (D11)", () => {
      filas.clientes = [
        { ...clienteBase, ActivarCtaCte: false, SaldoCtaCte: 500, VencidoCtaCte: 500, DiasAtrasoCtaCte: 3 },
      ];
      renderWithProviders(<ClienteCRUD />);

      expect(tabla().getByText("Vencida")).toBeInTheDocument();
    });

    it("con deuda sin vencer no hay marca 'Vencida', y la deuda sigue en rojo en el botón", () => {
      filas.clientes = [
        { ...clienteBase, SaldoCtaCte: 5000, VencidoCtaCte: 0, DiasAtrasoCtaCte: 0 },
      ];
      renderWithProviders(<ClienteCRUD />);

      expect(tabla().queryByText("Vencida")).not.toBeInTheDocument();
      expect(
        tabla().getByRole("button", { name: "Ver cuenta corriente" }),
      ).toHaveClass("text-red-500");
    });

    it("sin deuda no hay marca y el botón no va en rojo", () => {
      filas.clientes = [
        { ...clienteBase, SaldoCtaCte: 0, VencidoCtaCte: 0, DiasAtrasoCtaCte: 0 },
      ];
      renderWithProviders(<ClienteCRUD />);

      expect(tabla().queryByText("Vencida")).not.toBeInTheDocument();
      expect(
        tabla().getByRole("button", { name: "Ver cuenta corriente" }),
      ).not.toHaveClass("text-red-500");
    });
  });
});
