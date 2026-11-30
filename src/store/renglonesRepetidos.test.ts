/**
 * Un mismo producto puede quedar en dos renglones (sin "unificar renglones" o
 * con precio especial). El renglón tiene su propio Id; el artículo real se
 * guarda en ArticuloId, que es el que se envía al guardar.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { useVentaStore } from "./ventaStore";
import { useCompraStore } from "./useCompraStore";

const producto = {
  Id: 7,
  Descripcion: "Yerba",
  PrecioCosto: 100,
  PreciosLista: [],
  PromocionesCantidad: [],
} as any;

describe("renglones repetidos", () => {
  beforeEach(() => {
    useVentaStore.getState().clearVenta();
    useCompraStore.getState().clearCompra();
  });

  it("venta: otro precio agrega un renglón con el mismo artículo", () => {
    const { addItem } = useVentaStore.getState();
    addItem(producto, 1, null);
    addItem(producto, 1, null, 80, "alternativo");
    const items = useVentaStore.getState().items;
    expect(items).toHaveLength(2);
    expect(items[0].Id).not.toBe(items[1].Id);
    expect(items.map((i) => i.ArticuloId)).toEqual([7, 7]);
  });

  it("compra sin unificar: dos renglones, un solo artículo", () => {
    const { addItem } = useCompraStore.getState();
    addItem(producto, 1, 100, false);
    addItem(producto, 2, 100, false);
    const items = useCompraStore.getState().items;
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.ArticuloId)).toEqual([7, 7]);
  });
});
