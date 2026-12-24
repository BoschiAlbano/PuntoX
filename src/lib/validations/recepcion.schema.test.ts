import { describe, expect, it } from "vitest";
import { recepcionPedidoSchema, registrarPagoSchema } from "./recepcion.schema";

const errores = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.path.join("."));

describe("pagos de la recepción (SPEC-PAGO-001)", () => {
  it.each([
    ["tarjetaId", 9],
    ["cuponPago", "A-1"],
    ["cantidadCuotas", 3],
    ["plataformaPagoId", 4],
  ])("rechaza %s, que antes se descartaba en silencio", (campo, valor) => {
    const linea = { tipoPago: 2, monto: 100, tipoTarjeta: "CREDITO", [campo]: valor };
    expect(errores(registrarPagoSchema.safeParse({ formasPago: [linea] }))).toEqual([`formasPago.0.${campo}`]);
    expect(errores(recepcionPedidoSchema.safeParse({ formasPago: [linea] }))).toContain(`formasPago.0.${campo}`);
  });

  it("rechaza elegir un cheque y acepta el medio solo", () => {
    expect(errores(registrarPagoSchema.safeParse({ formasPago: [{ tipoPago: 3, monto: 100, chequeId: 1 }] }))).toEqual([
      "formasPago.0.chequeId",
    ]);
    expect(errores(registrarPagoSchema.safeParse({ formasPago: [{ tipoPago: 5, monto: 100 }] }))).toEqual([]);
  });
});
