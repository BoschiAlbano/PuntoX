/**
 * Tests mínimos para ProductoCRUD: render sin crash.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ProductoCRUD from "./ProductoCRUD";
import { useUserStore } from "@/store/useUserStore";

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
    paginationMeta: {
      page: 1,
      limit: 10,
      total: mocks.filas.length,
      totalPages: mocks.filas.length ? 1 : 0,
    },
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

// El modal de publicar se prueba aparte: acá solo se verifica qué recibe
vi.mock("@/components/portal-proveedor/publicaciones/PublicarArticulosModal", () => ({
  PublicarArticulosModal: ({ isOpen, preseleccion }: any) =>
    isOpen ? <div>modal-publicar:{JSON.stringify(preseleccion)}</div> : null,
}));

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

  // SPEC-PROV-005 (T12): indicador de lo reservado por pedidos, solo si hay reservas
  describe("stock reservado por pedidos", () => {
    const fila = (extra: Record<string, unknown>) => ({
      Id: 5,
      Codigo: 5,
      CodigoBarra: "555",
      Descripcion: "Gaseosa",
      Stock: 20,
      StockMinimo: 0,
      EstaEliminado: false,
      PreciosLista: [],
      ...extra,
    });

    it("con reservas muestra \"Reservado: N\" en la columna de stock", async () => {
      mocks.filas = [fila({ CantidadReservada: 8 })];
      renderWithProviders(<ProductoCRUD />);

      expect((await screen.findAllByText("Reservado: 8")).length).toBeGreaterThan(0);
    });

    it("sin reservas no muestra nada (R9)", async () => {
      mocks.filas = [fila({ CantidadReservada: 0 })];
      renderWithProviders(<ProductoCRUD />);

      await screen.findAllByText("Gaseosa");
      expect(screen.queryByText(/Reservado:/)).not.toBeInTheDocument();
    });

    it("si la API no manda el campo tampoco muestra nada", async () => {
      mocks.filas = [fila({})];
      renderWithProviders(<ProductoCRUD />);

      await screen.findAllByText("Gaseosa");
      expect(screen.queryByText(/Reservado:/)).not.toBeInTheDocument();
    });
  });

  // SPEC-PROV-004 (T07): "Publicar para clientes" solo para proveedores con `publicaciones:set`
  describe("acción masiva \"Publicar para clientes\"", () => {
    const FILAS = [
      { Id: 1, Codigo: 1, CodigoBarra: "111", Descripcion: "Yerba", Stock: 10, StockMinimo: 0, EstaEliminado: false, PreciosLista: [] },
      { Id: 2, Codigo: 2, CodigoBarra: "222", Descripcion: "Azúcar", Stock: 5, StockMinimo: 0, EstaEliminado: false, PreciosLista: [] },
    ];

    beforeEach(() => {
      mocks.filas = FILAS;
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: FILAS }) })),
      );
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      useUserStore.getState().reset();
    });

    async function abrirMenuConSeleccion() {
      const usuario = userEvent.setup();
      renderWithProviders(<ProductoCRUD />);
      for (const descripcion of ["Yerba", "Azúcar"]) {
        const fila = (await screen.findAllByText(descripcion))[0].closest("tr") as HTMLElement;
        await usuario.click(within(fila).getByRole("checkbox"));
      }
      await usuario.click(screen.getAllByRole("button", { name: /más opciones/i })[0]);
      return usuario;
    }

    it("un comercio proveedor con publicaciones:set la ve y abre el modal con los artículos elegidos", async () => {
      useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions: ["publicaciones:set"], roles: [] });
      const usuario = await abrirMenuConSeleccion();

      await usuario.click(await screen.findByRole("menuitem", { name: "Publicar para clientes" }));

      expect(
        await screen.findByText(
          'modal-publicar:[{"id":1,"descripcion":"Yerba"},{"id":2,"descripcion":"Azúcar"}]',
        ),
      ).toBeInTheDocument();
    });

    it("un administrador de un proveedor la ve aunque no tenga el permiso suelto", async () => {
      useUserStore.setState({
        tenant: { Tipo: "PROVEEDOR" },
        permissions: [],
        roles: [{ Id: "1", Descripcion: "Admin", Tipo: "ADMINISTRADOR" }],
      });
      await abrirMenuConSeleccion();

      expect(await screen.findByRole("menuitem", { name: "Publicar para clientes" })).toBeInTheDocument();
    });

    it("un proveedor sin publicaciones:set no la ve", async () => {
      useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions: ["productos:set"], roles: [] });
      await abrirMenuConSeleccion();

      await screen.findByRole("menuitem", { name: "Cambiar estado" });
      expect(screen.queryByRole("menuitem", { name: "Publicar para clientes" })).not.toBeInTheDocument();
    });

    it("una tienda no la ve, ni con el permiso ni siendo administradora", async () => {
      useUserStore.setState({
        tenant: { Tipo: "TIENDA" },
        permissions: ["publicaciones:set"],
        roles: [{ Id: "1", Descripcion: "Admin", Tipo: "ADMINISTRADOR" }],
      });
      await abrirMenuConSeleccion();

      await screen.findByRole("menuitem", { name: "Cambiar estado" });
      expect(screen.queryByRole("menuitem", { name: "Publicar para clientes" })).not.toBeInTheDocument();
    });
  });
});
