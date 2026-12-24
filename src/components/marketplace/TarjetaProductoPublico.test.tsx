/**
 * Tarjeta de un producto de un proveedor sin vínculo (SPEC-PROV-011, D12, R3).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TarjetaProductoPublico } from "./TarjetaProductoPublico";
import type { ItemGeneralNoClienteDto } from "./useCatalogoGeneral";

const item = (extra: Partial<ItemGeneralNoClienteDto> = {}): ItemGeneralNoClienteDto => ({
  relacion: "NO_CLIENTE",
  publicacionId: 9,
  proveedor: { id: 300, nombre: "Mayorista Centro" },
  descripcion: "Yerba 1 kg",
  descripcionLarga: null,
  foto: null,
  marca: "Taragüí",
  rubro: "Almacén",
  categoria: { id: 2, nombre: "Almacén" },
  unidadVenta: { nombre: "Caja", unidades: 10 },
  stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  ...extra,
});

describe("TarjetaProductoPublico", () => {
  it("sin precio de referencia dice 'Precio no disponible', no muestra importes y conserva la acción", () => {
    render(<TarjetaProductoPublico item={item()} />);
    expect(screen.getByText("Precio no disponible")).toBeInTheDocument();
    expect(screen.getByLabelText(/Solicitar ser cliente/)).toBeInTheDocument();
    expect(screen.queryByTestId("precio-referencia")).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("con precio de referencia lo rotula como referencia", () => {
    render(<TarjetaProductoPublico item={item({ precioReferencia: 14400 })} />);
    const bloque = screen.getByTestId("precio-referencia");
    expect(bloque).toHaveTextContent("Precio de referencia");
    expect(bloque).toHaveTextContent("14.400");
    expect(screen.queryByText("Precio no disponible")).not.toBeInTheDocument();
  });

  it("muestra Disponible o Sin stock, sin cantidades", () => {
    const { rerender } = render(<TarjetaProductoPublico item={item()} />);
    expect(screen.getByTestId("stock-producto-publico")).toHaveTextContent("Disponible");
    rerender(<TarjetaProductoPublico item={item({ stock: { tipo: "SIN_STOCK", texto: "Sin stock" } })} />);
    expect(screen.getByTestId("stock-producto-publico")).toHaveTextContent("Sin stock");
  });

  it("no tiene botón de carrito ni cantidad; 'Solicitar ser cliente' lleva al proveedor", () => {
    render(<TarjetaProductoPublico item={item()} />);
    expect(screen.queryByRole("button", { name: /agregar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /carrito/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /solicitar ser cliente/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/300",
    );
  });
});
