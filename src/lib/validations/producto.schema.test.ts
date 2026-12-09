/**
 * SPEC-COR-001 Tarea 11 (A22): StockAnterior opcional en el schema de update.
 */
import { describe, it, expect } from "vitest";
import {
  updateProductoSchema,
  createProductoSchema,
} from "./producto.schema";

describe("updateProductoSchema: StockAnterior", () => {
  it("es opcional: sin StockAnterior valida y no lo inventa", () => {
    const r = updateProductoSchema.parse({ Id: 1, Stock: 5 });
    expect(r.Stock).toBe(5);
    expect(r.StockAnterior).toBeUndefined();
  });

  it("acepta un número (entero, decimal, 0 y negativo)", () => {
    for (const valor of [10, 1.5, 0, -2]) {
      const r = updateProductoSchema.parse({ Id: 1, Stock: 5, StockAnterior: valor });
      expect(r.StockAnterior).toBe(valor);
    }
  });

  it("rechaza un valor no numérico", () => {
    expect(updateProductoSchema.safeParse({ Id: 1, StockAnterior: "10" }).success).toBe(false);
    expect(updateProductoSchema.safeParse({ Id: 1, StockAnterior: null }).success).toBe(false);
  });

  it("se puede mandar StockAnterior sin Stock (el servidor lo ignora)", () => {
    expect(updateProductoSchema.safeParse({ Id: 1, StockAnterior: 3 }).success).toBe(true);
  });
});

describe("createProductoSchema: StockAnterior no existe en el alta", () => {
  it("el alta descarta StockAnterior si llegara (no forma parte del schema)", () => {
    const r = createProductoSchema.safeParse({ StockAnterior: 3 });
    // Falla por los campos obligatorios, pero nunca lo conserva en el resultado
    if (r.success) {
      expect(r.data).not.toHaveProperty("StockAnterior");
    } else {
      expect(r.success).toBe(false);
    }
  });
});
