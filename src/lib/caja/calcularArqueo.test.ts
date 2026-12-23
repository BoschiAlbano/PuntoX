import { describe, it, expect } from "vitest";
import { Prisma } from "../../../prisma/generated/prisma";
import { calcularArqueo, MOTIVO_MAX } from "./calcularArqueo";

describe("calcularArqueo (CAJA-001 T12)", () => {
  it("diferencia = contado - esperado, con 2 decimales", () => {
    const r = calcularArqueo({
      efectivoEsperado: "1500.00",
      montoContado: 1480.5,
      motivoDiferencia: "Faltó vuelto",
    });

    expect(r).toEqual({
      efectivoEsperado: "1500.00",
      montoContado: "1480.50",
      diferencia: "-19.50",
      motivoDiferencia: "Faltó vuelto",
    });
  });

  it("sobrante: diferencia positiva con motivo", () => {
    const r = calcularArqueo({
      efectivoEsperado: "100",
      montoContado: 120,
      motivoDiferencia: "Propina sin registrar",
    });
    expect(r.diferencia).toBe("20.00");
  });

  it("diferencia 0: no pide motivo y no lo guarda aunque venga", () => {
    expect(
      calcularArqueo({ efectivoEsperado: "250.00", montoContado: 250 }).motivoDiferencia,
    ).toBeNull();
    const r = calcularArqueo({
      efectivoEsperado: "250.00",
      montoContado: 250,
      motivoDiferencia: "no hace falta",
    });
    expect(r.diferencia).toBe("0.00");
    expect(r.motivoDiferencia).toBeNull();
  });

  it("diferencia distinta de 0 sin motivo (o con motivo en blanco): 400", () => {
    const sinMotivo = () => calcularArqueo({ efectivoEsperado: "100", montoContado: 90 });
    expect(sinMotivo).toThrowError(expect.objectContaining({ statusCode: 400 }));
    const enBlanco = () =>
      calcularArqueo({ efectivoEsperado: "100", montoContado: 90, motivoDiferencia: "   " });
    expect(enBlanco).toThrowError(expect.objectContaining({ statusCode: 400 }));
    const nulo = () =>
      calcularArqueo({ efectivoEsperado: "100", montoContado: 90, motivoDiferencia: null });
    expect(nulo).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });

  it("el motivo se recorta y admite hasta 500 caracteres; con 501 es 400", () => {
    const ok = calcularArqueo({
      efectivoEsperado: "100",
      montoContado: 90,
      motivoDiferencia: `  ${"a".repeat(MOTIVO_MAX)}  `,
    });
    expect(ok.motivoDiferencia).toHaveLength(MOTIVO_MAX);

    expect(() =>
      calcularArqueo({
        efectivoEsperado: "100",
        montoContado: 90,
        motivoDiferencia: "a".repeat(MOTIVO_MAX + 1),
      }),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });

  it("no tiene errores de coma flotante: 0.1 + 0.2 contra 0.3 da diferencia 0.00", () => {
    const r = calcularArqueo({
      efectivoEsperado: new Prisma.Decimal("0.1").plus("0.2"),
      montoContado: 0.3,
    });
    expect(r.diferencia).toBe("0.00");
  });

  it("el contado se redondea a centavos antes de comparar (igual que la columna Decimal(18,2))", () => {
    const r = calcularArqueo({
      efectivoEsperado: "10.00",
      montoContado: 10.004,
    });
    expect(r.montoContado).toBe("10.00");
    expect(r.diferencia).toBe("0.00");

    const r2 = calcularArqueo({
      efectivoEsperado: "10.00",
      montoContado: 10.005,
      motivoDiferencia: "centavos",
    });
    expect(r2.montoContado).toBe("10.01");
    expect(r2.diferencia).toBe("0.01");
  });

  it("acepta Decimal y string y nunca devuelve -0.00", () => {
    const r = calcularArqueo({
      efectivoEsperado: new Prisma.Decimal("-0.001"),
      montoContado: "0",
    });
    expect(r.efectivoEsperado).toBe("0.00");
    expect(r.diferencia).toBe("0.00");
  });

  it("esperado negativo (más salidas que entradas en efectivo): se calcula igual", () => {
    const r = calcularArqueo({
      efectivoEsperado: "-50.00",
      montoContado: 0,
      motivoDiferencia: "Gastos pagados con plata propia",
    });
    expect(r.diferencia).toBe("50.00");
  });
});
