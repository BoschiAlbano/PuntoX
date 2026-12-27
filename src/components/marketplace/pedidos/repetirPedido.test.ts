/**
 * Cuentas de "Repetir pedido" (SPEC-PROV-005, D21).
 */
import { describe, expect, it } from "vitest";
import {
  ajustarRepeticion,
  cantidadAjustada,
  mezclarRenglones,
  renglonesParaRepetir,
  textoNoDisponibles,
  type RenglonParaAjustar,
} from "./repetirPedido";

const renglon = (extra: Partial<RenglonParaAjustar> = {}): RenglonParaAjustar => ({
  articuloId: 1,
  descripcion: "Coca-Cola 500 ml",
  cantidad: 4,
  cantidadMinima: 1,
  multiploVenta: 1,
  error: null,
  ...extra,
});

describe("cantidadAjustada", () => {
  it("sube a la siguiente cantidad válida", () => {
    expect(cantidadAjustada(4, 1, 6)).toBe(6);
    expect(cantidadAjustada(7, 1, 6)).toBe(12);
    expect(cantidadAjustada(2, 5, 1)).toBe(5);
    expect(cantidadAjustada(2, 5, 3)).toBe(6);
  });

  it("una cantidad que ya cumple no cambia", () => {
    expect(cantidadAjustada(12, 6, 6)).toBe(12);
    expect(cantidadAjustada(3, 1, 1)).toBe(3);
  });
});

describe("mezclarRenglones", () => {
  it("suma las cantidades del mismo artículo", () => {
    expect(
      mezclarRenglones(
        [{ articuloId: 1, cantidad: 2 }, { articuloId: 2, cantidad: 1 }],
        [{ articuloId: 1, cantidad: 5 }, { articuloId: 3, cantidad: 4 }],
      ),
    ).toEqual([
      { articuloId: 1, cantidad: 7 },
      { articuloId: 2, cantidad: 1 },
      { articuloId: 3, cantidad: 4 },
    ]);
  });
});

describe("ajustarRepeticion", () => {
  const delPedido = new Set([1, 2, 3, 4]);

  it("deja igual lo que cumple", () => {
    const r = ajustarRepeticion([renglon()], delPedido);
    expect(r).toEqual({ renglones: [{ articuloId: 1, cantidad: 4 }], ajustes: [], noDisponibles: [] });
  });

  it("sube al múltiplo y avisa 'Ajustado al múltiplo de 6'", () => {
    const r = ajustarRepeticion(
      [renglon({ multiploVenta: 6, error: { codigo: "MULTIPLO", texto: "De a 6" } })],
      delPedido,
    );
    expect(r.renglones).toEqual([{ articuloId: 1, cantidad: 6 }]);
    expect(r.ajustes).toEqual(["Coca-Cola 500 ml: ajustado al múltiplo de 6"]);
  });

  it("sube al mínimo y lo avisa", () => {
    const r = ajustarRepeticion(
      [renglon({ cantidad: 2, cantidadMinima: 5, error: { codigo: "MINIMO", texto: "Mínimo 5" } })],
      delPedido,
    );
    expect(r.renglones).toEqual([{ articuloId: 1, cantidad: 5 }]);
    expect(r.ajustes).toEqual(["Coca-Cola 500 ml: ajustado al mínimo de 5"]);
  });

  it("saca lo que ya no está disponible y lo nombra", () => {
    const r = ajustarRepeticion(
      [
        renglon({ articuloId: 1, error: { codigo: "NO_DISPONIBLE", texto: "ya no" } }),
        renglon({ articuloId: 2, descripcion: "Sprite" }),
      ],
      delPedido,
    );
    expect(r.renglones).toEqual([{ articuloId: 2, cantidad: 4 }]);
    expect(r.noDisponibles).toEqual(["Coca-Cola 500 ml"]);
  });

  it("el sin stock se queda en el carrito con su error", () => {
    const r = ajustarRepeticion(
      [renglon({ error: { codigo: "SIN_STOCK", texto: "Quedan 2 cajas" } })],
      delPedido,
    );
    expect(r.renglones).toEqual([{ articuloId: 1, cantidad: 4 }]);
    expect(r.ajustes).toEqual([]);
  });

  it("ajusta un renglón que ya estaba en el carrito, pero no avisa porque no es del pedido", () => {
    const r = ajustarRepeticion(
      [renglon({ articuloId: 99, multiploVenta: 6, error: { codigo: "MULTIPLO", texto: "De a 6" } })],
      delPedido,
    );
    expect(r.renglones).toEqual([{ articuloId: 99, cantidad: 6 }]);
    expect(r.ajustes).toEqual([]);
  });
});

describe("textoNoDisponibles", () => {
  it("singular y plural", () => {
    expect(textoNoDisponibles(["Sprite"])).toBe("1 artículo ya no está disponible: Sprite");
    expect(textoNoDisponibles(["Sprite", "Fanta"])).toBe(
      "2 artículos ya no están disponibles: Sprite, Fanta",
    );
  });
});

describe("renglonesParaRepetir", () => {
  it("repite lo que se pidió, aunque se haya facturado menos", () => {
    expect(
      renglonesParaRepetir([
        { articuloId: 1, cantidad: 6, cantidadFacturada: 4 } as { articuloId: number; cantidad: number },
        { articuloId: 2, cantidad: 2 },
      ]),
    ).toEqual([
      { articuloId: 1, cantidad: 6 },
      { articuloId: 2, cantidad: 2 },
    ]);
  });

  it("junta en uno los dos renglones de un artículo que pasó el tope (SPEC-PROV-013)", () => {
    expect(
      renglonesParaRepetir([
        { articuloId: 1, cantidad: 10 },
        { articuloId: 2, cantidad: 3 },
        { articuloId: 1, cantidad: 2 },
      ]),
    ).toEqual([
      { articuloId: 1, cantidad: 12 },
      { articuloId: 2, cantidad: 3 },
    ]);
  });

  it("no repite los renglones que agregó el proveedor al facturar (pedido 0)", () => {
    expect(
      renglonesParaRepetir([
        { articuloId: 1, cantidad: 6 },
        { articuloId: 9, cantidad: 0 },
      ]),
    ).toEqual([{ articuloId: 1, cantidad: 6 }]);
  });
});
