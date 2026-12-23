/**
 * Redondeo del carrito (SPEC-VENT-002, R7 y A13): cantidad a 3 decimales y
 * subtotal del renglón a centavos en todas las acciones.
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach } from "vitest";
import { calcularPrecio, useVentaStore } from "./ventaStore";

/** Artículo por peso: $1.234,55 el kilo (lista 1) y $999,99 (lista 2). */
const queso = {
  Id: 1,
  Descripcion: "Queso",
  TipoVenta: "PESO",
  PrecioCosto: 500,
  PreciosLista: [
    { ListaPrecioId: 1, PrecioFinal: 1234.55 },
    { ListaPrecioId: 2, PrecioFinal: 999.99 },
  ],
} as any;

const conPromo = {
  ...queso,
  PromocionesCantidad: [{ EstaActiva: true, Cantidad: 0.3, DescuentoPorcentaje: 10 }],
} as any;

const store = () => useVentaStore.getState();
const renglon = () => store().items[0];

describe("ventaStore: redondeo", () => {
  beforeEach(() => {
    localStorage.clear();
    store().clearVenta();
    store().setListaPrecios(1);
  });

  it("A13: sumar 0,1 kg y 0,2 kg del mismo artículo da 0,3 kg", () => {
    store().addItem(queso, 0.1, 1);
    store().addItem(queso, 0.2, 1);

    expect(store().items).toHaveLength(1);
    expect(renglon().cantidad).toBe(0.3);
    expect(renglon().subtotal).toBe(370.37); // 370,365
  });

  it("0,333 kg a $1.234,55 da $411,11", () => {
    store().addItem(queso, 0.333, 1);

    expect(renglon().precio).toBe(1234.55);
    expect(renglon().subtotal).toBe(411.11);
  });

  it("redondea la cantidad a 3 decimales al agregar", () => {
    store().addItem(queso, 0.33349, 1);

    expect(renglon().cantidad).toBe(0.333);
    expect(renglon().subtotal).toBe(411.11);
  });

  it("la promo por cantidad se evalúa con la cantidad redondeada", () => {
    store().addItem(conPromo, 0.1, 1);
    store().addItem(conPromo, 0.2, 1);

    expect(renglon().esPromo).toBe(true);
    expect(renglon().precio).toBe(1111.1);
    expect(renglon().subtotal).toBe(333.33);
  });

  it("precio fijado: renglón nuevo, suma al mismo y línea aparte", () => {
    store().addItem(queso, 0.333, 1, 1234.55);
    expect(renglon().subtotal).toBe(411.11);

    store().addItem(queso, 0.1, 1, 1234.55);
    expect(renglon().cantidad).toBe(0.433);
    expect(renglon().subtotal).toBe(534.56); // 534,56015

    store().addItem(queso, 0.33349, 1, 999.99);
    expect(store().items[1].cantidad).toBe(0.333);
    expect(store().items[1].precio).toBe(999.99);
    expect(store().items[1].subtotal).toBe(333); // 332,99667
  });

  it("sin unificar renglones también redondea", () => {
    store().addItem(queso, 0.333, 1);
    store().addItem(queso, 0.333, 1, undefined, "normal", false);

    expect(store().items[1].subtotal).toBe(411.11);
  });

  it("updateItemQuantity, con y sin precio fijado", () => {
    store().addItem(queso, 1, 1);
    store().updateItemQuantity(1, 0.33349);
    expect(renglon().cantidad).toBe(0.333);
    expect(renglon().subtotal).toBe(411.11);

    useVentaStore.setState({ items: [{ ...renglon(), precioOverride: 999.99, precio: 999.99 }] });
    store().updateItemQuantity(1, 0.33349);
    expect(renglon().cantidad).toBe(0.333);
    expect(renglon().subtotal).toBe(333);
  });

  it("updateItemQuantity acepta 0 y los valores parciales de la grilla", () => {
    store().addItem(queso, 1, 1);

    store().updateItemQuantity(1, 0);
    expect(renglon().cantidad).toBe(0);
    expect(renglon().subtotal).toBe(0);

    store().updateItemQuantity(1, 0.3);
    expect(renglon().cantidad).toBe(0.3);
    expect(renglon().subtotal).toBe(370.37);
  });

  it("updateItemDiscount", () => {
    store().addItem(queso, 0.333, 1);
    store().updateItemDiscount(1, 10);

    expect(renglon().precio).toBe(1111.1);
    expect(renglon().subtotal).toBe(370); // 369,9963
  });

  it("toggleItemPromo al desactivar y al volver a activar", () => {
    store().addItem(conPromo, 0.333, 1);

    store().toggleItemPromo(1, false);
    expect(renglon().precio).toBe(1234.55);
    expect(renglon().subtotal).toBe(411.11);

    store().toggleItemPromo(1, true);
    expect(renglon().precio).toBe(1111.1);
    expect(renglon().subtotal).toBe(370);
  });

  it("updateItemsListaPrecios", () => {
    store().addItem(queso, 0.333, 1);
    store().updateItemsListaPrecios([1], 2);

    expect(renglon().precio).toBe(999.99);
    expect(renglon().subtotal).toBe(333);
  });

  it("applyDiscountToItems", () => {
    store().addItem(queso, 0.333, 1);
    store().applyDiscountToItems([1], 10);

    expect(renglon().precio).toBe(1111.1);
    expect(renglon().subtotal).toBe(370);
  });

  it("con cantidades enteras y precios de 2 decimales los totales no cambian", () => {
    store().addItem(queso, 3, 1);
    expect(renglon().cantidad).toBe(3);
    expect(renglon().subtotal).toBe(3703.65);

    store().updateItemQuantity(1, 7);
    expect(renglon().subtotal).toBe(8641.85);
  });

  it("calcularPrecio devuelve el unitario con lista y promo", () => {
    expect(calcularPrecio(conPromo, 0.2, 2)).toEqual({
      precioFinal: 999.99,
      esPromo: false,
      porcentajeDescuentoAplicado: 0,
    });
    expect(calcularPrecio(conPromo, 0.3, 1)).toEqual({
      precioFinal: 1111.1,
      esPromo: true,
      porcentajeDescuentoAplicado: 10,
    });
  });
});
