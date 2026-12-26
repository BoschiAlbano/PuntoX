import { describe, expect, it } from "vitest";
import { codigoCompartible, tieneVerificadorCorrecto, variantesCodigo } from "./codigo";

/** Agrega el dígito verificador probando los diez, contra ejemplos reales validados abajo. */
const conVerificador = (base: string) =>
  [..."0123456789"].map((d) => base + d).find(tieneVerificadorCorrecto)!;

describe("tieneVerificadorCorrecto", () => {
  // Ejemplos publicados de cada largo
  it.each(["96385074", "036000291452", "4006381333931", "10012345678902"])("acepta %s", (c) => {
    expect(tieneVerificadorCorrecto(c)).toBe(true);
  });

  it.each([
    ["verificador mal", "4006381333932"],
    ["dos dígitos cambiados", "4006381339331"],
    ["7 dígitos", "9638507"],
    ["10 dígitos", "0000000000"],
    ["15 dígitos", "000000000000000"],
    ["letras", "400638133393A"],
    ["dígitos no latinos", "٤٠٠٦٣٨١٣٣٣٩٣١"],
    ["vacío", ""],
  ])("rechaza %s", (_, c) => {
    expect(tieneVerificadorCorrecto(c)).toBe(false);
  });
});

describe("codigoCompartible", () => {
  it.each([
    ["8 dígitos", "96385074", "96385074"],
    ["13 dígitos", "4006381333931", "4006381333931"],
    ["14 dígitos de un bulto", "10012345678902", "10012345678902"],
    ["con espacios alrededor", " 4006381333931 ", "4006381333931"],
  ])("%s entra", (_, codigo, unico) => {
    expect(codigoCompartible(codigo)).toBe(unico);
  });

  it("12 dígitos, con un 0 y con dos dan la misma forma", () => {
    for (const c of ["036000291452", "0036000291452", "00036000291452"]) {
      expect(codigoCompartible(c)).toBe("0036000291452");
    }
  });

  it("un código marcado como generado no entra, aunque sea válido", () => {
    expect(codigoCompartible("4006381333931", true)).toBeNull();
  });

  it("un verificador mal no entra", () => {
    expect(codigoCompartible("4006381333932")).toBeNull();
  });

  it.each(["20", "21", "25", "29", "02", "04"])("13 dígitos que empiezan con %s no entran", (p) => {
    const codigo = conVerificador(p.padEnd(12, "1"));
    expect(codigo).toHaveLength(13);
    expect(codigoCompartible(codigo)).toBeNull();
  });

  it.each(["2", "4", "100"])("12 dígitos que empiezan con %s no entran, tampoco con 0 adelante", (p) => {
    const codigo = conVerificador(p.padEnd(11, "3"));
    for (const c of [codigo, `0${codigo}`, `00${codigo}`]) {
      expect(tieneVerificadorCorrecto(c)).toBe(true);
      expect(codigoCompartible(c)).toBeNull();
    }
  });

  it.each(["0", "2"])("8 dígitos que empiezan con %s no entran", (p) => {
    expect(codigoCompartible(conVerificador(p.padEnd(7, "1")))).toBeNull();
  });

  it("el bulto de un código interno no entra", () => {
    expect(codigoCompartible(conVerificador("1201111111111"))).toBeNull();
  });

  it.each(["30", "01", "03", "10", "77"])("13 dígitos que empiezan con %s sí entran", (p) => {
    const codigo = conVerificador(p.padEnd(12, "1"));
    expect(codigoCompartible(codigo)).toBe(codigo);
  });
});

describe("variantesCodigo", () => {
  it("devuelve todas las formas, con la única primero", () => {
    const formas = ["0036000291452", "036000291452", "00036000291452"];
    for (const c of formas) expect(variantesCodigo(c)).toEqual(formas);
  });

  it("13 dígitos que no empiezan con 0: también la de 14", () => {
    expect(variantesCodigo("4006381333931")).toEqual(["4006381333931", "04006381333931"]);
  });

  it("8 dígitos, un bulto o un código cualquiera quedan solos", () => {
    expect(variantesCodigo("96385074")).toEqual(["96385074"]);
    expect(variantesCodigo("10012345678902")).toEqual(["10012345678902"]);
    expect(variantesCodigo("ABC-1")).toEqual(["ABC-1"]);
    expect(variantesCodigo("  ")).toEqual([]);
  });
});
