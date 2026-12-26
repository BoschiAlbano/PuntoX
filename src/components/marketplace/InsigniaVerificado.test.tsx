// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ALCANCE_VERIFICACION, InsigniaVerificado } from "./InsigniaVerificado";

describe("InsigniaVerificado (SPEC-PROV-011 1.4.0)", () => {
  it("aclara que no es una garantía comercial ni financiera", () => {
    render(<InsigniaVerificado />);
    expect(screen.getByText("Proveedor verificado")).toBeInTheDocument();
    expect(screen.getByTitle(ALCANCE_VERIFICACION)).toBeInTheDocument();
    expect(ALCANCE_VERIFICACION).toMatch(/no es una garantía comercial ni financiera/i);
  });
});
