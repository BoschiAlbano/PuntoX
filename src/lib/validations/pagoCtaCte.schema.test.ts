/**
 * Schema del cobro de cuenta corriente (SPEC-CTA-001, D8 y PD8).
 */
import { describe, it, expect } from "vitest";
import { pagoCtaCteSchema } from "./pagoCtaCte.schema";

const bodyValido = {
  clienteId: 1,
  monto: 100,
  formasPago: [{ tipoPago: 1, monto: 100 }],
};

describe("pagoCtaCteSchema", () => {
  it("acepta un body válido sin factura elegida", () => {
    const r = pagoCtaCteSchema.safeParse(bodyValido);
    expect(r.success).toBe(true);
    expect(r.success && r.data.facturaImputadaId).toBeUndefined();
  });

  it("acepta facturaImputadaId entero positivo", () => {
    const r = pagoCtaCteSchema.safeParse({ ...bodyValido, facturaImputadaId: 42 });
    expect(r.success).toBe(true);
    expect(r.success && r.data.facturaImputadaId).toBe(42);
  });

  it.each([0, -1, 1.5, "42", null])("rechaza facturaImputadaId %j", (facturaImputadaId) => {
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, facturaImputadaId }).success).toBe(false);
  });

  it("rechaza esperaFactura (solo lo usan los flujos del portal, PD8)", () => {
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, esperaFactura: true }).success).toBe(false);
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, esperaFactura: false }).success).toBe(false);
  });

  it.each(["tenantId", "TenantId", "usuarioId", "sucursalId", "cajaId", "cualquierCosa"])(
    "rechaza el campo de más %s (strict)",
    (campo) => {
      expect(pagoCtaCteSchema.safeParse({ ...bodyValido, [campo]: 999 }).success).toBe(false);
    },
  );

  it("rechaza el monto excesivo, el no positivo y las formas de pago vacías", () => {
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, monto: 1e15 }).success).toBe(false);
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, monto: 0 }).success).toBe(false);
    expect(pagoCtaCteSchema.safeParse({ ...bodyValido, formasPago: [] }).success).toBe(false);
  });
});
