import { describe, it, expect } from "vitest";
import { perfilProveedorSchema } from "./perfilProveedor.schema";

describe("perfilProveedorSchema", () => {
  it("acepta solo la descripción, recortada", () => {
    expect(perfilProveedorSchema.parse({ descripcion: "  Hola  " })).toEqual({ descripcion: "Hola" });
  });

  it("una descripción vacía o de espacios pasa a null", () => {
    expect(perfilProveedorSchema.parse({ descripcion: "" })).toEqual({ descripcion: null });
    expect(perfilProveedorSchema.parse({ descripcion: "   " })).toEqual({ descripcion: null });
  });

  it("acepta descripción null (borra) y solo el depósito", () => {
    expect(perfilProveedorSchema.parse({ descripcion: null })).toEqual({ descripcion: null });
    expect(perfilProveedorSchema.parse({ depositoPedidosId: 4 })).toEqual({ depositoPedidosId: 4 });
  });

  it("rechaza una descripción de más de 1000 caracteres (1000 sí)", () => {
    expect(perfilProveedorSchema.safeParse({ descripcion: "a".repeat(1000) }).success).toBe(true);
    expect(perfilProveedorSchema.safeParse({ descripcion: "a".repeat(1001) }).success).toBe(false);
  });

  it.each([0, -1, 1.5, "3", null])("rechaza un depósito inválido (%s)", (valor) => {
    expect(perfilProveedorSchema.safeParse({ depositoPedidosId: valor }).success).toBe(false);
  });

  it("rechaza el cuerpo sin ningún campo", () => {
    expect(perfilProveedorSchema.safeParse({}).success).toBe(false);
  });

  it("es estricto: rechaza campos de más, como tenantId", () => {
    expect(perfilProveedorSchema.safeParse({ descripcion: "x", tenantId: 9 }).success).toBe(false);
    expect(perfilProveedorSchema.safeParse({ descripcion: "x", TenantId: 9 }).success).toBe(false);
  });

  it("rechaza lo que no es un objeto", () => {
    expect(perfilProveedorSchema.safeParse(null).success).toBe(false);
    expect(perfilProveedorSchema.safeParse("x").success).toBe(false);
  });
});
