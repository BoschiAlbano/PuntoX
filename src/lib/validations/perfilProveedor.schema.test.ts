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

  describe("campos de pedidos (PROV-005)", () => {
    it("acepta cada campo por separado", () => {
      expect(perfilProveedorSchema.parse({ montoMinimoPedido: 50000 })).toEqual({ montoMinimoPedido: 50000 });
      expect(perfilProveedorSchema.parse({ aceptaContraEntrega: false })).toEqual({ aceptaContraEntrega: false });
      expect(perfilProveedorSchema.parse({ aceptaAnticipado: true })).toEqual({ aceptaAnticipado: true });
      expect(perfilProveedorSchema.parse({ diasToleranciaDeudaVencida: 5 })).toEqual({ diasToleranciaDeudaVencida: 5 });
      expect(perfilProveedorSchema.parse({ revisarTodosLosPedidos: true })).toEqual({ revisarTodosLosPedidos: true });
      expect(perfilProveedorSchema.parse({ permiteRetiro: true })).toEqual({ permiteRetiro: true });
    });

    it("un false o un 0 cuentan como dato (no es 'sin campos')", () => {
      expect(perfilProveedorSchema.safeParse({ permiteRetiro: false }).success).toBe(true);
      expect(perfilProveedorSchema.safeParse({ montoMinimoPedido: 0 }).success).toBe(true);
      expect(perfilProveedorSchema.safeParse({ diasToleranciaDeudaVencida: 0 }).success).toBe(true);
    });

    it("el monto mínimo se redondea a 2 decimales y rechaza negativos, texto y excesos", () => {
      expect(perfilProveedorSchema.parse({ montoMinimoPedido: 1234.567 })).toEqual({ montoMinimoPedido: 1234.57 });
      expect(perfilProveedorSchema.safeParse({ montoMinimoPedido: -1 }).success).toBe(false);
      expect(perfilProveedorSchema.safeParse({ montoMinimoPedido: "100" }).success).toBe(false);
      expect(perfilProveedorSchema.safeParse({ montoMinimoPedido: 1e15 }).success).toBe(false);
      expect(perfilProveedorSchema.safeParse({ montoMinimoPedido: Number.NaN }).success).toBe(false);
    });

    it.each([-1, 1.5, 366, "3", null])("rechaza días de tolerancia inválidos (%s)", (valor) => {
      expect(perfilProveedorSchema.safeParse({ diasToleranciaDeudaVencida: valor }).success).toBe(false);
    });

    it.each(["aceptaContraEntrega", "aceptaAnticipado", "revisarTodosLosPedidos", "permiteRetiro"])(
      "%s solo acepta booleanos",
      (campo) => {
        expect(perfilProveedorSchema.safeParse({ [campo]: "true" }).success).toBe(false);
        expect(perfilProveedorSchema.safeParse({ [campo]: 1 }).success).toBe(false);
      },
    );

    it("días de vigencia de la reserva: 0 a 30, enteros (PROV-006 D11)", () => {
      expect(perfilProveedorSchema.parse({ diasVigenciaReserva: 0 })).toEqual({ diasVigenciaReserva: 0 });
      expect(perfilProveedorSchema.parse({ diasVigenciaReserva: 30 })).toEqual({ diasVigenciaReserva: 30 });
      for (const valor of [-1, 31, 1.5, "3", null, Number.NaN]) {
        expect(perfilProveedorSchema.safeParse({ diasVigenciaReserva: valor }).success).toBe(false);
      }
    });

    it("el último número de pedido no se edita: rechazado por el modo estricto", () => {
      expect(perfilProveedorSchema.safeParse({ ultimoNumeroPedido: 0 }).success).toBe(false);
      expect(perfilProveedorSchema.safeParse({ permiteRetiro: true, UltimoNumeroPedido: 5 }).success).toBe(false);
    });
  });
});

describe("perfilProveedorSchema: directorio (SPEC-PROV-011)", () => {
  it("acepta mostrarEnDirectorio y preciosPublicos", () => {
    expect(
      perfilProveedorSchema.parse({ mostrarEnDirectorio: true, preciosPublicos: "LISTA_POR_DEFECTO" }),
    ).toEqual({ mostrarEnDirectorio: true, preciosPublicos: "LISTA_POR_DEFECTO" });
  });

  it("rechaza un modo de precios desconocido y un estado de verificación en el body", () => {
    expect(perfilProveedorSchema.safeParse({ preciosPublicos: "TODOS" }).success).toBe(false);
    expect(perfilProveedorSchema.safeParse({ estadoVerificacion: "VERIFICADO" }).success).toBe(false);
  });
});
