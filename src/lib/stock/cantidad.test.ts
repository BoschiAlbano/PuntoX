import { describe, expect, it } from "vitest";
import { combosPosibles, milesimas, redondearCantidad, textoCantidad } from "./cantidad";

describe("redondearCantidad", () => {
  it.each([
    [0.1 * 3, 0.3],
    [10 - 0.355, 9.645],
    [1.0005, 1.001],
    [-1.0005, -1.001],
    [-0.355, -0.355],
    [0.0004, 0],
    [-0.0004, 0],
    [-0, 0],
  ])("redondearCantidad(%d) = %d", (n, esperado) => {
    expect(redondearCantidad(n)).toBe(esperado);
  });

  it("propaga NaN e Infinity", () => {
    expect(redondearCantidad(NaN)).toBeNaN();
    expect(redondearCantidad(Infinity)).toBe(Infinity);
    expect(redondearCantidad(-Infinity)).toBe(-Infinity);
  });
});

describe("milesimas", () => {
  it.each([
    [0.355, 355],
    [0.1 * 3, 300],
    [9.645, 9645],
    [1.0005, 1001],
    [-0.355, -355],
    [-0.0004, 0],
  ])("milesimas(%d) = %d", (n, esperado) => {
    expect(milesimas(n)).toBe(esperado);
  });

  it("propaga NaN e Infinity", () => {
    expect(milesimas(NaN)).toBeNaN();
    expect(milesimas(Infinity)).toBe(Infinity);
  });
});

describe("combosPosibles", () => {
  it.each([
    [0.6, 0.2, 3],
    [0.3, 0.1, 3],
    [0.3, 0.1 * 3, 1],
    [0.299, 0.1, 2],
    [10, 3, 3],
    [0, 0.5, 0],
    [-0.6, 0.2, -3],
    [-0.5, 0.2, -3],
    [5, 0, 0],
    [5, -1, 0],
    [0, 0, 0],
  ])("combosPosibles(%d, %d) = %d", (stock, requerido, esperado) => {
    expect(combosPosibles(stock, requerido)).toBe(esperado);
  });

  it("propaga NaN", () => {
    expect(combosPosibles(NaN, 1)).toBeNaN();
    expect(combosPosibles(1, NaN)).toBeNaN();
  });
});

describe("textoCantidad", () => {
  it.each([
    [9.645, "9,645"],
    [9.5, "9,5"],
    [12, "12"],
    [100, "100"],
    [1234567.5, "1234567,5"],
    [0.1 * 3, "0,3"],
    [0.001, "0,001"],
    [-9.645, "-9,645"],
    [-10, "-10"],
    [0, "0"],
    [-0, "0"],
    [-0.0004, "0"],
  ])("textoCantidad(%d) = %s", (n, esperado) => {
    expect(textoCantidad(n)).toBe(esperado);
  });

  it("no rompe con NaN ni Infinity", () => {
    expect(textoCantidad(NaN)).toBe("NaN");
    expect(textoCantidad(Infinity)).toBe("Infinity");
  });
});
