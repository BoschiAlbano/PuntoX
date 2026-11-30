import { describe, it, expect } from "vitest";
import {
  cuitSchema,
  documentoParaBuscar,
  documentoSchema,
  errorCuit,
  errorDocumento,
  esCuitValido,
  normalizarDocumento,
} from "./documento";

describe("documento (DNI / CUIT)", () => {
  it("quita guiones, puntos y espacios", () => {
    expect(normalizarDocumento("20-12345678-6")).toBe("20123456786");
    expect(normalizarDocumento("12.345.678 ")).toBe("12345678");
  });

  it("valida el dígito verificador del CUIT", () => {
    expect(esCuitValido("20123456786")).toBe(true);
    expect(esCuitValido("30500010912")).toBe(true);
    expect(esCuitValido("20123456789")).toBe(false);
  });

  it("acepta vacío, DNI de 7 u 8 dígitos y CUIT válido", () => {
    for (const v of ["", "1234567", "12345678", "20123456786"]) {
      expect(errorDocumento(v)).toBeNull();
    }
  });

  it("rechaza letras, largos raros y CUIT inválido", () => {
    expect(errorDocumento("12abc")).toContain("solo puede tener números");
    expect(errorDocumento("123456789")).toContain("DNI");
    expect(errorDocumento("20123456789")).toContain("CUIT no es válido");
  });

  it("el schema devuelve el documento normalizado", () => {
    expect(documentoSchema.parse("20-12345678-6")).toBe("20123456786");
    expect(documentoSchema.safeParse("20-12345678-9").success).toBe(false);
  });
});

describe("CUIT obligatorio (proveedores)", () => {
  it("exige 11 dígitos con verificador correcto", () => {
    expect(errorCuit("")).toContain("requerido");
    expect(errorCuit("12345678")).toContain("11 dígitos");
    expect(errorCuit("30998877665")).toContain("no es válido");
    expect(errorCuit("30998877667")).toBeNull();
    expect(cuitSchema.parse("30-99887766-7")).toBe("30998877667");
  });

  it("para buscar quita los guiones solo si parece un documento", () => {
    expect(documentoParaBuscar("30-99887766-7")).toBe("30998877667");
    expect(documentoParaBuscar("30998877667")).toBeNull();
    expect(documentoParaBuscar("La Casa S.A.")).toBeNull();
  });
});
