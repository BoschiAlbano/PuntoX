import { describe, it, expect } from "vitest";
import {
  calcularNotaCredito,
  disponiblesPorLinea,
  type LineaFactura,
} from "./notaCredito";

const linea = (over: Partial<LineaFactura>): LineaFactura => ({
  detalleId: 1,
  articuloId: 10,
  codigo: "1",
  descripcion: "Yerba",
  cantidad: 2,
  precio: 1500,
  subtotal: 3000,
  iva: 21,
  costo: 1000,
  ...over,
});

/** Factura de $3500 con 10% de descuento. */
const factura = {
  subtotal: 3500,
  descuento: 350,
  lineas: [
    linea({}),
    linea({ detalleId: 2, articuloId: 20, descripcion: "Azúcar", cantidad: 1, precio: 500, subtotal: 500, iva: 10.5, costo: 300 }),
  ],
};

describe("disponiblesPorLinea", () => {
  it("descuenta lo ya acreditado, por artículo y en orden", () => {
    const lineas = [
      linea({ detalleId: 1, cantidad: 2 }),
      linea({ detalleId: 2, cantidad: 3 }),
    ];
    const d = disponiblesPorLinea(lineas, [{ articuloId: 10, cantidad: 3 }]);
    expect([d.get(1), d.get(2)]).toEqual([0, 2]);
  });
});

describe("calcularNotaCredito", () => {
  it("devolución total: mismo importe que la factura, con su descuento", () => {
    const r = calcularNotaCredito(factura, [], [
      { detalleId: 1, cantidad: 2 },
      { detalleId: 2, cantidad: 1 },
    ]);
    expect(r).toMatchObject({ ok: true, subtotal: 3500, descuento: 350, total: 3150 });
  });

  it("devolución parcial: prorratea importe, costo, descuento e IVA", () => {
    const r = calcularNotaCredito(factura, [], [{ detalleId: 1, cantidad: 1 }]);
    expect(r).toMatchObject({
      ok: true,
      subtotal: 1500,
      descuento: 150,
      total: 1350,
      iva21: 234.3,
      iva105: 0,
    });
    if (r.ok) expect(r.detalles[0]).toMatchObject({ cantidad: 1, precio: 1500, costo: 500 });
  });

  it("no deja acreditar más de lo facturado, contando notas anteriores", () => {
    const r = calcularNotaCredito(
      factura,
      [{ articuloId: 10, cantidad: 1.5 }],
      [{ detalleId: 1, cantidad: 1 }],
    );
    expect(r).toEqual({ ok: false, error: 'De "Yerba" se puede acreditar como máximo 0.5' });
  });

  it("rechaza renglones ajenos, repetidos o vacíos", () => {
    expect(calcularNotaCredito(factura, [], [{ detalleId: 99, cantidad: 1 }]).ok).toBe(false);
    expect(
      calcularNotaCredito(factura, [], [
        { detalleId: 1, cantidad: 1 },
        { detalleId: 1, cantidad: 1 },
      ]).ok,
    ).toBe(false);
    expect(calcularNotaCredito(factura, [], [{ detalleId: 1, cantidad: 0 }]).ok).toBe(false);
  });
});
