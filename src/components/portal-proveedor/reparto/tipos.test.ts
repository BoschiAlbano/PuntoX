/**
 * Textos y conversiones de la pantalla de reparto (SPEC-PROV-007).
 */
import { describe, it, expect } from "vitest";
import { formatearFechaCorta, momentoAIso, textoCantidadLocalidades } from "./tipos";

describe("tipos de reparto", () => {
  it("cuenta las localidades en singular, plural y cero", () => {
    expect(textoCantidadLocalidades(0)).toBe("Sin localidades");
    expect(textoCantidadLocalidades(1)).toBe("1 localidad");
    expect(textoCantidadLocalidades(12)).toBe("12 localidades");
  });

  it("formatea una fecha AAAA-MM-DD como dd/MM/AAAA sin pasar por la zona horaria", () => {
    expect(formatearFechaCorta("2026-12-05")).toBe("05/12/2026");
  });

  it("pasa el momento de la pantalla a ISO con el offset de Argentina", () => {
    expect(momentoAIso("2026-12-15T19:00")).toBe("2026-12-15T19:00:00-03:00");
    expect(momentoAIso("2026-12-15T19:00:30")).toBe("2026-12-15T19:00:30-03:00");
  });
});
