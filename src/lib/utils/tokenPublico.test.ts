import { describe, it, expect } from "vitest";
import {
  FORMATO_TOKEN_PUBLICO,
  LARGO_TOKEN_PUBLICO,
  generarTokenPublico,
} from "./tokenPublico";

describe("generarTokenPublico", () => {
  it("devuelve 22 caracteres en base64url", () => {
    const token = generarTokenPublico();
    expect(token).toHaveLength(LARGO_TOKEN_PUBLICO);
    expect(token).toMatch(FORMATO_TOKEN_PUBLICO);
  });

  it("no usa relleno ni caracteres de base64 común", () => {
    for (let i = 0; i < 200; i++) {
      expect(generarTokenPublico()).not.toMatch(/[+/=]/);
    }
  });

  it("no repite códigos", () => {
    const codigos = new Set(Array.from({ length: 500 }, generarTokenPublico));
    expect(codigos.size).toBe(500);
  });
});
