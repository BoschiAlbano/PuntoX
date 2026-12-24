/**
 * VentasScreen: al agregar un artículo se controla contra el disponible
 * (stock - reservado por pedidos, SPEC-PROV-005 D2). Sin reservas, igual que antes (R9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ addItem: vi.fn(), addToast: vi.fn(), updateItemQuantity: vi.fn(), producto: {} as any, items: [] as any[] }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
vi.mock("@/store/ventaStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/ventaStore")>()),
  useVentaStore: Object.assign(vi.fn(() => ({
    items: mocks.items,
    cliente: { Id: 0, Nombre: "Consumidor Final" },
    tipoComprobante: 2,
    listaPrecios: 1,
    descuentoPorcentaje: 0,
    addItem: mocks.addItem,
    updateItemQuantity: mocks.updateItemQuantity,
    removeItem: vi.fn(),
    setCliente: vi.fn(),
    setTipoComprobante: vi.fn(),
    setListaPrecios: vi.fn(),
    setDescuentoPorcentaje: vi.fn(),
    clearVenta: vi.fn(),
  })), { getState: () => ({ items: mocks.items }) }),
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
vi.mock("./VentaGrid", () => ({
  default: ({ onUpdateQuantity }: any) => (
    <button type="button" data-testid="venta-grid" onClick={() => onUpdateQuantity(10, 0.2)}>
      editar-renglon
    </button>
  ),
}));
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

describe("VentasScreen: aviso con 3 decimales (SPEC-STOCK-002 D6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [{ Stock: 0.355 }, "(Stock actual: 0,355)"],
    [{ Stock: 1, CantidadReservada: 0.645, Disponible: 0.355 }, "Disponible: 0,355, hay 0,645 reservadas"],
  ])("muestra las cantidades con coma: %o", (cantidades, texto) => {
    mocks.producto = { ...base, ...cantidades };
    montar(); // confirma 1, que no alcanza

    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining(texto) }),
    );
  });
});

describe("VentasScreen: con el disponible justo la suma no se pasa por coma flotante (SPEC-STOCK-002 R3)", () => {
  const renglon = (Id: number, cantidad: number, disponible: number) => ({
    ...base,
    Id,
    Stock: disponible,
    cantidad,
    subtotal: 0,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  });
  afterEach(() => {
    mocks.items = [];
    vi.unstubAllGlobals();
  });

  // 0,1 + 1,3 + 1 da 2,4000000000000004
  it.each([
    [2.4, 1],
    [2.399, 0],
  ])("agregar 1 con 0,1 y 1,3 en el carrito y %s en stock: %s altas", (stock, altas) => {
    mocks.items = [renglon(10, 0.1, stock), renglon(11, 1.3, stock)];
    mocks.producto = { ...base, Stock: stock };
    montar();
    expect(mocks.addItem).toHaveBeenCalledTimes(altas);
  });

  // 0,2 + 0,1 da 0,30000000000000004
  it.each([
    [0.3, 1],
    [0.299, 0],
  ])("editar un renglón a 0,2 con otro de 0,1 y %s en stock: %s cambios", (stock, cambios) => {
    mocks.items = [renglon(10, 0.05, stock), renglon(11, 0.1, stock)];
    mocks.producto = { ...base, Stock: 0 };
    montar();
    // El carrito tapado por la búsqueda se sigue pudiendo editar
    fireEvent.click(screen.getAllByText("editar-renglon")[0]);
    expect(mocks.updateItemQuantity).toHaveBeenCalledTimes(cambios);
  });
});
