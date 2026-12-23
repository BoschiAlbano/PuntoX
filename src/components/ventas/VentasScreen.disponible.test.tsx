/**
 * VentasScreen: al agregar un artículo se controla contra el disponible
 * (stock - reservado por pedidos, SPEC-PROV-005 D2). Sin reservas, igual que antes (R9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ addItem: vi.fn(), addToast: vi.fn(), producto: {} as any }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
vi.mock("@/store/ventaStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/ventaStore")>()),
  useVentaStore: Object.assign(vi.fn(() => ({
    items: [],
    cliente: { Id: 0, Nombre: "Consumidor Final" },
    tipoComprobante: 2,
    listaPrecios: 1,
    descuentoPorcentaje: 0,
    addItem: mocks.addItem,
    updateItemQuantity: vi.fn(),
    removeItem: vi.fn(),
    setCliente: vi.fn(),
    setTipoComprobante: vi.fn(),
    setListaPrecios: vi.fn(),
    setDescuentoPorcentaje: vi.fn(),
    clearVenta: vi.fn(),
  })), { getState: () => ({ items: [] }) }),
}));
vi.mock("./ProductSearch", () => ({
  default: ({ onProductSelect }: any) => (
    <button type="button" onClick={() =>
        onProductSelect(mocks.producto, 1, undefined, undefined, undefined, "busqueda")
      }>
      elegir-producto
    </button>
  ),
}));
vi.mock("./VentaGrid", () => ({ default: () => <div data-testid="venta-grid" /> }));
vi.mock("./VentaFooter", () => ({ default: () => <div data-testid="venta-footer" /> }));
vi.mock("./ClienteSearch", () => ({ default: () => <div data-testid="cliente-search" /> }));

import VentasScreen from "./VentasScreen";

const base = {
  Id: 1,
  Codigo: 1,
  CodigoBarra: "111",
  Descripcion: "Yerba 1kg",
  DescuentaStock: true,
  PermiteStockNegativo: false,
  ActivarLimiteVenta: false,
};

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <VentasScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("elegir-producto"));
  // El artículo queda en espera: se agrega al confirmar la cantidad
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Cantidad" }), { key: "Enter" });
}

describe("VentasScreen: control contra el disponible", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("con todo reservado (stock 5, disponible 0) no lo agrega y avisa de las reservas", () => {
    mocks.producto = { ...base, Stock: 5, CantidadReservada: 5, Disponible: 0 };
    montar();

    expect(mocks.addItem).not.toHaveBeenCalled();
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        color: "danger",
        description: expect.stringContaining("Disponible: 0, hay 5 reservadas para pedidos"),
      }),
    );
  });

  it("con disponible alcanza: lo agrega aunque haya reservas", () => {
    mocks.producto = { ...base, Stock: 10, CantidadReservada: 3, Disponible: 7 };
    montar();

    expect(mocks.addItem).toHaveBeenCalledTimes(1);
  });

  it("sin reservas y sin stock mantiene el mensaje de siempre (R9)", () => {
    mocks.producto = { ...base, Stock: 0 };
    montar();

    expect(mocks.addItem).not.toHaveBeenCalled();
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("(Stock actual: 0)"),
      }),
    );
  });

  it("con stock negativo permitido agrega igual aunque el disponible sea 0", () => {
    mocks.producto = {
      ...base,
      PermiteStockNegativo: true,
      Stock: 5,
      CantidadReservada: 5,
      Disponible: 0,
    };
    montar();

    expect(mocks.addItem).toHaveBeenCalledTimes(1);
  });
});
