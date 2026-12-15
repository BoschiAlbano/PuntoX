/**
 * Formato y chequeos de la pantalla de vínculos (SPEC-PROV-003, T07).
 */
import { describe, it, expect } from "vitest";
import { cuitInvitable, errorPlazoPago, formatearCuit, formatearFecha } from "./formato";
import { cuitValido } from "@/lib/vinculos/invitacion";

describe("cuitInvitable", () => {
  it.each([
    ["20123456786", true],
    ["20-12345678-6", true],
    ["20123456787", false], // verificador incorrecto
    ["12345678", false], // DNI
    ["00000000000", false], // placeholder de comercio sin CUIT (D14)
    ["", false],
    [null, false],
    [undefined, false],
  ])("%s → %s", (valor, esperado) => {
    expect(cuitInvitable(valor)).toBe(esperado);
  });

  it("coincide con cuitValido del servidor", () => {
    for (const v of ["20123456786", "20123456787", "00000000000", "30-71234567-8", "x", ""]) {
      expect(cuitInvitable(v)).toBe(cuitValido(v));
    }
  });
});

describe("formatearCuit", () => {
  it("pone los guiones a un CUIT de 11 dígitos", () => {
    expect(formatearCuit("20123456786")).toBe("20-12345678-6");
  });
  it("si no tiene 11 dígitos lo deja como viene, o '—' si está vacío", () => {
    expect(formatearCuit("12345678")).toBe("12345678");
    expect(formatearCuit("")).toBe("—");
    expect(formatearCuit(null)).toBe("—");
  });
});

describe("formatearFecha", () => {
  it("usa la hora argentina (a las 01:00 UTC todavía es el día anterior)", () => {
    expect(formatearFecha("2026-12-16T01:00:00.000Z")).toBe("15/12/2026");
  });
  it("devuelve '—' si falta o es inválida", () => {
    expect(formatearFecha(null)).toBe("—");
    expect(formatearFecha("nada")).toBe("—");
  });
});

describe("errorPlazoPago", () => {
  it("vacío y 0 a 365 son válidos", () => {
    expect(errorPlazoPago(null)).toBeNull();
    expect(errorPlazoPago(0)).toBeNull();
    expect(errorPlazoPago(365)).toBeNull();
  });
  it("rechaza decimales y fuera de rango", () => {
    expect(errorPlazoPago(1.5)).toMatch(/entero/);
    expect(errorPlazoPago(-1)).toMatch(/0 a 365/);
    expect(errorPlazoPago(366)).toMatch(/0 a 365/);
  });
});
