/**
 * Tests de las constantes de comprobantes (SPEC-COMP-003).
 */
import { describe, it, expect } from "vitest";
import {
  TIPO_COMPROBANTE_VENTA,
  TIPO_COMPROBANTE_VENTA_LABELS,
  TIPOS_CREDITO_VENTA,
} from "./comprobantes";

describe("TIPO_COMPROBANTE_VENTA.DEVOLUCION", () => {
  it("vale 11 y no pisa a otro tipo", () => {
    expect(TIPO_COMPROBANTE_VENTA.DEVOLUCION).toBe(11);
    const valores = Object.values(TIPO_COMPROBANTE_VENTA);
    expect(new Set(valores).size).toBe(valores.length);
  });

  it("tiene etiqueta", () => {
    expect(TIPO_COMPROBANTE_VENTA_LABELS[11]).toBe("Devolución");
  });
});

describe("TIPOS_CREDITO_VENTA", () => {
  it("incluye la Nota de Crédito y la Devolución, y nada más", () => {
    expect([...TIPOS_CREDITO_VENTA].sort((a, b) => a - b)).toEqual([6, 11]);
  });
});
