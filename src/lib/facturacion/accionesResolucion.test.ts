import { describe, it, expect } from "vitest";
import { ACCIONES_RESOLUCION, MOTIVO_MAX, MOTIVO_MIN } from "./accionesResolucion";
import {
  ACCIONES_RESOLUCION as ACCIONES_DEL_SERVICIO,
  MOTIVO_RESOLUCION_MIN,
} from "./recuperacion";
import { resolverInconsistenciaSchema } from "@/lib/validations/resolverInconsistencia.schema";

describe("accionesResolucion (módulo compartido)", () => {
  it("define las dos únicas acciones permitidas y el largo del motivo", () => {
    expect([...ACCIONES_RESOLUCION]).toEqual(["REVERIFICAR_Y_CONSOLIDAR", "DERIVAR_A_SOPORTE"]);
    expect(MOTIVO_MIN).toBe(10);
    expect(MOTIVO_MAX).toBe(500);
  });

  it("el servicio de recuperación usa los mismos valores (no los duplica)", () => {
    expect(ACCIONES_DEL_SERVICIO).toBe(ACCIONES_RESOLUCION);
    expect(MOTIVO_RESOLUCION_MIN).toBe(MOTIVO_MIN);
  });

  it("el esquema Zod acepta el largo justo y rechaza los extremos", () => {
    const base = { accion: "DERIVAR_A_SOPORTE" as const };
    expect(resolverInconsistenciaSchema.safeParse({ ...base, motivo: "x".repeat(MOTIVO_MIN) }).success).toBe(true);
    expect(resolverInconsistenciaSchema.safeParse({ ...base, motivo: "x".repeat(MOTIVO_MIN - 1) }).success).toBe(false);
    expect(resolverInconsistenciaSchema.safeParse({ ...base, motivo: "x".repeat(MOTIVO_MAX) }).success).toBe(true);
    expect(resolverInconsistenciaSchema.safeParse({ ...base, motivo: "x".repeat(MOTIVO_MAX + 1) }).success).toBe(false);
    expect(
      resolverInconsistenciaSchema.safeParse({ accion: "CARGAR_CAE", motivo: "x".repeat(20) }).success,
    ).toBe(false);
  });
});
