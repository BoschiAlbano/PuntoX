/**
 * Tests para handleNumberInput (solo dígitos y una coma)
 */
import { describe, it, expect, vi } from "vitest";
import { handleNumberInput, handleMontoConMiles, parseMontoConMiles } from "./number";

describe("handleNumberInput", () => {
  it("acepta dígitos y reemplaza punto por coma", () => {
    const onChange = vi.fn();
    handleNumberInput("123", onChange);
    expect(onChange).toHaveBeenCalledWith("123");
    onChange.mockClear();
    handleNumberInput("12.5", onChange);
    expect(onChange).toHaveBeenCalledWith("12,5");
  });

  it("acepta un decimal con coma", () => {
    const onChange = vi.fn();
    handleNumberInput("10,25", onChange);
    expect(onChange).toHaveBeenCalledWith("10,25");
  });

  it("no llama onChange si hay caracteres no permitidos", () => {
    const onChange = vi.fn();
    handleNumberInput("12a", onChange);
    expect(onChange).not.toHaveBeenCalled();
    handleNumberInput("12.3.4", onChange);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("handleMontoConMiles / parseMontoConMiles (contado del cierre)", () => {
  it("el punto es separador de miles y la coma, decimal", () => {
    expect(parseMontoConMiles("6.000")).toBe(6000);
    expect(parseMontoConMiles("6.000,50")).toBe(6000.5);
    expect(parseMontoConMiles("1.234.567,8")).toBe(1234567.8);
    expect(parseMontoConMiles("6000")).toBe(6000);
    expect(parseMontoConMiles("0")).toBe(0);
    expect(parseMontoConMiles("12,5")).toBe(12.5);
  });

  it("vacío o inválido da null", () => {
    expect(parseMontoConMiles("")).toBeNull();
    expect(parseMontoConMiles("  ")).toBeNull();
    expect(parseMontoConMiles(".")).toBeNull();
    expect(parseMontoConMiles(",")).toBeNull();
  });

  it("acepta puntos de miles y una coma con hasta 2 decimales; rechaza letras, negativos y más decimales", () => {
    const onChange = vi.fn();
    for (const ok of ["", "6", "6.", "6.000", "6.000,", "6.000,5", "6.000,50"]) {
      handleMontoConMiles(ok, onChange);
      expect(onChange).toHaveBeenLastCalledWith(ok);
    }
    onChange.mockClear();
    for (const mal of ["abc", "-5", "6,000,5", "6,555", "6.000,5a"]) {
      handleMontoConMiles(mal, onChange);
    }
    expect(onChange).not.toHaveBeenCalled();
  });
});
