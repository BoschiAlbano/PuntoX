/**
 * Textos y formatos de la tienda en el Marketplace (SPEC-PROV-003).
 */
import { describe, it, expect } from "vitest";
import {
  cuitCompleto,
  formatearCuit,
  formatearFechaHora,
  nombreProveedor,
  normalizarCuitEscrito,
  sePuedeCambiarSucursal,
  sePuedeCancelar,
  sePuedeSolicitar,
  textoEstado,
} from "./presentacion";

describe("textoEstado", () => {
  it("junta el estado y el motivo", () => {
    expect(textoEstado("SUSPENDIDO", "Deuda vencida")).toBe("Suspendido: Deuda vencida");
  });
  it("sin motivo, solo el estado", () => {
    expect(textoEstado("APROBADO")).toBe("Vinculado");
    expect(textoEstado("SUSPENDIDO", "   ")).toBe("Suspendido");
  });
});

describe("CUIT escrito", () => {
  it("acepta guiones y espacios", () => {
    expect(normalizarCuitEscrito("30-71234567-8")).toBe("30712345678");
    expect(cuitCompleto("30-71234567-8")).toBe(true);
    expect(cuitCompleto("30-7123456")).toBe(false);
    expect(formatearCuit("30712345678")).toBe("30-71234567-8");
  });
});

describe("acciones según el estado (D2)", () => {
  it("solo se solicita sin vínculo o desde rechazado / cancelado", () => {
    expect(sePuedeSolicitar(null)).toBe(true);
    expect(sePuedeSolicitar("RECHAZADO")).toBe(true);
    expect(sePuedeSolicitar("CANCELADO")).toBe(true);
    expect(sePuedeSolicitar("PENDIENTE")).toBe(false);
    expect(sePuedeSolicitar("APROBADO")).toBe(false);
    expect(sePuedeSolicitar("BLOQUEADO")).toBe(false);
  });
  it("la tienda cancela pendiente, aprobado o suspendido, no bloqueado", () => {
    expect(sePuedeCancelar("PENDIENTE")).toBe(true);
    expect(sePuedeCancelar("APROBADO")).toBe(true);
    expect(sePuedeCancelar("SUSPENDIDO")).toBe(true);
    expect(sePuedeCancelar("BLOQUEADO")).toBe(false);
    expect(sePuedeCancelar("RECHAZADO")).toBe(false);
  });
  it("cambia la sucursal mientras el vínculo siga vivo", () => {
    expect(sePuedeCambiarSucursal("APROBADO")).toBe(true);
    expect(sePuedeCambiarSucursal("BLOQUEADO")).toBe(false);
    expect(sePuedeCambiarSucursal("CANCELADO")).toBe(false);
  });
});

describe("nombreProveedor", () => {
  it("prefiere el nombre de fantasía", () => {
    expect(nombreProveedor({ razonSocial: "Norte S.R.L.", nombreFantasia: "Norte" })).toBe("Norte");
    expect(nombreProveedor({ razonSocial: "Norte S.R.L.", nombreFantasia: null })).toBe("Norte S.R.L.");
  });
});

describe("formatearFechaHora", () => {
  it("usa la hora de Argentina (UTC-3), no la del servidor", () => {
    // 01:30 UTC del 16/12 es 22:30 del 15/12 en Argentina
    expect(formatearFechaHora("2026-12-16T01:30:00.000Z")).toContain("15/12/2026");
    expect(formatearFechaHora("2026-12-16T01:30:00.000Z")).toContain("22:30");
  });
  it("sin fecha, un guion", () => {
    expect(formatearFechaHora(null)).toBe("—");
  });
});
