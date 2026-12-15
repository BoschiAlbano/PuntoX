/**
 * Importes del catálogo (SPEC-PROV-004, PD2).
 */
import { describe, it, expect } from "vitest";
import { esResponsableInscripto, precioPorUnidad, precioSinIva, redondear2 } from "./importes";

describe("redondear2", () => {
  it("redondea a 2 decimales", () => {
    expect(redondear2(1.005)).toBe(1.01);
    expect(redondear2(2.344)).toBe(2.34);
    expect(redondear2(2.345)).toBe(2.35);
  });
});

describe("precioPorUnidad", () => {
  it("$14.400 la caja de 12: $1.200 por unidad", () => {
    expect(precioPorUnidad(14400, 12)).toBe(1200);
  });

  it("redondea a 2 decimales", () => {
    expect(precioPorUnidad(100, 3)).toBe(33.33);
    expect(precioPorUnidad(100, 6)).toBe(16.67);
  });

  it("acepta texto y Decimal", () => {
    expect(precioPorUnidad("14400.00", 12)).toBe(1200);
    expect(precioPorUnidad({ toString: () => "14400" }, "12")).toBe(1200);
  });

  it("una unidad por bulto: el mismo precio", () => {
    expect(precioPorUnidad(850.5, 1)).toBe(850.5);
  });

  it("unidades inválidas (0, negativas, texto): divide por 1", () => {
    expect(precioPorUnidad(500, 0)).toBe(500);
    expect(precioPorUnidad(500, -3)).toBe(500);
    expect(precioPorUnidad(500, "abc")).toBe(500);
  });

  it("precio inválido cuenta como 0", () => {
    expect(precioPorUnidad("abc", 12)).toBe(0);
  });
});

describe("precioSinIva", () => {
  it("21 %: 1.210 queda en 1.000", () => {
    expect(precioSinIva(1210, 21)).toBe(1000);
  });

  it("10,5 %", () => {
    expect(precioSinIva(1105, 10.5)).toBe(1000);
  });

  it("redondea a 2 decimales", () => {
    expect(precioSinIva(100, 21)).toBe(82.64);
  });

  it("alícuota 0: el mismo precio", () => {
    expect(precioSinIva(500, 0)).toBe(500);
  });

  it("acepta texto y Decimal", () => {
    expect(precioSinIva("1210.00", "21.00")).toBe(1000);
    expect(precioSinIva({ toString: () => "1210" }, { toString: () => "21" })).toBe(1000);
  });
});

describe("esResponsableInscripto", () => {
  it("reconoce el texto de la condición", () => {
    expect(esResponsableInscripto("Responsable Inscripto")).toBe(true);
    expect(esResponsableInscripto("IVA Responsable Inscripto")).toBe(true);
    expect(esResponsableInscripto("responsable inscripto")).toBe(true);
  });

  it("las demás condiciones no lo son", () => {
    expect(esResponsableInscripto("Monotributista")).toBe(false);
    expect(esResponsableInscripto("Consumidor Final")).toBe(false);
    expect(esResponsableInscripto("IVA Sujeto Exento")).toBe(false);
  });

  it("sin condición, no", () => {
    expect(esResponsableInscripto(null)).toBe(false);
    expect(esResponsableInscripto(undefined)).toBe(false);
    expect(esResponsableInscripto("")).toBe(false);
  });
});
