import { describe, expect, it } from "vitest";
import {
  esCodigoDeBarras,
  leerCantidad,
  redondearCantidad,
  redondearCentavos,
} from "./cantidadPos";

const TIPOS = ["UNIDAD", "PESO"] as const;

function mensajeDe(texto: string, tipoVenta: "UNIDAD" | "PESO") {
  const lectura = leerCantidad(texto, tipoVenta);
  expect(lectura.tipo).toBe("error");
  return lectura.tipo === "error" ? lectura.mensaje : "";
}

describe("leerCantidad", () => {
  it.each([
    ["1", 1],
    ["3", 3],
    [" 12 ", 12],
    ["99999", 99999],
  ])("acepta %j en UNIDAD", (texto, valor) => {
    expect(leerCantidad(texto, "UNIDAD")).toEqual({ tipo: "cantidad", valor });
  });

  it.each([
    ["0,355", 0.355],
    ["0.355", 0.355],
    [",5", 0.5],
    ["2,", 2],
    ["1,5", 1.5],
    ["1.500", 1.5],
    ["0,001", 0.001],
    ["99999", 99999],
  ])("acepta %j en PESO", (texto, valor) => {
    expect(leerCantidad(texto, "PESO")).toEqual({ tipo: "cantidad", valor });
  });

  it.each(["1,5", "1.5", "1.000", "2,0"])("rechaza %j en UNIDAD", (texto) => {
    expect(mensajeDe(texto, "UNIDAD")).toMatch(/entero/);
  });

  it("rechaza cero con un mensaje según el tipo", () => {
    expect(mensajeDe("0", "UNIDAD")).toMatch(/1 o más/);
    expect(mensajeDe("0", "PESO")).toMatch(/mayor a 0/);
    expect(mensajeDe("0,000", "PESO")).toMatch(/mayor a 0/);
  });

  it("rechaza el vacío y pide lo que falta", () => {
    expect(mensajeDe("", "UNIDAD")).toMatch(/cantidad/);
    expect(mensajeDe("   ", "PESO")).toMatch(/peso/);
  });

  it.each(["0,3555", "0.3555", "1,0000"])("rechaza %j en PESO sin redondear", (texto) => {
    expect(mensajeDe(texto, "PESO")).toMatch(/3 decimales/);
  });

  it.each(["1,2,3", "1.234,5", "abc", "2kg", "-1", "-0,5", "+3", "1e3", "1 000", ",", "."])(
    "rechaza %j",
    (texto) => {
      for (const tipo of TIPOS) expect(mensajeDe(texto, tipo)).toMatch(/número/);
    },
  );

  it.each(["12345678", "123456789012", "7791234567890", "00012345", " 7791234567890 "])(
    "toma %j como código en los dos tipos",
    (texto) => {
      for (const tipo of TIPOS) {
        expect(leerCantidad(texto, tipo)).toEqual({ tipo: "codigo", codigo: texto.trim() });
      }
    },
  );

  it.each(["100000", "99999,5", "123456789", "12345678901234"])("rechaza %j por máximo", (texto) => {
    expect(mensajeDe(texto, "PESO")).toMatch(/máximo/);
  });

  it.each(["100000", "1234567", "123456789", "12345678901", "12345678901234"])(
    "%j no es código y supera el máximo en UNIDAD",
    (texto) => {
      expect(esCodigoDeBarras(texto)).toBe(false);
      expect(mensajeDe(texto, "UNIDAD")).toMatch(/máximo/);
    },
  );

  it("con separadores no es un código", () => {
    expect(esCodigoDeBarras("1234567,8")).toBe(false);
  });
});

describe("redondeos", () => {
  it.each([
    [1.005, 1.01],
    [0.1 + 0.2, 0.3],
    [0.333 * 1234.55, 411.11],
    [2.675, 2.68],
    [-1.005, -1.01],
    [-0.001, 0],
    [1e-7, 0],
    [1500, 1500],
  ])("redondearCentavos(%d) = %d", (n, esperado) => {
    expect(redondearCentavos(n)).toBe(esperado);
  });

  it.each([
    [0.1 + 0.2, 0.3],
    [1.0005, 1.001],
    [0.3554999, 0.355],
    [1234 / 3500, 0.353],
    [-1.0005, -1.001],
    [-0.0001, 0],
    [3, 3],
  ])("redondearCantidad(%d) = %d", (n, esperado) => {
    expect(redondearCantidad(n)).toBe(esperado);
  });
});
