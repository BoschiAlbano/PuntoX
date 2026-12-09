/**
 * Tests mínimos para ProductoCRUD: render sin crash.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ProductoCRUD from "./ProductoCRUD";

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

// Filas que devuelve la tabla (por defecto vacía)
const mocks = vi.hoisted(() => ({
  filas: [] as any[],
  mutateAsync: vi.fn(),
}));

vi.mock("@/hooks/useGenericApi", () => ({
  useGenericApi: vi.fn(() => ({
    data: mocks.filas,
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

vi.mock("@/hooks/useProductos", () => ({
  useProductos: vi.fn(() => ({
    productos: [],
    isLoading: false,
    addStockMutation: { mutateAsync: mocks.mutateAsync },
  })),
}));

// Modal simplificado: al abrirse muestra un botón que confirma la suma de 5 unidades
vi.mock("./AddStockModal", () => ({
  default: ({ isOpen, onConfirm }: any) =>
    isOpen ? (
      <button type="button" onClick={() => onConfirm(5)}>
        confirmar-suma-5
      </button>
    ) : null,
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

describe("ProductoCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.filas = [];
    mocks.mutateAsync.mockResolvedValue({});
  });

  it("renderiza sin crash", () => {
    renderWithProviders(<ProductoCRUD />);
    expect(screen.getByPlaceholderText(/buscar por nombre, código o barras/i)).toBeInTheDocument();
  });

  // A22: sumar stock desde la tabla manda el stock mostrado como StockAnterior
  it("handleAddStock: manda cantidad = stock + qty y stockAnterior = stock mostrado", async () => {
    mocks.filas = [
      {
        Id: 42,
        Codigo: 1,
        CodigoBarra: "111",
        Descripcion: "Yerba",
        Stock: 10,
        StockMinimo: 0,
        EstaEliminado: false,
        PreciosLista: [],
      },
    ];
    renderWithProviders(<ProductoCRUD />);

    fireEvent.click(await screen.findByLabelText("Agregar Stock Yerba"));
    fireEvent.click(await screen.findByText("confirmar-suma-5"));

    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(1));
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      productoId: 42,
      cantidad: 15,
      stockAnterior: 10,
    });
  });

  it("handleAddStock con stock decimal: stockAnterior es el mostrado y cantidad la suma", async () => {
    mocks.filas = [
      {
        Id: 7,
        Codigo: 2,
        CodigoBarra: "222",
        Descripcion: "Queso",
        Stock: 1.5,
        StockMinimo: 0,
        EstaEliminado: false,
        PreciosLista: [],
      },
    ];
    renderWithProviders(<ProductoCRUD />);

    fireEvent.click(await screen.findByLabelText("Agregar Stock Queso"));
    fireEvent.click(await screen.findByText("confirmar-suma-5"));

    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalledTimes(1));
    expect(mocks.mutateAsync).toHaveBeenCalledWith({
      productoId: 7,
      cantidad: 6.5,
      stockAnterior: 1.5,
    });
  });
});
