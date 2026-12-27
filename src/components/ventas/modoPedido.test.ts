/**
 * Pedido con dos renglones del mismo artículo en el carrito (SPEC-PROV-013 PD8, D8, D9).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from "vitest";
import { useVentaStore } from "@/store/ventaStore";
import {
  armarClienteDePedido,
  armarItemsDePedido,
  armarPedidoEnVenta,
  type DatosParaVentaPos,
} from "./modoPedido";

/** Lista del cliente a $1.000 y promoción por cantidad del POS: 10 % desde 6. */
const coca = {
  Id: 11,
  Codigo: 101,
  CodigoBarra: "779",
  Descripcion: "Coca",
  DescuentaStock: true,
  PermiteStockNegativo: false,
  Stock: 20,
  CantidadReservada: 15,
  Disponible: 5,
  PrecioCosto: 500,
  PreciosLista: [{ ListaPrecioId: 2, PrecioFinal: 1000 }],
  PromocionesCantidad: [{ Cantidad: 6, DescuentoPorcentaje: 10, EstaActiva: true }],
} as any;

const renglon = (cantidad: number, precio: number, promocion?: { nombre: string }) => ({
  articuloId: 11,
  codigo: 101,
  descripcion: "Coca",
  unidad: "Unidad",
  cantidadPedida: cantidad,
  cantidadReservada: cantidad,
  precioUnitario: precio,
  subtotal: cantidad * precio,
  descuentaStock: true,
  ...(promocion && { promocion }),
});
const enPromo = renglon(10, 800, { nombre: "Verano" });
const comun = renglon(2, 1000);

function datos(renglones: DatosParaVentaPos["renglones"]): DatosParaVentaPos {
  return {
    pedido: {
      id: 7, numero: 7, numeroTexto: "PED-000007", estado: "PENDIENTE", facturable: true,
      condicionPago: "CTA_CTE", formaEntrega: "RETIRO", origen: "MARKETPLACE", total: 10_000,
    },
    cliente: {
      id: 40, nombre: "Don Pepe", listaPrecio: { id: 2, nombre: "Mayorista" },
      activarCtaCte: true, diasPlazoPago: null,
    },
    deposito: { id: 3, nombre: "Central" },
    tienda: null,
    renglones,
  };
}

function cargar(renglones: DatosParaVentaPos["renglones"]) {
  const d = datos(renglones);
  useVentaStore.getState().cargarPedido({
    pedido: armarPedidoEnVenta(d, "pedido"),
    cliente: armarClienteDePedido(d),
    items: armarItemsDePedido(d, [coca]),
  });
}

const store = () => useVentaStore.getState();
const resumen = () => store().items.map((i) => [i.ArticuloId, i.cantidad, i.precio, i.subtotal]);
const agregar = (cantidad: number) => store().addItem(coca, cantidad, store().listaPrecios);

describe("pedido con 10 en promoción y 2 a precio de lista", () => {
  beforeEach(() => {
    localStorage.clear();
    store().clearVenta();
    cargar([enPromo, comun]);
  });

  it("cada renglón tiene su Id, el artículo real, su cantidad y su precio", () => {
    const [a, b] = store().items;
    expect(a.Id).not.toBe(b.Id);
    expect(resumen()).toEqual([[11, 10, 800, 8000], [11, 2, 1000, 2000]]);
    expect([a.promocionPedido, b.promocionPedido]).toEqual(["Verano", undefined]);
  });

  it("lo pedido va por renglón y lo reservado por artículo", () => {
    const { pedido, items } = store();
    expect(items.map((i) => pedido!.cantidadesPedidas[i.Id])).toEqual([10, 2]);
    expect(pedido!.cantidadesReservadas).toEqual({ 11: 12 });
    // 5 disponibles + 12 del propio pedido, en los dos renglones
    expect(items.map((i) => (i as any).Disponible)).toEqual([17, 17]);
  });

  it("cambiar la cantidad de uno no toca el otro, y ninguno toma la promoción por cantidad", () => {
    store().updateItemQuantity(store().items[0].Id, 9);
    expect(resumen()).toEqual([[11, 9, 800, 7200], [11, 2, 1000, 2000]]);

    store().updateItemQuantity(store().items[1].Id, 8);
    expect(resumen()).toEqual([[11, 9, 800, 7200], [11, 8, 1000, 8000]]);
  });

  it("cambiar el descuento de uno no toca el otro", () => {
    store().updateItemDiscount(store().items[0].Id, 5);
    expect(resumen()).toEqual([[11, 10, 950, 9500], [11, 2, 1000, 2000]]);
  });

  it.each([0, 1])("quitar el renglón %s deja el otro", (indice) => {
    const queda = store().items[1 - indice];
    store().removeItem(store().items[indice].Id);
    expect(store().items).toEqual([queda]);
  });

  it("la promo automática no se aplica a un renglón del pedido", () => {
    const antes = store().items;
    antes.forEach((i) => {
      store().toggleItemPromo(i.Id, true);
      store().toggleItemPromo(i.Id, false);
    });
    expect(store().items).toEqual(antes);
  });

  it("escanear el artículo suma al renglón a precio de lista, no al de la promoción (D9)", () => {
    agregar(3);
    expect(resumen()).toEqual([[11, 10, 800, 8000], [11, 5, 1000, 5000]]);
  });
});

describe("pedido con todo en promoción", () => {
  beforeEach(() => {
    store().clearVenta();
    cargar([enPromo]);
  });

  it("lo agregado va en otro renglón, con la lista del cliente y la promo por cantidad de siempre (D9)", () => {
    agregar(1);
    expect(resumen()).toEqual([[11, 10, 800, 8000], [11, 1, 1000, 1000]]);

    // Lo siguiente que se escanea se une a lo agregado
    agregar(5);
    expect(resumen()).toEqual([[11, 10, 800, 8000], [11, 6, 900, 5400]]);

    // No estaba en el pedido: la grilla lo marca "Agregado"
    const agregado = store().items[1];
    expect(store().pedido!.cantidadesPedidas[agregado.Id]).toBeUndefined();
    expect(agregado.precioPedido).toBeUndefined();
  });
});

describe("pedido con el descuento por cantidad ya aplicado", () => {
  it("el precio es fijo: la promo automática no lo recalcula (D8)", () => {
    cargar([{ ...renglon(6, 850), conDescuentoPorCantidad: true }]);
    store().toggleItemPromo(11, true);
    expect(resumen()).toEqual([[11, 6, 850, 5100]]);
    expect(store().items[0].promocionPedido).toBeUndefined();
  });
});

describe("pedido sin promoción: como siempre", () => {
  beforeEach(() => {
    store().clearVenta();
    cargar([comun]);
  });

  it("el renglón usa el Id del artículo y no lleva datos de promoción", () => {
    const [item] = store().items;
    expect(item).toMatchObject({ Id: 11, ArticuloId: 11, precioOverride: 1000 });
    expect(item).not.toHaveProperty("precioPedido");
    expect(item).not.toHaveProperty("promocionPedido");
    expect(store().pedido).toMatchObject({
      cantidadesPedidas: { 11: 2 },
      cantidadesReservadas: { 11: 2 },
    });
  });

  it("escanear suma al mismo renglón y la promo automática sigue disponible", () => {
    agregar(4);
    expect(resumen()).toEqual([[11, 6, 1000, 6000]]);
    store().toggleItemPromo(11, true);
    expect(resumen()).toEqual([[11, 6, 900, 5400]]);
  });
});
