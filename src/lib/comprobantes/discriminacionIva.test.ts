/**
 * Regla con la que la Factura A discrimina el IVA cuando no hay CAE
 * (SPEC-COMP-002, tarea 4): renglones con IVA incluido -> neto + IVA por
 * alícuota, con el descuento global repartido en proporción.
 */
import { describe, it, expect } from "vitest";
import {
  discriminarIvaFacturaA,
  type RenglonConIva,
} from "./discriminacionIva";

/** Suma de las bases y del IVA ya con descuento. */
function netoMasIva(r: ReturnType<typeof discriminarIvaFacturaA>): number {
  const base = Object.values(r.basePorAlicuota).reduce((a, b) => a + b, 0);
  const iva = Object.values(r.ivaPorAlicuota).reduce((a, b) => a + b, 0);
  return base + iva;
}

describe("discriminarIvaFacturaA", () => {
  it("una alícuota: 121 con IVA 21 % son 100 de neto y 21 de IVA", () => {
    const r = discriminarIvaFacturaA([{ subtotal: 121, porcentaje: 21 }], 121, 0);

    expect(r.subtotalesNetos[0]).toBeCloseTo(100, 10);
    expect(r.subtotalNeto).toBeCloseTo(100, 10);
    expect(r.descuentoNeto).toBe(0);
    expect(r.basePorAlicuota[21]).toBeCloseTo(100, 10);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(21, 10);
    expect(Object.keys(r.ivaPorAlicuota)).toEqual(["21"]);
  });

  it("agrupa los renglones de la misma alícuota", () => {
    const r = discriminarIvaFacturaA(
      [
        { subtotal: 121, porcentaje: 21 },
        { subtotal: 242, porcentaje: 21 },
      ],
      363,
      0,
    );

    expect(r.subtotalesNetos[0]).toBeCloseTo(100, 10);
    expect(r.subtotalesNetos[1]).toBeCloseTo(200, 10);
    expect(r.basePorAlicuota[21]).toBeCloseTo(300, 10);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(63, 10);
  });

  it("dos alícuotas (21 y 10,5): cada una con su base y su IVA, en el orden de la entrada", () => {
    const r = discriminarIvaFacturaA(
      [
        { subtotal: 121, porcentaje: 21 },
        { subtotal: 110.5, porcentaje: 10.5 },
      ],
      231.5,
      0,
    );

    expect(r.subtotalesNetos[0]).toBeCloseTo(100, 10);
    expect(r.subtotalesNetos[1]).toBeCloseTo(100, 10);
    expect(r.subtotalNeto).toBeCloseTo(200, 10);
    expect(r.basePorAlicuota[21]).toBeCloseTo(100, 10);
    expect(r.basePorAlicuota[10.5]).toBeCloseTo(100, 10);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(21, 10);
    expect(r.ivaPorAlicuota[10.5]).toBeCloseTo(10.5, 10);
    expect(netoMasIva(r)).toBeCloseTo(231.5, 10);
  });

  it("alícuota 0 %: el neto es el mismo importe y el IVA es 0", () => {
    const r = discriminarIvaFacturaA(
      [
        { subtotal: 50, porcentaje: 0 },
        { subtotal: 121, porcentaje: 21 },
      ],
      171,
      0,
    );

    expect(r.subtotalesNetos[0]).toBe(50);
    expect(r.basePorAlicuota[0]).toBe(50);
    expect(r.ivaPorAlicuota[0]).toBe(0);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(21, 10);
    expect(r.subtotalNeto).toBeCloseTo(150, 10);
  });

  it("descuento global: se reparte en proporción (10 % de descuento reduce neto e IVA un 10 %)", () => {
    // 242 con IVA, 10 % de descuento = 24,2 -> total 217,8
    const r = discriminarIvaFacturaA(
      [
        { subtotal: 121, porcentaje: 21 },
        { subtotal: 121, porcentaje: 21 },
      ],
      242,
      24.2,
    );

    // El neto de los renglones queda antes del descuento
    expect(r.subtotalNeto).toBeCloseTo(200, 10);
    expect(r.descuentoNeto).toBeCloseTo(20, 10);
    expect(r.basePorAlicuota[21]).toBeCloseTo(180, 10);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(37.8, 10);
    expect(netoMasIva(r)).toBeCloseTo(217.8, 10);
  });

  it("descuento con dos alícuotas (caso de la spec: 1000 al 21 % + 500 al 10,5 %, 150 de descuento)", () => {
    const r = discriminarIvaFacturaA(
      [
        { subtotal: 1000, porcentaje: 21 },
        { subtotal: 500, porcentaje: 10.5 },
      ],
      1500,
      150,
    );

    expect(r.subtotalNeto).toBeCloseTo(1278.93, 2);
    expect(r.descuentoNeto).toBeCloseTo(127.89, 2);
    expect(r.basePorAlicuota[21]).toBeCloseTo(743.8, 2);
    expect(r.basePorAlicuota[10.5]).toBeCloseTo(407.24, 2);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(156.2, 2);
    expect(r.ivaPorAlicuota[10.5]).toBeCloseTo(42.76, 2);
    // Neto + IVA = total con descuento
    expect(netoMasIva(r)).toBeCloseTo(1350, 2);
  });

  it("subtotal 0 (comprobante sin importe): no divide por cero ni devuelve NaN", () => {
    const r = discriminarIvaFacturaA([{ subtotal: 0, porcentaje: 21 }], 0, 0);

    expect(r.subtotalesNetos).toEqual([0]);
    expect(r.subtotalNeto).toBe(0);
    expect(r.descuentoNeto).toBe(0);
    expect(r.basePorAlicuota[21]).toBe(0);
    expect(r.ivaPorAlicuota[21]).toBe(0);
  });

  it("subtotal 0 con descuento distinto de 0: la tasa de descuento queda en 0, sin Infinity", () => {
    const r = discriminarIvaFacturaA([{ subtotal: 0, porcentaje: 21 }], 0, 10);

    expect(Number.isFinite(r.descuentoNeto)).toBe(true);
    expect(r.descuentoNeto).toBe(0);
    expect(Number.isFinite(r.ivaPorAlicuota[21])).toBe(true);
  });

  it("sin renglones: todo en cero", () => {
    const r = discriminarIvaFacturaA([], 0, 0);

    expect(r).toEqual({
      subtotalesNetos: [],
      subtotalNeto: 0,
      descuentoNeto: 0,
      ivaPorAlicuota: {},
      basePorAlicuota: {},
    });
  });

  it("neto + IVA = total con descuento (a los centavos) en importes que no dividen exacto", () => {
    const casos: Array<{ renglones: RenglonConIva[]; descuento: number }> = [
      {
        renglones: [
          { subtotal: 99.99, porcentaje: 21 },
          { subtotal: 33.33, porcentaje: 10.5 },
          { subtotal: 7.77, porcentaje: 21 },
        ],
        descuento: 0,
      },
      {
        renglones: [
          { subtotal: 1234.56, porcentaje: 21 },
          { subtotal: 987.65, porcentaje: 10.5 },
          { subtotal: 100, porcentaje: 0 },
        ],
        descuento: 222.22,
      },
      {
        renglones: [{ subtotal: 0.01, porcentaje: 21 }],
        descuento: 0,
      },
      {
        renglones: [
          { subtotal: 5000, porcentaje: 21 },
          { subtotal: 333.33, porcentaje: 10.5 },
        ],
        descuento: 5333.33,
      },
    ];

    for (const { renglones, descuento } of casos) {
      const subtotal = renglones.reduce((a, r) => a + r.subtotal, 0);
      const r = discriminarIvaFacturaA(renglones, subtotal, descuento);
      const totalConDescuento = subtotal - descuento;

      expect(Math.abs(netoMasIva(r) - totalConDescuento)).toBeLessThan(0.01);
      // La suma de los netos por renglón es el subtotal neto
      expect(r.subtotalesNetos.reduce((a, b) => a + b, 0)).toBeCloseTo(
        r.subtotalNeto,
        10,
      );
    }
  });

  it("descuento del 100 %: neto e IVA quedan en cero", () => {
    const r = discriminarIvaFacturaA([{ subtotal: 121, porcentaje: 21 }], 121, 121);

    expect(r.descuentoNeto).toBeCloseTo(100, 10);
    expect(r.basePorAlicuota[21]).toBeCloseTo(0, 10);
    expect(r.ivaPorAlicuota[21]).toBeCloseTo(0, 10);
  });
});
