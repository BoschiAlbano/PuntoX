/**
 * Tests de aplicarRedondeo (SPEC-COR-001, A25).
 * `ceil_99`: el menor número terminado en 99 que sea >= al precio.
 */
import { describe, it, expect } from "vitest";
import { aplicarRedondeo } from "./redondeo";

describe("aplicarRedondeo - ceil_99 (A25)", () => {
  it.each([
    [1234.5, 1299],
    [1299, 1299],
    [1299.1, 1399],
    [1299.99, 1399],
    [1300, 1399],
  ])("ceil_99(%s) = %s (tabla de A25)", (entrada, esperado) => {
    expect(aplicarRedondeo(entrada, "ceil_99")).toBe(esperado);
  });

  it.each([
    [0.5, 99],
    [99, 99],
    [99.01, 199],
    [12345.67, 12399],
  ])("ceil_99(%s) = %s (casos borde)", (entrada, esperado) => {
    expect(aplicarRedondeo(entrada, "ceil_99")).toBe(esperado);
  });

  it("un precio que ya termina en 99 no sube a la centena siguiente", () => {
    expect(aplicarRedondeo(2599, "ceil_99")).toBe(2599);
    expect(aplicarRedondeo(99, "ceil_99")).toBe(99);
  });

  it("no se deja engañar por el error de punto flotante (0.1 + 0.2 sobre 1299)", () => {
    // 1299 + 0.1 + 0.2 - 0.3 puede dar 1299.0000000000002 en punto flotante
    expect(aplicarRedondeo(1299 + 0.1 + 0.2 - 0.3, "ceil_99")).toBe(1299);
  });

  it("el resultado siempre termina en 99 y es >= al precio", () => {
    for (const precio of [1, 50.5, 150, 999.99, 1000, 4567.89, 99999.5]) {
      const r = aplicarRedondeo(precio, "ceil_99");
      expect(r % 100).toBe(99);
      expect(r).toBeGreaterThanOrEqual(precio);
    }
  });
});

describe("aplicarRedondeo - otros tipos", () => {
  it("ceil lleva al entero superior", () => {
    expect(aplicarRedondeo(1234.1, "ceil")).toBe(1235);
    expect(aplicarRedondeo(1234.5, "ceil")).toBe(1235);
    expect(aplicarRedondeo(1235, "ceil")).toBe(1235);
  });

  it("floor lleva al entero inferior", () => {
    expect(aplicarRedondeo(1234.9, "floor")).toBe(1234);
    expect(aplicarRedondeo(1234, "floor")).toBe(1234);
  });

  it("none redondea a 2 decimales", () => {
    expect(aplicarRedondeo(10.126, "none")).toBe(10.13);
    expect(aplicarRedondeo(10.124, "none")).toBe(10.12);
    expect(aplicarRedondeo(1234, "none")).toBe(1234);
  });
});
