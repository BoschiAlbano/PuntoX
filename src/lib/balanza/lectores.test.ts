import { describe, expect, it } from "vitest";
import { crearEstabilizador, crearLector, textoAGramos, type Protocolo } from "./lectores";
import { errorEnDatos, leerPedidoPropio, pedidoDe, perfilDe, PERFILES } from "./perfiles";

const hex = (t: string) => t.trim().split(/\s+/).map((x) => parseInt(x, 16));
const ascii = (t: string) => [...t].map((c) => c.charCodeAt(0));
const conXor = (b: number[]) => [...b, b.reduce((a, x) => a ^ x, 0)];
const kg = { unidad: "kg", decimales: 3 } as const;
const leer = (p: Protocolo, b: number[], f: Parameters<typeof crearLector>[1] = kg) => {
  const l = crearLector(p, f);
  return [...l.recibir(b), ...l.silencio()];
};
const peso = (gramos: number, estable: boolean | null) => ({ tipo: "peso", gramos, estable });

/** Mensajes publicados: dos del manual de Systel y uno de una Cuora real. */
const MANUAL_COMA = hex("02 30 30 30 2C 30 37 35 03 2F 0D 0A");
const MANUAL_GRAMOS = [0x02, ...ascii("000205"), 0x03, 0x06];
const CUORA_REAL = hex("14 01 30 30 30 33 35 32 65 30 30 30 30 30 30 74");
const cuora = (p: string, tara = "000000", dir = 0) => conXor([dir, 1, ...ascii(p + tara)]);

describe("mensajes publicados", () => {
  const casos: [string, Protocolo, number[], number][] = [
    ["Systel A con coma", "systel-a", MANUAL_COMA, 75],
    ["Systel A en gramos", "systel-a", MANUAL_GRAMOS, 205],
    ["Cuora real", "cuora", CUORA_REAL, 352],
  ];
  it.each(casos)("%s", (_n, protocolo, bytes, gramos) => {
    expect(leer(protocolo, bytes)).toEqual([peso(gramos, true)]);
    // Partido en cualquier punto
    for (let i = 1; i < bytes.length; i++) {
      const l = crearLector(protocolo, kg);
      expect([...l.recibir(bytes.slice(0, i)), ...l.recibir(bytes.slice(i))]).toEqual([
        peso(gramos, true),
      ]);
    }
    // Con basura antes, y dos seguidos
    expect(leer(protocolo, [0x7f, 0x33, 0xff, ...bytes, ...bytes])).toEqual([
      peso(gramos, true),
      peso(gramos, true),
    ]);
  });

  it.each(casos)("%s: cortado o con un byte cambiado no da un peso", (_n, protocolo, bytes) => {
    const fin = protocolo === "cuora" ? bytes.length : bytes.indexOf(3) + 2;
    for (let i = 0; i < fin; i++) {
      expect(leer(protocolo, bytes.slice(0, i))).toEqual([]);
      const roto = bytes.slice(0, fin);
      roto[i] ^= 0x04;
      expect(leer(protocolo, roto).filter((l) => l.tipo === "peso")).toEqual([]);
    }
  });
});

describe("protocolos", () => {
  it("Systel A: inestable, negativo y sobrecarga", () => {
    const a = (t: string) => leer("systel-a", conXor([2, ...ascii(t), 3]));
    expect(leer("systel-a", [0x11])).toEqual([{ tipo: "inestable" }]);
    expect(a("-000,075")).toEqual([{ tipo: "negativo" }]);
    expect(a("------")).toEqual([]);
    expect(a("-00000")).toEqual([peso(0, true)]);
  });

  it("Systel B: 5 o 6 caracteres, estable e inestable", () => {
    const b = (t: string) => leer("systel-b", conXor(ascii(t)));
    expect(b("01234e")).toEqual([peso(1234, true)]);
    expect(b("001234i")).toEqual([peso(1234, false)]);
    expect(b("1.234e")).toEqual([peso(1234, true)]);
    expect(b("-01234e")).toEqual([{ tipo: "negativo" }]);
    expect(leer("systel-b", [...ascii("01234e"), 0])).toEqual([]);
  });

  it("Systel C: termina cuando deja de llegar", () => {
    const l = crearLector("systel-c", kg);
    expect(l.recibir(ascii("\r001"))).toEqual([]);
    expect(l.recibir(ascii(".234"))).toEqual([]);
    expect(l.silencio()).toEqual([peso(1234, null)]);
    expect(leer("systel-c", ascii("\r-001.234"))).toEqual([{ tipo: "negativo" }]);
  });

  it("Systel D: el ejemplo del manual; con menos dígitos no", () => {
    expect(leer("systel-d", hex("02 30 31 32 33 34 0D"))).toEqual([peso(1234, null)]);
    expect(leer("systel-d", hex("02 30 31 32 33 0D"))).toEqual([]);
  });

  it("Cuora: inestable, negativo, tara y otra dirección", () => {
    expect(leer("cuora", cuora("000352i", undefined, 3))).toEqual([peso(352, false)]);
    expect(leer("cuora", cuora("-00020e"))).toEqual([{ tipo: "negativo" }]);
    expect(leer("cuora", cuora("000352e", "000100"))).toEqual([{ tipo: "tara" }]);
  });

  it("Otra, por texto: posición, unidad y renglón cortado", () => {
    const f = { unidad: "g", decimales: 0, desde: 4, largo: 6 } as const;
    expect(leer("texto", ascii("\x02ST, 001500 g\r\nST, 00"), f)).toEqual([peso(1500, null)]);
    expect(leer("texto", ascii("ST,  1.250kg\r"), { ...f, unidad: "kg" })).toEqual([
      peso(1250, null),
    ]);
  });

  it("los decimales solo cuentan si no hay separador", () => {
    expect(textoAGramos("0355", { unidad: "kg", decimales: 2 })).toBe(3550);
    expect(textoAGramos("0,355", { unidad: "kg", decimales: 2 })).toBe(355);
    expect(textoAGramos("1,2,3", kg)).toBeNull();
    expect(textoAGramos("", kg)).toBeNull();
  });
});

describe("estabilidad por repetición", () => {
  it("500 ms con el mismo peso; un cambio o un hueco vuelve a empezar", () => {
    const estable = crearEstabilizador();
    expect([estable(10, 0), estable(10, 300), estable(10, 500)]).toEqual([false, false, true]);
    expect([estable(11, 600), estable(11, 1100)]).toEqual([false, true]);
    expect(estable(11, 9000)).toBe(false);
  });
});

describe("perfiles", () => {
  it("el pedido de la Cuora lleva la función 1 y su verificación", () => {
    const datos = perfilDe("cuora").datos;
    expect([0, 1, 2, 3].map((direccion) => pedidoDe({ ...datos, direccion }))).toEqual([
      [0, 1, 1],
      [1, 1, 0],
      [2, 1, 3],
      [3, 1, 2],
    ]);
  });

  it("el pedido propio admite hasta 2 bytes", () => {
    expect(leerPedidoPropio("")).toEqual([]);
    expect(leerPedidoPropio(" 07 0a ")).toEqual([7, 10]);
    for (const malo of ["00 20 20", "5", "0x05", "zz", "0505"]) {
      expect(leerPedidoPropio(malo)).toBeNull();
    }
    expect(errorEnDatos({ ...perfilDe("texto").datos, pedidoPropio: "00 20 20" })).toMatch(/2 bytes/);
  });

  it("los datos de fábrica son válidos", () => {
    expect(PERFILES.map((p) => errorEnDatos(p.datos))).toEqual(PERFILES.map(() => null));
  });
});
