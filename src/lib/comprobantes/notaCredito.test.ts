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

  describe("artículo repetido en renglones de distinto precio (A28, D11)", () => {
    const barato = linea({ detalleId: 1, articuloId: 10, cantidad: 1, precio: 100, subtotal: 100 });
    const caro = linea({ detalleId: 2, articuloId: 10, cantidad: 1, precio: 500, subtotal: 500 });

    it("lo acreditado sale primero del renglón más caro: $500 queda en 0 y $100 en 1", () => {
      const d = disponiblesPorLinea([barato, caro], [{ articuloId: 10, cantidad: 1 }]);
      expect(d.get(2)).toBe(0);
      expect(d.get(1)).toBe(1);
    });

    it("da lo mismo si en la factura el renglón caro viene primero", () => {
      const d = disponiblesPorLinea([caro, barato], [{ articuloId: 10, cantidad: 1 }]);
      expect(d.get(2)).toBe(0);
      expect(d.get(1)).toBe(1);
    });

    it("a igual precio respeta el orden de la factura", () => {
      const a = linea({ detalleId: 1, articuloId: 10, cantidad: 1, precio: 300, subtotal: 300 });
      const b = linea({ detalleId: 2, articuloId: 10, cantidad: 1, precio: 300, subtotal: 300 });
      const d1 = disponiblesPorLinea([a, b], [{ articuloId: 10, cantidad: 1 }]);
      expect([d1.get(1), d1.get(2)]).toEqual([0, 1]);
      const d2 = disponiblesPorLinea([b, a], [{ articuloId: 10, cantidad: 1 }]);
      expect([d2.get(2), d2.get(1)]).toEqual([0, 1]);
    });

    it("sin nada acreditado, todo está disponible", () => {
      const d = disponiblesPorLinea([barato, caro], []);
      expect([d.get(1), d.get(2)]).toEqual([1, 1]);
    });

    it("acreditado parcial con cantidades decimales: consume el caro y el sobrante pasa al barato", () => {
      const l1 = linea({ detalleId: 1, articuloId: 10, cantidad: 2.5, precio: 100, subtotal: 250 });
      const l2 = linea({ detalleId: 2, articuloId: 10, cantidad: 1.5, precio: 500, subtotal: 750 });
      // 2.25 acreditado: 1.5 del caro (queda 0) y 0.75 del barato (queda 1.75)
      const d = disponiblesPorLinea([l1, l2], [{ articuloId: 10, cantidad: 2.25 }]);
      expect(d.get(2)).toBe(0);
      expect(d.get(1)).toBe(1.75);
    });

    it("acreditado menor a la cantidad del caro: solo reduce el caro", () => {
      const l1 = linea({ detalleId: 1, articuloId: 10, cantidad: 2, precio: 100, subtotal: 200 });
      const l2 = linea({ detalleId: 2, articuloId: 10, cantidad: 3, precio: 500, subtotal: 1500 });
      const d = disponiblesPorLinea([l1, l2], [{ articuloId: 10, cantidad: 1.2 }]);
      expect(d.get(2)).toBe(1.8);
      expect(d.get(1)).toBe(2);
    });

    it("suma varias notas previas del mismo artículo antes de repartir", () => {
      const d = disponiblesPorLinea(
        [barato, caro],
        [
          { articuloId: 10, cantidad: 0.5 },
          { articuloId: 10, cantidad: 0.5 },
        ],
      );
      expect(d.get(2)).toBe(0);
      expect(d.get(1)).toBe(1);
    });

    it("no mezcla artículos: lo acreditado de otro artículo no afecta a este", () => {
      const otro = linea({ detalleId: 3, articuloId: 20, cantidad: 1, precio: 900, subtotal: 900 });
      const d = disponiblesPorLinea([barato, caro, otro], [{ articuloId: 20, cantidad: 1 }]);
      expect([d.get(1), d.get(2), d.get(3)]).toEqual([1, 1, 0]);
    });

    it("no modifica el arreglo de renglones recibido (conserva el orden de la factura)", () => {
      const lineas = [barato, caro];
      disponiblesPorLinea(lineas, [{ articuloId: 10, cantidad: 1 }]);
      expect(lineas.map((l) => l.detalleId)).toEqual([1, 2]);
    });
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

  describe("renglones repetidos del mismo artículo (A28, D11)", () => {
    // Artículo X en dos renglones: $100 y $500, cantidad 1 cada uno, sin descuento
    const facturaRepetida = {
      subtotal: 600,
      descuento: 0,
      lineas: [
        linea({ detalleId: 1, articuloId: 10, descripcion: "X", cantidad: 1, precio: 100, subtotal: 100, costo: 50 }),
        linea({ detalleId: 2, articuloId: 10, descripcion: "X", cantidad: 1, precio: 500, subtotal: 500, costo: 250 }),
      ],
    };
    const previa = [{ articuloId: 10, cantidad: 1 }];

    it("con una NC previa de 1 unidad, rechaza acreditar el renglón de $500", () => {
      const r = calcularNotaCredito(facturaRepetida, previa, [{ detalleId: 2, cantidad: 1 }]);
      expect(r).toEqual({ ok: false, error: 'De "X" se puede acreditar como máximo 0' });
    });

    it("con una NC previa de 1 unidad, acredita como máximo el renglón de $100", () => {
      const r = calcularNotaCredito(facturaRepetida, previa, [{ detalleId: 1, cantidad: 1 }]);
      expect(r).toMatchObject({ ok: true, subtotal: 100, total: 100 });
    });

    it("con la NC previa, pedir los dos renglones falla por el caro: nunca más que lo facturado", () => {
      const r = calcularNotaCredito(facturaRepetida, previa, [
        { detalleId: 1, cantidad: 1 },
        { detalleId: 2, cantidad: 1 },
      ]);
      expect(r.ok).toBe(false);
    });

    it("el orden de los renglones en la factura no cambia el resultado", () => {
      const invertida = { ...facturaRepetida, lineas: [...facturaRepetida.lineas].reverse() };
      expect(calcularNotaCredito(invertida, previa, [{ detalleId: 2, cantidad: 1 }]).ok).toBe(false);
      expect(calcularNotaCredito(invertida, previa, [{ detalleId: 1, cantidad: 1 }])).toMatchObject({
        ok: true,
        total: 100,
      });
    });

    it("sin NC previa se pueden acreditar los dos renglones (total $600)", () => {
      const r = calcularNotaCredito(facturaRepetida, [], [
        { detalleId: 1, cantidad: 1 },
        { detalleId: 2, cantidad: 1 },
      ]);
      expect(r).toMatchObject({ ok: true, subtotal: 600, total: 600 });
    });

    it("con acreditado parcial decimal, solo deja acreditar lo que sobra del barato", () => {
      const f = {
        subtotal: 1000,
        descuento: 0,
        lineas: [
          linea({ detalleId: 1, articuloId: 10, descripcion: "X", cantidad: 2, precio: 100, subtotal: 200 }),
          linea({ detalleId: 2, articuloId: 10, descripcion: "X", cantidad: 1.6, precio: 500, subtotal: 800 }),
        ],
      };
      // 1.6 al caro + 0.4 al barato => al barato le quedan 1.6
      const prev = [{ articuloId: 10, cantidad: 2 }];
      expect(calcularNotaCredito(f, prev, [{ detalleId: 2, cantidad: 0.5 }]).ok).toBe(false);
      expect(calcularNotaCredito(f, prev, [{ detalleId: 1, cantidad: 1.7 }]).ok).toBe(false);
      expect(calcularNotaCredito(f, prev, [{ detalleId: 1, cantidad: 1.6 }])).toMatchObject({
        ok: true,
        total: 160,
      });
    });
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

describe("calcularNotaCredito en modo devolución (SPEC-COMP-003)", () => {
  const origen = {
    subtotal: 3000,
    descuento: 0,
    lineas: [
      {
        detalleId: 1,
        articuloId: 10,
        codigo: "P1",
        descripcion: "Producto",
        cantidad: 2,
        precio: 1500,
        subtotal: 3000,
        iva: 21,
        costo: 0,
      },
    ],
  };

  it("habla de devolver y no de acreditar", () => {
    const r = calcularNotaCredito(origen, [], [{ detalleId: 1, cantidad: 3 }], "devolucion");
    expect(r).toEqual({ ok: false, error: 'De "Producto" se puede devolver como máximo 2' });
  });

  it("un renglón ajeno no menciona la factura", () => {
    const r = calcularNotaCredito(origen, [], [{ detalleId: 9, cantidad: 1 }], "devolucion");
    expect(r).toEqual({ ok: false, error: "Un renglón no es de este comprobante" });
  });
});
