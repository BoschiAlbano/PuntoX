import { describe, it, expect } from "vitest";
import { crearDevolucionSchema, consultaDevolucionSchema } from "./devolucion.schema";
import { FORMAS_DEVOLUCION_NOTA_CREDITO } from "./notaCredito.schema";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

const valido = {
  comprobanteId: 7,
  items: [{ detalleId: 1, cantidad: 2 }],
  tipoPago: TIPO_PAGO.EFECTIVO,
};

describe("crearDevolucionSchema", () => {
  it("acepta un pedido válido y convierte el comprobanteId", () => {
    expect(crearDevolucionSchema.parse({ ...valido, comprobanteId: "7" }).comprobanteId).toBe(7);
  });

  it("acepta cada forma de devolución de la Nota de Crédito", () => {
    for (const tipoPago of FORMAS_DEVOLUCION_NOTA_CREDITO) {
      const tarjeta = tipoPago === 2 ? { tipoTarjeta: "CREDITO" } : {};
      expect(crearDevolucionSchema.safeParse({ ...valido, tipoPago, ...tarjeta }).success).toBe(true);
    }
  });

  it("rechaza una forma de devolución inexistente", () => {
    const r = crearDevolucionSchema.safeParse({ ...valido, tipoPago: 999 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Forma de devolución inválida");
  });

  it("pide al menos un renglón", () => {
    const r = crearDevolucionSchema.safeParse({ ...valido, items: [] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Elegí al menos un producto para devolver");
  });

  it("rechaza cantidad cero o negativa", () => {
    for (const cantidad of [0, -1]) {
      const r = crearDevolucionSchema.safeParse({ ...valido, items: [{ detalleId: 1, cantidad }] });
      expect(r.success).toBe(false);
      expect(r.error?.issues[0].message).toBe("La cantidad tiene que ser mayor a cero");
    }
  });

  it("rechaza ids inválidos y más de 500 renglones", () => {
    expect(crearDevolucionSchema.safeParse({ ...valido, comprobanteId: 0 }).success).toBe(false);
    expect(
      crearDevolucionSchema.safeParse({ ...valido, items: [{ detalleId: 1.5, cantidad: 1 }] }).success,
    ).toBe(false);
    const muchos = Array.from({ length: 501 }, (_, i) => ({ detalleId: i + 1, cantidad: 1 }));
    expect(crearDevolucionSchema.safeParse({ ...valido, items: muchos }).success).toBe(false);
  });
});

describe("consultaDevolucionSchema", () => {
  it("convierte el id de la query", () => {
    expect(consultaDevolucionSchema.parse({ comprobanteId: "12" }).comprobanteId).toBe(12);
  });

  it("rechaza ausente, no numérico o no positivo", () => {
    for (const comprobanteId of [null, undefined, "abc", "0", "-3", "1.5"]) {
      expect(consultaDevolucionSchema.safeParse({ comprobanteId }).success).toBe(false);
    }
  });
});
