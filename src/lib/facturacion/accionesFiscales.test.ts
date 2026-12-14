import { describe, it, expect } from "vitest";
import { ESTADOS_VISIBLES_FISCALES } from "./estadoVisible";
import {
  accionesFiscalesDe,
  esSerieAguardandoVerificacion,
  estadoVisibleDeMovimiento,
  permisosFiscalesDe,
} from "./accionesFiscales";

const TODO = { puedeLeer: true, puedeEscribir: true };
const SOLO_LEER = { puedeLeer: true, puedeEscribir: false };
const NADA = { puedeLeer: false, puedeEscribir: false };

describe("permisosFiscalesDe", () => {
  it("ADMINISTRADOR y SUPERADMIN tienen todo sin permisos explícitos", () => {
    expect(permisosFiscalesDe({ isAdministrador: true, permissions: [] })).toEqual(TODO);
    expect(permisosFiscalesDe({ isSuperAdmin: true, permissions: [] })).toEqual(TODO);
  });

  it("un empleado tiene lo que dice su permiso, y :set no implica :get", () => {
    expect(permisosFiscalesDe({ permissions: ["comprobantes:get"] })).toEqual(SOLO_LEER);
    expect(permisosFiscalesDe({ permissions: ["comprobantes:set"] })).toEqual({
      puedeLeer: false,
      puedeEscribir: true,
    });
    expect(permisosFiscalesDe({ permissions: ["ventas:set"] })).toEqual(NADA);
    expect(permisosFiscalesDe({ permissions: null })).toEqual(NADA);
  });
});

describe("accionesFiscalesDe", () => {
  it("No y Rechazada: Autorizar solo con comprobantes:set", () => {
    for (const estado of ["No", "Rechazada"] as const) {
      expect(accionesFiscalesDe(estado, TODO)).toEqual(["autorizar"]);
      expect(accionesFiscalesDe(estado, SOLO_LEER)).toEqual([]);
      expect(accionesFiscalesDe(estado, NADA)).toEqual([]);
    }
  });

  it("Por verificar: Verificar con :get y Recuperar con :set", () => {
    expect(accionesFiscalesDe("Por verificar", TODO)).toEqual(["verificar", "recuperar"]);
    expect(accionesFiscalesDe("Por verificar", SOLO_LEER)).toEqual(["verificar"]);
    expect(accionesFiscalesDe("Por verificar", { puedeLeer: false, puedeEscribir: true })).toEqual([
      "recuperar",
    ]);
    expect(accionesFiscalesDe("Por verificar", NADA)).toEqual([]);
  });

  it("Inconsistente: solo Verificar (resolver es de supervisión, no de Caja)", () => {
    expect(accionesFiscalesDe("Inconsistente", TODO)).toEqual(["verificar"]);
    expect(accionesFiscalesDe("Inconsistente", NADA)).toEqual([]);
  });

  it("Sí, Procesando, Pendiente y No aplica no tienen acciones, ni con todos los permisos", () => {
    for (const estado of ["Sí", "Procesando", "Pendiente", "No aplica"] as const) {
      expect(accionesFiscalesDe(estado, TODO)).toEqual([]);
    }
  });

  it("cubre los 8 estados visibles", () => {
    for (const estado of ESTADOS_VISIBLES_FISCALES) {
      expect(Array.isArray(accionesFiscalesDe(estado, TODO))).toBe(true);
    }
  });
});

describe("estadoVisibleDeMovimiento", () => {
  it("un comprobante que no va a ARCA es No aplica, aunque tenga factura", () => {
    expect(estadoVisibleDeMovimiento(null, false)).toBe("No aplica");
    expect(estadoVisibleDeMovimiento({ Estado: "AUTORIZADO", CAE: "1" }, false)).toBe("No aplica");
  });

  it("sin factura electrónica, sujeto a ARCA: No", () => {
    expect(estadoVisibleDeMovimiento(null, true)).toBe("No");
  });

  it("sin factura y con el comercio sin ARCA: No aplica (igual que la respuesta del servidor)", () => {
    expect(estadoVisibleDeMovimiento(null, true, false)).toBe("No aplica");
  });

  it("con factura de cuando ARCA estaba activa, conserva su estado aunque hoy no emita", () => {
    expect(
      estadoVisibleDeMovimiento({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "1" }, true, false),
    ).toBe("Sí");
  });

  it("si el servidor mandó estadoVisible, se usa tal cual", () => {
    expect(
      estadoVisibleDeMovimiento({ Estado: "PENDIENTE", estadoVisible: "Procesando" }, true),
    ).toBe("Procesando");
  });

  it("con subestado técnico usa el mapeo oficial", () => {
    expect(
      estadoVisibleDeMovimiento({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO" }, true),
    ).toBe("Por verificar");
    expect(
      estadoVisibleDeMovimiento({ Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO" }, true),
    ).toBe("Rechazada");
    expect(
      estadoVisibleDeMovimiento({ Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE" }, true),
    ).toBe("Inconsistente");
    expect(
      estadoVisibleDeMovimiento({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" }, true),
    ).toBe("Sí");
  });

  it("sin subestado y PENDIENTE asume Por verificar (nunca ofrece Autorizar sobre algo que pudo salir)", () => {
    expect(estadoVisibleDeMovimiento({ Estado: "PENDIENTE" }, true)).toBe("Por verificar");
  });

  it("sin subestado y AUTORIZADO con CAE: Sí", () => {
    expect(estadoVisibleDeMovimiento({ Estado: "AUTORIZADO", CAE: "7" }, true)).toBe("Sí");
  });
});

describe("esSerieAguardandoVerificacion", () => {
  it("reconoce los textos del servidor y del lote", () => {
    expect(esSerieAguardandoVerificacion("Serie aguardando verificación de un intento previo")).toBe(true);
    expect(
      esSerieAguardandoVerificacion("Serie fiscal aguardando verificación de un intento previo. Reintentá."),
    ).toBe(true);
  });

  it("no se confunde con otros textos", () => {
    expect(esSerieAguardandoVerificacion("ARCA rechazó el comprobante")).toBe(false);
    expect(esSerieAguardandoVerificacion(null)).toBe(false);
    expect(esSerieAguardandoVerificacion(undefined)).toBe(false);
  });
});
