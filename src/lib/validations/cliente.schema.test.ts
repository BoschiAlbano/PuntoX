/**
 * Tests del plazo de pago del cliente (SPEC-CTA-001, D1).
 */
import { describe, it, expect } from "vitest";
import {
  createClienteSchema,
  updateClienteSchema,
  diasPlazoPagoSchema,
} from "./cliente.schema";

const alta = {
  Nombre: "Ana",
  Apellido: "Paz",
  Direccion: "Calle 1",
  Mail: "ana@test.com",
  LocalidadId: 1,
  CondicionIvaId: 1,
};

describe("DiasPlazoPago", () => {
  it.each([0, 1, 30, 365])("acepta %i", (dias) => {
    expect(diasPlazoPagoSchema.safeParse(dias).success).toBe(true);
    expect(createClienteSchema.parse({ ...alta, DiasPlazoPago: dias }).DiasPlazoPago).toBe(dias);
    expect(updateClienteSchema.parse({ Id: 1, DiasPlazoPago: dias }).DiasPlazoPago).toBe(dias);
  });

  it.each([null, ""])("el vacío (%j) queda en null", (vacio) => {
    expect(createClienteSchema.parse({ ...alta, DiasPlazoPago: vacio }).DiasPlazoPago).toBeNull();
    expect(updateClienteSchema.parse({ Id: 1, DiasPlazoPago: vacio }).DiasPlazoPago).toBeNull();
  });

  it("si no viene queda undefined (en la edición, no se toca)", () => {
    expect(createClienteSchema.parse(alta).DiasPlazoPago).toBeUndefined();
    expect(updateClienteSchema.parse({ Id: 1 }).DiasPlazoPago).toBeUndefined();
  });

  it.each([366, 1000, -1, 1.5, "30", "abc", true])("rechaza %j", (valor) => {
    expect(createClienteSchema.safeParse({ ...alta, DiasPlazoPago: valor }).success).toBe(false);
    expect(updateClienteSchema.safeParse({ Id: 1, DiasPlazoPago: valor }).success).toBe(false);
  });
});
