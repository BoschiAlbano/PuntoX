/**
 * Tests mínimos para ProductoForm: render condicional y modal.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ProductoForm from "./ProductoForm";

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

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query");
  return { ...actual };
});

vi.mock("../../../prisma/generated/prisma", () => ({
  TiposVenta: { UNIDAD: "UNIDAD", PESO: "PESO" },
}));

vi.mock("../marcas/MarcaForm", () => ({
  default: () => null,
}));

vi.mock("../rubros/RubroForm", () => ({
  default: () => null,
}));

vi.mock("../unidad-medida/UnidadMedidaForm", () => ({
  default: () => null,
}));

vi.mock("../loading/loading", () => ({
  LoadingComponent: () => <div>Loading...</div>,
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

// ProductoForm es un formulario de página completa (/new y /[id]), ya no un modal.
describe("ProductoForm", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra el título \"Nuevo Producto\" cuando no hay initialData", () => {
    renderWithProviders(
      <ProductoForm
        initialData={null}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByText("Nuevo Producto")).toBeInTheDocument();
  });

  it("llama a onCancel al tocar Cancelar", () => {
    const onCancel = vi.fn();
    renderWithProviders(
      <ProductoForm
        initialData={null}
        onSubmit={vi.fn()}
        onCancel={onCancel}
        isSaving={false}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // A22: al editar se manda StockAnterior (el stock con el que se abrió el formulario)
  describe("StockAnterior al enviar (A22)", () => {
    const productoExistente = {
      Id: 9,
      Codigo: 100,
      CodigoBarra: "111",
      Descripcion: "Yerba",
      MarcaId: 1,
      RubroId: 1,
      UnidadMedidaId: 1,
      IvaId: 1,
      Stock: 10,
      StockMinimo: 0,
      PreciosLista: [],
      EstaEliminado: false,
    } as any;

    function stubFetch(detalle: unknown) {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url: string) =>
          Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve(url === "/api/productos/9" ? detalle : { data: [] }),
          }),
        ),
      );
    }

    it("al editar, el submit incluye StockAnterior con el stock abierto", async () => {
      stubFetch(productoExistente);
      const onSubmit = vi.fn();
      renderWithProviders(
        <ProductoForm
          initialData={productoExistente}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      const boton = await screen.findByRole("button", { name: "Actualizar" });
      await waitFor(() => expect(boton).not.toBeDisabled());
      fireEvent.click(boton);

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      const enviado = onSubmit.mock.calls[0][0];
      expect(enviado.StockAnterior).toBe(10);
      expect(enviado.Stock).toBe(10);
    });

    it("StockAnterior es el stock del detalle recién leído, el mismo que muestra el form", async () => {
      // La lista decía 10 pero el detalle (más fresco) trae 8: se manda 8 como StockAnterior
      stubFetch({ ...productoExistente, Stock: 8 });
      const onSubmit = vi.fn();
      renderWithProviders(
        <ProductoForm
          initialData={productoExistente}
          onSubmit={onSubmit}
          onCancel={vi.fn()}
          isSaving={false}
        />,
      );

      // espera a que el detalle se lea y pise los datos de la lista
      await waitFor(() =>
        expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/productos/9"),
      );
      await new Promise((r) => setTimeout(r, 100));
      fireEvent.click(await screen.findByRole("button", { name: "Actualizar" }));

      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      const enviado = onSubmit.mock.calls[0][0];
      expect(enviado.Stock).toBe(8);
      expect(enviado.StockAnterior).toBe(8);
    });
  });
});
