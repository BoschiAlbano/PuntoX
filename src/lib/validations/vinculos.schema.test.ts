/**
 * Schemas de las rutas del proveedor para vínculos e invitaciones (SPEC-PROV-003).
 */
import { describe, it, expect } from "vitest";
import {
  crearInvitacionSchema,
  estadosQuerySchema,
  idVinculosSchema,
  patchVinculoSchema,
} from "./vinculos.schema";

describe("idVinculosSchema", () => {
  it("acepta número o texto numérico y devuelve texto", () => {
    expect(idVinculosSchema.parse(5)).toBe("5");
    expect(idVinculosSchema.parse(" 12 ")).toBe("12");
  });

  it.each([0, -1, 1.5, "abc", "1e3", "", "0", null])("rechaza %s", (valor) => {
    expect(idVinculosSchema.safeParse(valor).success).toBe(false);
  });
});

describe("estadosQuerySchema", () => {
  it("separa por coma, ignora espacios y repetidos", () => {
    expect(estadosQuerySchema.parse("APROBADO, suspendido,BLOQUEADO,APROBADO")).toEqual([
      "APROBADO",
      "SUSPENDIDO",
      "BLOQUEADO",
    ]);
  });

  it("vacío = todos", () => {
    expect(estadosQuerySchema.parse("")).toEqual([]);
  });

  it("rechaza un estado inexistente", () => {
    expect(estadosQuerySchema.safeParse("APROBADO,OTRO").success).toBe(false);
  });
});

describe("patchVinculoSchema", () => {
  it("acepta una aprobación con cliente existente y condiciones", () => {
    const r = patchVinculoSchema.parse({
      id: 3,
      accion: "APROBAR",
      cliente: { personaClienteId: 9 },
      condiciones: { listaPrecioId: 2, activarCtaCte: true, montoMaximoCtaCte: 1000, diasPlazoPago: 30 },
    });
    expect(r).toMatchObject({ id: "3", accion: "APROBAR", cliente: { personaClienteId: "9" } });
    expect(r.condiciones).toMatchObject({ listaPrecioId: "2", diasPlazoPago: 30 });
  });

  it("acepta crear con datos y `crear: true`", () => {
    const a = patchVinculoSchema.parse({ id: 3, accion: "APROBAR", cliente: { crear: { mail: "a@b.com", localidadId: 4 } } });
    expect(a.cliente).toEqual({ crear: { mail: "a@b.com", localidadId: "4" } });
    const b = patchVinculoSchema.parse({ id: 3, accion: "APROBAR", cliente: { crear: true } });
    expect(b.cliente).toEqual({ crear: {} });
  });

  it("rechaza campos de más, también dentro de cliente y condiciones", () => {
    expect(patchVinculoSchema.safeParse({ id: 3, accion: "RECHAZAR", tenantId: 1 }).success).toBe(false);
    expect(patchVinculoSchema.safeParse({ id: 3, accion: "APROBAR", cliente: { personaClienteId: 1, tenantId: 2 } }).success).toBe(false);
    expect(patchVinculoSchema.safeParse({ id: 3, accion: "APROBAR", condiciones: { otro: 1 } }).success).toBe(false);
  });

  it("rechaza acciones de la tienda y mails inválidos", () => {
    expect(patchVinculoSchema.safeParse({ id: 3, accion: "CANCELAR" }).success).toBe(false);
    expect(patchVinculoSchema.safeParse({ id: 3, accion: "APROBAR", cliente: { crear: { mail: "no-es-mail" } } }).success).toBe(false);
  });

  it("limita el motivo a 500 caracteres y recorta espacios", () => {
    expect(patchVinculoSchema.parse({ id: 1, accion: "SUSPENDER", motivo: "  Mora  " }).motivo).toBe("Mora");
    expect(patchVinculoSchema.safeParse({ id: 1, accion: "SUSPENDER", motivo: "x".repeat(501) }).success).toBe(false);
  });

  it("el plazo de pago va de 0 a 365 días, vacío = sin plazo", () => {
    const plazo = (v: unknown) =>
      patchVinculoSchema.safeParse({ id: 1, accion: "APROBAR", cliente: { crear: true }, condiciones: { diasPlazoPago: v } });
    expect(plazo(0).success).toBe(true);
    expect(plazo("").success).toBe(true);
    expect(plazo(366).success).toBe(false);
    expect(plazo(-1).success).toBe(false);
  });
});

describe("crearInvitacionSchema", () => {
  it("acepta los tres canales", () => {
    for (const canal of ["WHATSAPP", "EMAIL", "LINK"]) {
      expect(crearInvitacionSchema.safeParse({ personaClienteId: 1, canal }).success).toBe(true);
    }
  });

  it("rechaza canal inválido, falta de cliente y campos de más", () => {
    expect(crearInvitacionSchema.safeParse({ personaClienteId: 1, canal: "SMS" }).success).toBe(false);
    expect(crearInvitacionSchema.safeParse({ canal: "LINK" }).success).toBe(false);
    expect(crearInvitacionSchema.safeParse({ personaClienteId: 1, canal: "LINK", tenantId: 1 }).success).toBe(false);
  });
});
