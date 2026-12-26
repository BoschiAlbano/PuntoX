/**
 * Tarjeta de un producto de un proveedor sin vínculo (SPEC-PROV-011, D12, R3).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
  it("con precios ocultos pide ser cliente, sin mostrar importes", () => {
    render(<TarjetaProductoPublico item={item({ motivoSinReferencia: "OCULTOS" })} />);
    expect(screen.getByText("Pedí ser cliente para ver precios")).toBeInTheDocument();
    expect(screen.queryByText("Precio no disponible")).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("sin precio cargado dice 'Precio no disponible', no muestra importes y conserva la acción", () => {
    render(<TarjetaProductoPublico item={item({ motivoSinReferencia: "NO_CARGADO" })} />);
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
      "/compras/marketplace/proveedores/300?desde=catalogo",
    );
  });

  it("en la página del proveedor abre la solicitud en vez de navegar", () => {
    const onSolicitar = vi.fn();
    render(<TarjetaProductoPublico item={item()} onSolicitar={onSolicitar} />);
    const boton = screen.getByRole("button", { name: /solicitar ser cliente/i });
    expect(boton).not.toHaveAttribute("href");
    fireEvent.click(boton);
    expect(onSolicitar).toHaveBeenCalledTimes(1);
  });

  it("con `onSolicitar` null no ofrece solicitar", () => {
    render(<TarjetaProductoPublico item={item()} onSolicitar={null} />);
    expect(screen.queryByRole("button", { name: /solicitar ser cliente/i })).not.toBeInTheDocument();
  });
});
