import { describe, it, expect } from "vitest";
import { ESTADOS_VISIBLES_FISCALES, type EstadoVisibleFiscal } from "./estadoVisible";
import { avisoFiscalDe, esEstadoFiscalExitoso, tonoDeEstadoFiscal } from "./avisoFiscal";

describe("avisoFiscalDe", () => {
  it("éxito solo en Sí y No aplica", () => {
    const exitosos = ESTADOS_VISIBLES_FISCALES.filter(esEstadoFiscalExitoso);
    expect(exitosos).toEqual(["Sí", "No aplica"]);
    for (const estado of exitosos) {
      const aviso = avisoFiscalDe({ estadoVisible: estado, mensaje: "ok" });
      expect(aviso?.exitoso).toBe(true);
      expect(aviso?.tono).toBe("success");
    }
  });

  it("advertencia en Por verificar, No, Inconsistente, Pendiente y Procesando", () => {
    const advertencias: EstadoVisibleFiscal[] = [
      "Por verificar",
      "No",
      "Inconsistente",
      "Pendiente",
      "Procesando",
    ];
    for (const estado of advertencias) {
      const aviso = avisoFiscalDe({ estadoVisible: estado, mensaje: "m" });
      expect(aviso?.exitoso).toBe(false);
      expect(aviso?.tono).toBe("warning");
    }
  });

  it("error en Rechazada", () => {
    const aviso = avisoFiscalDe({ estadoVisible: "Rechazada", mensaje: "ARCA rechazó" });
    expect(aviso).toMatchObject({ exitoso: false, tono: "danger" });
    expect(tonoDeEstadoFiscal("Rechazada")).toBe("danger");
  });

  it("usa fiscal.mensaje y, si no vino, un texto genérico del estado", () => {
    expect(avisoFiscalDe({ estadoVisible: "Por verificar", mensaje: "  Verificala en Caja  " })?.mensaje).toBe(
      "Verificala en Caja",
    );
    expect(avisoFiscalDe({ estadoVisible: "Por verificar" })?.mensaje).toMatch(/verific/i);
  });

  it("sin bloque fiscal (servidor viejo) o con un estado desconocido devuelve null", () => {
    expect(avisoFiscalDe(undefined)).toBeNull();
    expect(avisoFiscalDe(null)).toBeNull();
    expect(avisoFiscalDe({})).toBeNull();
    expect(avisoFiscalDe({ estadoVisible: "Raro" as any })).toBeNull();
  });
});
