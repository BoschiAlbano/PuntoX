import { describe, it, expect } from "vitest";
import {
  ESTADOS_VISIBLES_FISCALES,
  estadoVisibleDe,
  type EstadoVisibleFiscal,
} from "./estadoVisible";

/**
 * Mapeo de §8.1 de SPEC-FISC-003: subestado técnico -> estado visible.
 */
describe("estadoVisibleDe", () => {
  const fe = (EstadoTecnico: string, extra: Record<string, unknown> = {}) => ({
    Estado: "PENDIENTE",
    EstadoTecnico,
    CAE: null,
    CbteNumero: null,
    ...extra,
  });

  it("expone exactamente los ocho estados visibles de la spec", () => {
    expect([...ESTADOS_VISIBLES_FISCALES]).toEqual([
      "Sí",
      "No",
      "Pendiente",
      "Procesando",
      "Rechazada",
      "Por verificar",
      "Inconsistente",
      "No aplica",
    ]);
  });

  it.each<[string, Record<string, unknown>, EstadoVisibleFiscal]>([
    ["NO_FISCAL", {}, "No aplica"],
    ["HISTORICO_OTRA_MODALIDAD", {}, "No aplica"],
    ["NO_SOLICITADA", {}, "No"],
    ["ERROR_PREVALIDACION", {}, "No"],
    ["HISTORICO_SIN_EVIDENCIA", {}, "No"],
    ["PENDIENTE_PROCESAMIENTO", {}, "Pendiente"],
    ["SOLICITANDO", { CbteNumero: 7 }, "Procesando"],
    ["RESULTADO_INCIERTO", { CbteNumero: 7 }, "Por verificar"],
    ["RECHAZO_ARCA_CONFIRMADO", { Estado: "RECHAZADO" }, "Rechazada"],
    ["AUTORIZADO", { Estado: "AUTORIZADO", CAE: "75123456789012", CbteNumero: 7 }, "Sí"],
    ["INCONSISTENTE", { CbteNumero: 7 }, "Inconsistente"],
  ])("%s -> %s", (tecnico, extra, esperado) => {
    expect(estadoVisibleDe(fe(tecnico, extra))).toBe(esperado);
  });

  describe("sin factura electrónica", () => {
    it("un comprobante sujeto a CAE que todavía no se solicitó es 'No'", () => {
      expect(estadoVisibleDe(null)).toBe("No");
      expect(estadoVisibleDe(undefined)).toBe("No");
    });

    it("si el comprobante no requiere ARCA, es 'No aplica'", () => {
      expect(estadoVisibleDe(null, { requiereArca: false })).toBe("No aplica");
    });
  });

  describe("SOLICITANDO según el lease de la serie", () => {
    it("lease vigente o sin dato: 'Procesando'", () => {
      expect(estadoVisibleDe(fe("SOLICITANDO"), { leaseVigente: true })).toBe("Procesando");
      expect(estadoVisibleDe(fe("SOLICITANDO"))).toBe("Procesando");
    });

    it("lease vencido (sin dueño vivo): 'Por verificar'", () => {
      expect(estadoVisibleDe(fe("SOLICITANDO"), { leaseVigente: false })).toBe("Por verificar");
    });

    it("el lease no cambia el resto de los estados", () => {
      expect(estadoVisibleDe(fe("RESULTADO_INCIERTO"), { leaseVigente: true })).toBe("Por verificar");
      expect(estadoVisibleDe(fe("NO_SOLICITADA"), { leaseVigente: false })).toBe("No");
    });
  });

  describe("filas históricas sin subestado confiable (FIS-D12, §11)", () => {
    it("PENDIENTE con número es una solicitud posiblemente enviada: 'Por verificar'", () => {
      expect(estadoVisibleDe(fe("HISTORICO_SIN_EVIDENCIA", { CbteNumero: 12 }))).toBe("Por verificar");
    });

    it("PENDIENTE sin número: 'No'", () => {
      expect(estadoVisibleDe(fe("HISTORICO_SIN_EVIDENCIA"))).toBe("No");
    });

    it("RECHAZADO sin evidencia (sintético): 'No', nunca 'Rechazada'", () => {
      expect(
        estadoVisibleDe(fe("HISTORICO_SIN_EVIDENCIA", { Estado: "RECHAZADO", CbteNumero: 25 })),
      ).toBe("No");
    });

    it("una FE autorizada con CAE es 'Sí' aunque el subestado sea el del default histórico", () => {
      expect(
        estadoVisibleDe(
          fe("HISTORICO_SIN_EVIDENCIA", { Estado: "AUTORIZADO", CAE: "75123456789012", CbteNumero: 3 }),
        ),
      ).toBe("Sí");
    });

    it("un subestado desconocido o ausente se trata como histórico", () => {
      expect(estadoVisibleDe({ Estado: "PENDIENTE", CbteNumero: 4 })).toBe("Por verificar");
      expect(estadoVisibleDe({ Estado: "PENDIENTE", EstadoTecnico: "OTRO" })).toBe("No");
    });
  });
});
