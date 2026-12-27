/**
 * Tarjeta del catálogo de la tienda (SPEC-PROV-004, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TarjetaCatalogo, formatearPrecio, type ItemTarjetaCatalogo } from "./TarjetaCatalogo";

const item = (extra: Partial<ItemTarjetaCatalogo> = {}): ItemTarjetaCatalogo => ({
  publicacionId: 1,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  descripcion: "Coca-Cola 500 ml",
  foto: null,
  marca: "Coca-Cola",
  unidadVenta: { nombre: "Caja", unidades: 12 },
  cantidadMinima: 1,
  multiploVenta: 1,
  precio: 14400,
  precioPorUnidad: 1200,
  precioSinIva: null,
  stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  ...extra,
});

describe("TarjetaCatalogo", () => {
  it("muestra 'Caja x 12', el precio de la caja y el de la unidad", () => {
    render(<TarjetaCatalogo item={item()} />);
    expect(screen.getByText("Caja x 12")).toBeInTheDocument();
    expect(screen.getByText("$14.400 la caja")).toBeInTheDocument();
    expect(screen.getByText("($1.200 por unidad)")).toBeInTheDocument();
    expect(screen.getByText("Coca-Cola 500 ml")).toBeInTheDocument();
    expect(screen.getByText(/Distribuidora Norte/)).toBeInTheDocument();
  });

  it("con una sola unidad muestra solo el nombre y no el precio por unidad", () => {
    render(
      <TarjetaCatalogo
        item={item({ unidadVenta: { nombre: "Unidad", unidades: 1 }, precio: 1200, precioPorUnidad: 1200 })}
      />,
    );
    expect(screen.getByText("Unidad")).toBeInTheDocument();
    expect(screen.getByText("$1.200 la unidad")).toBeInTheDocument();
    expect(screen.queryByText(/por unidad/)).toBeNull();
  });

  it("'Sin IVA' solo aparece si viene el precio", () => {
    const { rerender } = render(<TarjetaCatalogo item={item()} />);
    expect(screen.queryByText(/Sin IVA/)).toBeNull();
    rerender(<TarjetaCatalogo item={item({ precioSinIva: 11900.83 })} />);
    expect(screen.getByText("Sin IVA: $11.900,83")).toBeInTheDocument();
  });

  it("muestra el mínimo y el múltiplo solo si son mayores que 1", () => {
    const { rerender } = render(<TarjetaCatalogo item={item()} />);
    expect(screen.queryByText(/Mínimo/)).toBeNull();
    expect(screen.queryByText(/De a/)).toBeNull();
    rerender(<TarjetaCatalogo item={item({ cantidadMinima: 2, multiploVenta: 2 })} />);
    expect(screen.getByText("Mínimo 2 cajas · De a 2")).toBeInTheDocument();
    rerender(<TarjetaCatalogo item={item({ multiploVenta: 3 })} />);
    expect(screen.getByText("De a 3")).toBeInTheDocument();
  });

  it("muestra el stock con el color de su tipo", () => {
    const { rerender } = render(<TarjetaCatalogo item={item()} />);
    expect(screen.getByTestId("stock-catalogo")).toHaveTextContent("Disponible");
    expect(screen.getByTestId("stock-catalogo").className).toContain("emerald");
    rerender(<TarjetaCatalogo item={item({ stock: { tipo: "POCAS", texto: "Pocas unidades" } })} />);
    expect(screen.getByTestId("stock-catalogo")).toHaveTextContent("Pocas unidades");
    expect(screen.getByTestId("stock-catalogo").className).toContain("amber");
    rerender(<TarjetaCatalogo item={item({ stock: { tipo: "SIN_STOCK", texto: "Sin stock" } })} />);
    expect(screen.getByTestId("stock-catalogo").className).toContain("rose");
  });

  it("con foto la muestra; sin foto, un ícono", () => {
    const { rerender } = render(<TarjetaCatalogo item={item()} />);
    expect(screen.getByRole("img", { name: "Sin foto" })).toBeInTheDocument();
    rerender(<TarjetaCatalogo item={item({ foto: "https://x.test/coca.jpg" })} />);
    expect(screen.getByRole("img", { name: "Coca-Cola 500 ml" })).toHaveAttribute(
      "src",
      "https://x.test/coca.jpg",
    );
  });

  it("puede ocultar el proveedor y no tiene botón de pedido", () => {
    render(<TarjetaCatalogo item={item()} mostrarProveedor={false} />);
    expect(screen.queryByText(/Distribuidora Norte/)).toBeNull();
    expect(screen.getByText("Coca-Cola")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("TarjetaCatalogo: cantidad y 'Agregar' (SPEC-PROV-005, D3, D4)", () => {
  const cantidad = () => screen.getByRole("spinbutton") as HTMLInputElement;

  it("sin 'onAgregar' no hay cantidad ni botón (la vista previa del proveedor)", () => {
    render(<TarjetaCatalogo item={item()} />);
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("button", { name: /agregar/i })).toBeNull();
  });

  it("agrega la cantidad elegida; arranca en 1", () => {
    const onAgregar = vi.fn();
    render(<TarjetaCatalogo item={item()} onAgregar={onAgregar} />);
    expect(cantidad().value).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Coca-Cola 500 ml: una más" }));
    fireEvent.click(screen.getByRole("button", { name: /agregar coca-cola 500 ml al carrito/i }));
    expect(onAgregar).toHaveBeenCalledWith(2);
  });

  it("arranca en el mínimo y se mueve de a múltiplo", () => {
    const onAgregar = vi.fn();
    render(<TarjetaCatalogo item={item({ cantidadMinima: 12, multiploVenta: 6 })} onAgregar={onAgregar} />);
    expect(cantidad().value).toBe("12");
    // No baja del mínimo
    expect(screen.getByRole("button", { name: "Coca-Cola 500 ml: una menos" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Coca-Cola 500 ml: una más" }));
    expect(cantidad().value).toBe("18");
    fireEvent.click(screen.getByRole("button", { name: /agregar/i }));
    expect(onAgregar).toHaveBeenCalledWith(18);
  });

  it("el mínimo se ajusta al múltiplo cuando no coinciden", () => {
    render(<TarjetaCatalogo item={item({ cantidadMinima: 5, multiploVenta: 4 })} onAgregar={vi.fn()} />);
    expect(cantidad().value).toBe("8");
  });

  it("una cantidad escrita que no es de a múltiplo no se puede agregar y explica por qué", () => {
    const onAgregar = vi.fn();
    render(<TarjetaCatalogo item={item({ multiploVenta: 6 })} onAgregar={onAgregar} />);
    fireEvent.change(cantidad(), { target: { value: "7" } });
    expect(screen.getByRole("button", { name: /agregar/i })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Tiene que ser de a 6");
    expect(onAgregar).not.toHaveBeenCalled();
  });

  it("una cantidad escrita por debajo del mínimo no se puede agregar", () => {
    render(<TarjetaCatalogo item={item({ cantidadMinima: 10 })} onAgregar={vi.fn()} />);
    fireEvent.change(cantidad(), { target: { value: "3" } });
    expect(screen.getByRole("button", { name: /agregar/i })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("El mínimo es de 10");
  });

  it("muestra cuánto hay ya en el carrito", () => {
    const { rerender } = render(<TarjetaCatalogo item={item()} onAgregar={vi.fn()} />);
    expect(screen.queryByTestId("en-carrito")).toBeNull();
    rerender(<TarjetaCatalogo item={item()} onAgregar={vi.fn()} enCarrito={4} />);
    expect(screen.getByTestId("en-carrito")).toHaveTextContent("En tu carrito: 4");
  });
});

describe("TarjetaCatalogo: promociones (SPEC-PROV-013, D12)", () => {
  const promocion = {
    nombre: "Semana de la galletita",
    precio: 8000,
    porcentaje: 20,
    fechaHasta: "2026-12-13",
    maximoPorPedido: 10,
  };

  it("lista tachada y precio con promoción, los dos con nombre para el lector de pantalla", () => {
    render(<TarjetaCatalogo item={item({ precio: 10000, promocion })} />);
    const tachado = screen.getByText("$10.000");
    expect(tachado.tagName).toBe("DEL");
    expect(tachado.parentElement).toHaveTextContent("Precio de lista: $10.000");
    expect(screen.getByText(/\$8\.000 la caja/)).toHaveTextContent("Precio con promoción: $8.000 la caja");
    expect(screen.getByTestId("marca-promo")).toHaveTextContent("Promo -20 %");
    expect(screen.getByTestId("vigencia-promo")).toHaveTextContent("Hasta el 13/12 · Máx. 10 por pedido");
  });

  it("el precio por unidad y sin IVA son los del precio con promoción", () => {
    render(
      <TarjetaCatalogo item={item({ precio: 14400, precioSinIva: 11900.83, alicuotaIva: 21, promocion: { ...promocion, precio: 12100 } })} />,
    );
    expect(screen.getByText("($1.008,33 por unidad)")).toBeInTheDocument();
    expect(screen.getByText("Sin IVA: $10.000")).toBeInTheDocument();
  });

  it("con precio especial y sin tope: 'Promo' y solo la fecha", () => {
    render(<TarjetaCatalogo item={item({ promocion: { ...promocion, porcentaje: null, maximoPorPedido: null } })} />);
    expect(screen.getByTestId("marca-promo").textContent).toBe("Promo");
    expect(screen.getByTestId("vigencia-promo").textContent).toBe("Hasta el 13/12");
  });

  it("'Llevando 6: -10 %' por cada promoción por cantidad", () => {
    render(
      <TarjetaCatalogo item={item({ promoCantidad: [{ cantidad: 6, porcentaje: 10 }, { cantidad: 12, porcentaje: 12.5 }] })} />,
    );
    expect(screen.getAllByTestId("promo-cantidad").map((p) => p.textContent)).toEqual([
      "Llevando 6: -10 %",
      "Llevando 12: -12,5 %",
    ]);
  });

  it("sin promoción no cambia nada", () => {
    const { container } = render(<TarjetaCatalogo item={item({ promocion: null, promoCantidad: [] })} />);
    expect(container.querySelector("del")).toBeNull();
    expect(screen.queryByTestId("marca-promo")).toBeNull();
    expect(screen.queryByTestId("vigencia-promo")).toBeNull();
    expect(screen.getByText("$14.400 la caja")).toBeInTheDocument();
  });
});

describe("formatearPrecio", () => {
  it("sin decimales si es entero, con dos si no", () => {
    expect(formatearPrecio(14400)).toBe("$14.400");
    expect(formatearPrecio(1200.5)).toBe("$1.200,50");
  });
});
