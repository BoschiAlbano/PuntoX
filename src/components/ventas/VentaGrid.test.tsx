/**
 * Tests para VentaGrid
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import VentaGrid from "./VentaGrid";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
  };
});

// Mock parcial: íconos reales salvo Trash2, que se identifica por testid.
vi.mock("lucide-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lucide-react")>()),
  Trash2: () => <div data-testid="trash-icon" />,
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

describe("VentaGrid", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra el estado vacío (sin tabla) cuando no hay items", () => {
    renderWithProviders(
      <VentaGrid items={[]} onUpdateQuantity={vi.fn()} onRemoveItem={vi.fn()} />
    );
    expect(screen.getByText("Sin productos")).toBeInTheDocument();
    expect(
      screen.getByText("Escanea o busca un producto para comenzar")
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Detalle de venta")).toBeNull();
  });

  it("renderiza items con datos correctos", () => {
    const mockItems = [
      {
        Id: 1,
        Codigo: "12345",
        Descripcion: "Producto Test",
        cantidad: 2,
        precio: 100,
        subtotal: 200,
        TipoVenta: "UNIDAD",
        DescuentaStock: false,
        PermiteStockNegativo: false,
        Stock: 10,
      },
    ];

    renderWithProviders(
      <VentaGrid
        items={mockItems}
        onUpdateQuantity={vi.fn()}
        onRemoveItem={vi.fn()}
      />
    );

    // Hay una lista mobile y una tabla desktop; se verifica la tabla.
    const tabla = within(screen.getByLabelText("Detalle de venta"));
    expect(tabla.getByText("Producto Test")).toBeInTheDocument();
    expect(tabla.getByText("012345")).toBeInTheDocument();
  });

  it("muestra columnas de la tabla cuando hay items", () => {
    renderWithProviders(
      <VentaGrid
        items={[
          {
            Id: 1,
            Codigo: "1",
            Descripcion: "X",
            cantidad: 1,
            precio: 10,
            subtotal: 10,
            TipoVenta: "UNIDAD",
            DescuentaStock: false,
            PermiteStockNegativo: false,
            Stock: 10,
          },
        ] as any}
        onUpdateQuantity={vi.fn()}
        onRemoveItem={vi.fn()}
      />
    );
    const tabla = within(screen.getByLabelText("Detalle de venta"));
    for (const col of ["CÓDIGO", "DESCRIPCIÓN", "CANT.", "PRECIO", "DTO %", "SUBTOTAL"]) {
      expect(tabla.getByText(col)).toBeInTheDocument();
    }
  });
});

// SPEC-PROV-005 D2: el POS controla contra el disponible (stock - reservado)
describe("VentaGrid: disponible y reservas", () => {
  const itemBase = {
    Id: 1,
    Codigo: "1",
    Descripcion: "Yerba",
    cantidad: 8,
    precio: 10,
    subtotal: 80,
    TipoVenta: "UNIDAD",
    DescuentaStock: true,
    PermiteStockNegativo: false,
  };

  it("con reservas avisa que no alcanza el disponible, no el stock físico", () => {
    renderWithProviders(
      <VentaGrid
        items={[{ ...itemBase, Stock: 10, CantidadReservada: 5, Disponible: 5 }] as any}
        onUpdateQuantity={vi.fn()}
        onRemoveItem={vi.fn()}
      />,
    );
    const tabla = within(screen.getByLabelText("Detalle de venta"));
    expect(tabla.getAllByTitle("Sin stock suficiente (disponible: 5)").length).toBeGreaterThan(0);
  });

  it("sin reservas (sin Disponible) usa el stock como siempre (R9)", () => {
    renderWithProviders(
      <VentaGrid
        items={[{ ...itemBase, Stock: 10 }] as any}
        onUpdateQuantity={vi.fn()}
        onRemoveItem={vi.fn()}
      />,
    );
    const tabla = within(screen.getByLabelText("Detalle de venta"));
    expect(tabla.queryByTitle(/Sin stock suficiente/)).toBeNull();
    expect(tabla.getByText("Stock: 10")).toBeInTheDocument();
  });

  it.each([
    [0.645, 1, "Sin stock suficiente (disponible: 0,645)"],
    [9.645, 9.645, "Último stock disponible (9,645)"],
  ])("el aviso de %s muestra la cantidad con coma (SPEC-STOCK-002 D6)", (Disponible, cantidad, aviso) => {
    renderWithProviders(
      <VentaGrid
        items={[{ ...itemBase, cantidad, Stock: 10, Disponible }] as any}
        onUpdateQuantity={vi.fn()}
        onRemoveItem={vi.fn()}
      />,
    );
    const tabla = within(screen.getByLabelText("Detalle de venta"));
    expect(tabla.getAllByTitle(aviso).length).toBeGreaterThan(0);
  });
});

// SPEC-PROV-013 D8: dos renglones del mismo artículo de un pedido con promoción
describe("VentaGrid: pedido con promoción", () => {
  const base = {
    ArticuloId: 11, Codigo: "101", Descripcion: "Coca", TipoVenta: "UNIDAD",
    DescuentaStock: false, PermiteStockNegativo: false, Stock: 10,
  };
  const promo = { ...base, Id: -1, cantidad: 10, precio: 800, subtotal: 8000, precioOverride: 800, precioPedido: 800, promocionPedido: "Verano" };
  const comun = { ...base, Id: 11, cantidad: 2, precio: 1000, subtotal: 2000, precioOverride: 1000, precioPedido: 1000 };
  const montar = (items: any[], extra: Record<string, any> = {}) => {
    renderWithProviders(
      <VentaGrid {...({ items, onUpdateQuantity: vi.fn(), onRemoveItem: vi.fn(), cantidadesPedidas: { [-1]: 10, 11: 2 }, ...extra } as any)} />,
    );
    return within(screen.getByLabelText("Detalle de venta"));
  };

  it("marca solo el renglón de la promoción, con lo pedido en cada uno y sin el botón de promo", () => {
    const tabla = montar([promo, comun]);
    expect(tabla.getAllByText("Precio del pedido (promo)")).toHaveLength(1);
    expect(tabla.getByText("pedido: 10")).toBeInTheDocument();
    expect(tabla.getByText("pedido: 2")).toBeInTheDocument();
    expect(tabla.queryByTitle(/promo automática/i)).toBeNull();
  });

  it("si la caja cambia el precio, la marca se va", () => {
    const tabla = montar([{ ...promo, precio: 700 }]);
    expect(tabla.queryByText("Precio del pedido (promo)")).toBeNull();
  });

  it("las acciones llevan el Id del renglón tocado", () => {
    const onUpdateQuantity = vi.fn();
    const onRemoveItem = vi.fn();
    const tabla = montar([promo, comun], { onUpdateQuantity, onRemoveItem });
    fireEvent.click(tabla.getAllByLabelText("Aumentar cantidad")[0]);
    fireEvent.click(tabla.getAllByLabelText("Eliminar Coca")[1]);
    expect(onUpdateQuantity).toHaveBeenCalledWith(-1, 11);
    expect(onRemoveItem).toHaveBeenCalledWith(11);
  });

  it("lo agregado del mismo artículo dice 'Agregado' y conserva el botón de promo", () => {
    const agregado = { ...base, Id: 11, cantidad: 1, precio: 1000, subtotal: 1000 };
    const tabla = montar([promo, agregado], { cantidadesPedidas: { [-1]: 10 } });
    expect(tabla.getByText("Agregado")).toBeInTheDocument();
    expect(tabla.getAllByTitle(/promo automática/i)).toHaveLength(1);
  });

  it("un renglón de pedido sin promoción conserva el botón, como siempre", () => {
    const tabla = montar([{ ...comun, precioPedido: undefined }]);
    expect(tabla.getAllByTitle(/promo automática/i)).toHaveLength(1);
  });
});
