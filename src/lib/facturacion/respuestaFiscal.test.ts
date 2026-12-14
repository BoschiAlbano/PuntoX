/**
 * Tests del bloque fiscal uniforme (SPEC-FISC-003 T11): estado real, mensajes en
 * español y campos de compatibilidad (`arcaStatus`, `arcaErrores`).
 */
import { describe, it, expect } from "vitest";
import {
  arcaStatusCompat,
  construirRespuestaFiscal,
  detalleDeArca,
  respuestaFiscalSinEnvio,
} from "./respuestaFiscal";
import { ESTADOS_VISIBLES_FISCALES } from "./estadoVisible";

describe("arcaStatusCompat", () => {
  it.each([
    ["Sí", "AUTORIZADO"],
    ["Rechazada", "RECHAZADO"],
    ["Por verificar", "PENDIENTE"],
    ["Procesando", "PENDIENTE"],
    ["Pendiente", "PENDIENTE"],
    ["Inconsistente", "PENDIENTE"],
    ["No", "PENDIENTE"],
    ["No aplica", null],
  ] as const)("%s -> %s (sólo un rechazo confirmado es RECHAZADO)", (estado, esperado) => {
    expect(arcaStatusCompat(estado)).toBe(esperado);
  });

  it("cubre los ocho estados visibles", () => {
    for (const e of ESTADOS_VISIBLES_FISCALES) expect(() => arcaStatusCompat(e)).not.toThrow();
  });
});

describe("detalleDeArca", () => {
  it("une errores y observaciones, sin vacíos ni puntos finales", () => {
    expect(detalleDeArca({ errores: "10016: fecha.", observaciones: " fuera de rango " })).toBe(
      "10016: fecha | fuera de rango",
    );
  });
  it("sin nada devuelve undefined", () => {
    expect(detalleDeArca({ errores: "", observaciones: undefined })).toBeUndefined();
  });
});

describe("construirRespuestaFiscal", () => {
  it("autorizada: expone cae y número, sin motivo ni detalle", () => {
    const { fiscal, compat } = construirRespuestaFiscal(
      {
        success: true,
        estadoVisible: "Sí",
        cae: "123",
        caeFchVto: "2026-12-21",
        cbteNumero: 8,
        intentoId: 3n,
        motivo: "RECHAZO_ARCA",
      },
      "venta",
    );
    expect(fiscal).toEqual({
      estadoVisible: "Sí",
      mensaje: "La venta quedó registrada y la factura fue autorizada por ARCA.",
      cae: "123",
      cbteNumero: 8,
      intentoId: 3,
    });
    expect(compat).toEqual({
      arcaStatus: "AUTORIZADO",
      cae: "123",
      caeFchVto: "2026-12-21",
      cbteNumero: 8,
      arcaErrores: undefined,
    });
  });

  it("por verificar: nunca expone un número reservado como si fuera el autorizado", () => {
    const { fiscal, compat } = construirRespuestaFiscal(
      {
        success: false,
        estadoVisible: "Por verificar",
        cbteNumero: 99,
        errores: "timeout",
        motivo: "RESULTADO_INCIERTO",
      },
      "venta",
    );
    expect(fiscal.cbteNumero).toBeUndefined();
    expect(fiscal.cae).toBeUndefined();
    expect(fiscal.mensaje).toBe(
      "La venta quedó registrada; la factura quedó por verificar en ARCA. No la vuelvas a emitir: verificala desde Caja.",
    );
    expect(compat.arcaStatus).toBe("PENDIENTE");
    expect(compat.cbteNumero).toBeUndefined();
  });

  it("rechazada: el mensaje lleva el detalle de ARCA", () => {
    const { fiscal, compat } = construirRespuestaFiscal(
      { success: false, estadoVisible: "Rechazada", errores: "10016: fecha", observaciones: "obs" },
      "nota-credito",
    );
    expect(fiscal.mensaje).toBe(
      "La nota de crédito quedó registrada, pero ARCA rechazó la nota de crédito: 10016: fecha | obs. Corregí lo que corresponda y reprocesala desde Caja.",
    );
    expect(compat).toMatchObject({ arcaStatus: "RECHAZADO", arcaErrores: "10016: fecha | obs" });
  });

  it("sin estado visible (no debería pasar) nunca inventa un rechazo", () => {
    expect(construirRespuestaFiscal({ success: false }, "cobro").fiscal.estadoVisible).toBe(
      "Por verificar",
    );
    expect(construirRespuestaFiscal({ success: true }, "cobro").fiscal.estadoVisible).toBe("Sí");
  });

  it.each([
    ["Procesando", "se está autorizando en ARCA"],
    ["Pendiente", "quedó pendiente de autorización en ARCA"],
    ["Inconsistente", "quedó inconsistente con ARCA"],
    ["No", "no se autorizó en ARCA"],
  ] as const)("%s: mensaje claro", (estado, texto) => {
    const { fiscal } = construirRespuestaFiscal(
      { success: false, estadoVisible: estado },
      "nota-debito",
    );
    expect(fiscal.mensaje).toContain(texto);
    expect(fiscal.mensaje).toMatch(/^La nota de débito quedó registrada/);
  });
});

describe("respuestaFiscalSinEnvio", () => {
  it("No aplica: sin detalle de error y arcaStatus null", () => {
    const { fiscal, compat } = respuestaFiscalSinEnvio("venta", "No aplica");
    expect(fiscal.estadoVisible).toBe("No aplica");
    expect(fiscal.mensaje).toBe(
      "La venta quedó registrada. Este comprobante no requiere autorización de ARCA.",
    );
    expect(compat).toEqual({ arcaStatus: null, arcaErrores: undefined });
  });

  it("No con detalle: lo muestra en el mensaje y en arcaErrores", () => {
    const { fiscal, compat } = respuestaFiscalSinEnvio("cobro", "No", { detalle: "sin sucursal" });
    expect(fiscal.mensaje).toContain("no se autorizó en ARCA: sin sucursal");
    expect(compat).toEqual({ arcaStatus: "PENDIENTE", arcaErrores: "sin sucursal" });
  });

  it("acepta un mensaje propio", () => {
    expect(respuestaFiscalSinEnvio("venta", "No", { mensaje: "hola" }).fiscal.mensaje).toBe("hola");
  });
});
