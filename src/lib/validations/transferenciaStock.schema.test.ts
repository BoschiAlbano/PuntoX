import { describe, expect, it } from "vitest";
import { accionTransferenciaSchema, crearTransferenciaSchema } from "./transferenciaStock.schema";

const borrador = (renglones: unknown[]) => ({ sucursalDestinoId: 2, observacion: "  ", renglones });

describe("esquemas de transferencias (SPEC-STOCK-001)", () => {
  it("redondea a 3 decimales y deja la observación vacía en null", () => {
    const r = crearTransferenciaSchema.parse(borrador([{ articuloId: 1, cantidad: 1.23456 }]));
    expect(r).toEqual({ sucursalDestinoId: 2, observacion: null, renglones: [{ articuloId: 1, cantidad: 1.235 }] });
  });

  it.each([
    ["sin renglones", []],
    ["cantidad 0", [{ articuloId: 1, cantidad: 0 }]],
    ["cantidad que redondea a 0", [{ articuloId: 1, cantidad: 0.0004 }]],
    ["cantidad negativa", [{ articuloId: 1, cantidad: -1 }]],
    ["artículo repetido", [{ articuloId: 1, cantidad: 1 }, { articuloId: 1, cantidad: 2 }]],
    ["más de 300", Array.from({ length: 301 }, (_, i) => ({ articuloId: i + 1, cantidad: 1 }))],
  ])("rechaza %s", (_, renglones) => {
    expect(crearTransferenciaSchema.safeParse(borrador(renglones)).success).toBe(false);
  });

  it("recibir acepta 0 y rechaza negativos; una acción desconocida no pasa", () => {
    const recibir = (cantidadRecibida: number) =>
      accionTransferenciaSchema.safeParse({ accion: "RECIBIR", renglones: [{ articuloId: 1, cantidadRecibida }] }).success;
    expect(recibir(0)).toBe(true);
    expect(recibir(-1)).toBe(false);
    expect(accionTransferenciaSchema.safeParse({ accion: "BORRAR" }).success).toBe(false);
  });
});
