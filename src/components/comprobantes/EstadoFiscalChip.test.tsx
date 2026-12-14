/**
 * Tests del chip de estado fiscal: los 8 estados visibles con su tono (SPEC-FISC-003, §8.1).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ESTADOS_VISIBLES_FISCALES } from "@/lib/facturacion/estadoVisible";
import EstadoFiscalChip from "./EstadoFiscalChip";

describe("EstadoFiscalChip", () => {
  it.each(ESTADOS_VISIBLES_FISCALES)("muestra el estado '%s'", (estado) => {
    render(<EstadoFiscalChip estado={estado} />);
    const chip = screen.getByTestId("estado-fiscal-chip");
    expect(chip).toHaveTextContent(estado);
    expect(chip).toHaveAttribute("data-estado", estado);
    expect(chip).toHaveAttribute("title");
  });

  it("cada estado tiene un tono propio salvo los neutrales", () => {
    const tonos = new Map<string, string>();
    for (const estado of ESTADOS_VISIBLES_FISCALES) {
      const { unmount } = render(<EstadoFiscalChip estado={estado} />);
      const clases = screen.getByTestId("estado-fiscal-chip").className;
      tonos.set(estado, clases.match(/bg-\[#[0-9A-Fa-f]{6}\]/)?.[0] ?? "");
      unmount();
    }
    expect(new Set(tonos.values()).size).toBe(ESTADOS_VISIBLES_FISCALES.length);
    // Positivo, error e intervención no se confunden
    expect(tonos.get("Sí")).toBe("bg-[#ECFDF5]");
    expect(tonos.get("Rechazada")).toBe("bg-[#FEF2F2]");
    expect(tonos.get("Inconsistente")).not.toBe(tonos.get("Rechazada"));
  });

  it("Procesando late para marcar actividad", () => {
    const { container } = render(<EstadoFiscalChip estado="Procesando" />);
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
  });
});
