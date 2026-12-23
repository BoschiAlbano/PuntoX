/**
 * Tarjeta del POS: muestra el disponible y "(N reservadas)" si hay reservas
 * (SPEC-PROV-005 D2); sin reservas se ve igual que siempre (R9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/store/ventaStore", () => ({
  useVentaStore: () => ({ listaPrecios: 1 }),
}));

import { VentaProductoCard } from "./VentaProductoCard";

const base = {
  Id: 1,
  Codigo: 10,
  Descripcion: "Yerba 1kg",
  PrecioCosto: 100,
  PreciosLista: [],
  StockMinimo: 0,
} as any;

describe("VentaProductoCard: stock y reservas", () => {
  it("sin reservas muestra 'Stock: N' como siempre", () => {
    render(<VentaProductoCard item={{ ...base, Stock: 10 }} onAdd={vi.fn()} />);
    expect(screen.getByText("Stock: 10")).toBeInTheDocument();
    expect(screen.queryByText(/reservada/)).not.toBeInTheDocument();
  });

  it("con CantidadReservada en 0 y Disponible igual al stock se ve igual (R9)", () => {
    render(
      <VentaProductoCard
        item={{ ...base, Stock: 10, CantidadReservada: 0, Disponible: 10 }}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.getByText("Stock: 10")).toBeInTheDocument();
  });

  it("con reservas muestra el disponible y '(N reservadas)'", () => {
    render(
      <VentaProductoCard
        item={{ ...base, Stock: 10, CantidadReservada: 3, Disponible: 7 }}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.getByText("Disponible: 7 (3 reservadas)")).toBeInTheDocument();
  });

  it("una sola reservada va en singular", () => {
    render(
      <VentaProductoCard
        item={{ ...base, Stock: 5, CantidadReservada: 1, Disponible: 4 }}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.getByText("Disponible: 4 (1 reservada)")).toBeInTheDocument();
  });

  it("todo reservado marca el disponible en 0 con el estilo de sin stock", () => {
    render(
      <VentaProductoCard
        item={{ ...base, Stock: 5, CantidadReservada: 5, Disponible: 0 }}
        onAdd={vi.fn()}
      />,
    );
    const badge = screen.getByText("Disponible: 0 (5 reservadas)");
    expect(badge.className).toContain("text-red-600");
  });

  it("al hacer clic agrega el artículo", () => {
    const onAdd = vi.fn();
    const item = { ...base, Stock: 10 };
    render(<VentaProductoCard item={item} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onAdd).toHaveBeenCalledWith(item);
  });
});

describe("VentaProductoCard: cantidades a 3 decimales (SPEC-STOCK-002 D6)", () => {
  it.each([
    [9.645, "Stock: 9,645"],
    [9.5, "Stock: 9,5"],
    [12, "Stock: 12"],
  ])("muestra %s como '%s'", (Stock, texto) => {
    render(<VentaProductoCard item={{ ...base, Stock }} onAdd={vi.fn()} />);
    expect(screen.getByText(texto)).toBeInTheDocument();
  });

  it("el disponible con reservas también lleva coma", () => {
    render(
      <VentaProductoCard
        item={{ ...base, Stock: 1, CantidadReservada: 0.355, Disponible: 0.645 }}
        onAdd={vi.fn()}
      />,
    );
    expect(screen.getByText("Disponible: 0,645 (0,355 reservadas)")).toBeInTheDocument();
  });
});
