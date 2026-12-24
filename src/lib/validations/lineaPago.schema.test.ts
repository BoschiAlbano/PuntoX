import { describe, expect, it } from "vitest";
import { lineaPagoSchema } from "./lineaPago.schema";

const venta = lineaPagoSchema("VENTA");
const errores = (valor: unknown, schema = venta) => {
  const r = schema.safeParse(valor);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("lineaPagoSchema", () => {
  it("acepta la línea mínima y la de tarjeta sin etiqueta", () => {
    expect(errores({ tipoPago: 5, monto: 85000 })).toEqual([]);
    expect(errores({ tipoPago: 2, monto: 1, tipoTarjeta: "DEBITO", tarjetaId: null })).toEqual([]);
  });
  it("rechaza numeroTarjeta y cualquier campo desconocido, con su nombre y sin el valor", () => {
    const [mensaje] = errores({ tipoPago: 2, monto: 1, tipoTarjeta: "CREDITO", numeroTarjeta: "4111111111111111", cvv: "123" });
    expect(mensaje).toBe("Campo no admitido en el pago: numeroTarjeta, cvv");
  });
  it("rechaza un número de tarjeta en el cupón sin repetirlo", () => {
    const r = venta.safeParse({ tipoPago: 2, monto: 1, tipoTarjeta: "CREDITO", cuponPago: "4111 1111 1111 1111" });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).not.toContain("4111");
  });
  it("controla importe, cuotas y subtipo", () => {
    expect(errores({ tipoPago: 1, monto: 0 })).toHaveLength(1);
    expect(errores({ tipoPago: 2, monto: 1, tipoTarjeta: "CREDITO", cantidadCuotas: 0 })).toHaveLength(1);
    expect(errores({ tipoPago: 2, monto: 1, tipoTarjeta: "PREPAGA" })).toContain("El tipo de tarjeta tiene que ser crédito o débito");
  });
  it("aplica las reglas de la operación", () => {
    expect(errores({ tipoPago: 4, monto: 1 }, lineaPagoSchema("GASTO"))).toHaveLength(1);
    expect(errores({ tipoPago: 2, monto: 1 }, lineaPagoSchema("GASTO", { exigirSubtipo: false }))).toEqual([]);
  });
});
