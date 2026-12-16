/**
 * Stock que ve la tienda (SPEC-PROV-004: D5, D13, PD3).
 */
import { describe, it, expect } from "vitest";
import { disponibleEnDeposito, estadoStock, pluralUnidad, textoStock } from "./stock";

const base = { descuentaStock: true, stockMinimo: 5 as number | null };

describe("disponibleEnDeposito", () => {
  it("sin fila, 0", () => {
    expect(disponibleEnDeposito(null)).toBe(0);
    expect(disponibleEnDeposito(undefined)).toBe(0);
  });

  it("toma el Stock del depósito (número, texto o Decimal)", () => {
    expect(disponibleEnDeposito({ Stock: 38 })).toBe(38);
    expect(disponibleEnDeposito({ Stock: "12.50" })).toBe(12.5);
    expect(disponibleEnDeposito({ Stock: { toString: () => "7" } })).toBe(7);
  });

  it("un valor que no es número cuenta como 0", () => {
    expect(disponibleEnDeposito({ Stock: "abc" })).toBe(0);
    expect(disponibleEnDeposito({ Stock: null })).toBe(0);
  });

  it("deja pasar un stock negativo (la regla de 'sin stock' la aplica estadoStock)", () => {
    expect(disponibleEnDeposito({ Stock: -3 })).toBe(-3);
  });

  it("resta lo reservado (Stock - CantidadReservada, PROV-005 R6)", () => {
    expect(disponibleEnDeposito({ Stock: 38, CantidadReservada: 30 })).toBe(8);
    expect(disponibleEnDeposito({ Stock: "12.50", CantidadReservada: "2.50" })).toBe(10);
  });

  it("sin CantidadReservada (o en 0) es el Stock, como antes", () => {
    expect(disponibleEnDeposito({ Stock: 38, CantidadReservada: 0 })).toBe(38);
    expect(disponibleEnDeposito({ Stock: 38, CantidadReservada: null })).toBe(38);
  });

  it("reservado de más da negativo (la regla de 'sin stock' la aplica estadoStock)", () => {
    expect(disponibleEnDeposito({ Stock: 5, CantidadReservada: 8 })).toBe(-3);
  });
});

describe("estadoStock con RANGO", () => {
  const rango = { ...base, mostrar: "RANGO" as const };

  it("con stock por encima del mínimo: disponible, sin cantidad", () => {
    expect(estadoStock({ ...rango, disponible: 20 })).toEqual({ tipo: "DISPONIBLE" });
  });

  it("3 cajas con mínimo 5: pocas unidades", () => {
    expect(estadoStock({ ...rango, disponible: 3 })).toEqual({ tipo: "POCAS" });
  });

  it("justo en el mínimo: pocas; uno más: disponible", () => {
    expect(estadoStock({ ...rango, disponible: 5 })).toEqual({ tipo: "POCAS" });
    expect(estadoStock({ ...rango, disponible: 6 })).toEqual({ tipo: "DISPONIBLE" });
  });

  it("con 0 o menos, sin stock gana (aunque el mínimo sea alto)", () => {
    expect(estadoStock({ ...rango, disponible: 0 })).toEqual({ tipo: "SIN_STOCK" });
    expect(estadoStock({ ...rango, disponible: -2 })).toEqual({ tipo: "SIN_STOCK" });
  });

  it("con mínimo 0 nunca hay pocas unidades", () => {
    expect(estadoStock({ ...rango, stockMinimo: 0, disponible: 1 })).toEqual({
      tipo: "DISPONIBLE",
    });
  });

  it("con mínimo 0 y stock 0, sin stock", () => {
    expect(estadoStock({ ...rango, stockMinimo: 0, disponible: 0 })).toEqual({
      tipo: "SIN_STOCK",
    });
  });

  it("sin mínimo (null) tampoco hay pocas unidades", () => {
    expect(estadoStock({ ...rango, stockMinimo: null, disponible: 1 })).toEqual({
      tipo: "DISPONIBLE",
    });
  });

  it("con decimales, 0.5 es disponible (hay stock)", () => {
    expect(estadoStock({ ...rango, stockMinimo: 0, disponible: 0.5 })).toEqual({
      tipo: "DISPONIBLE",
    });
  });
});

describe("estadoStock con EXACTO", () => {
  const exacto = { ...base, mostrar: "EXACTO" as const };

  it("muestra la cantidad", () => {
    expect(estadoStock({ ...exacto, disponible: 38 })).toEqual({ tipo: "DISPONIBLE", cantidad: 38 });
  });

  it("los decimales se redondean hacia abajo", () => {
    expect(estadoStock({ ...exacto, disponible: 38.9 })).toEqual({
      tipo: "DISPONIBLE",
      cantidad: 38,
    });
  });

  it("si queda menos de una unidad entera, sin stock", () => {
    expect(estadoStock({ ...exacto, disponible: 0.9 })).toEqual({ tipo: "SIN_STOCK" });
  });

  it("con 0 o menos, sin stock y sin cantidad", () => {
    expect(estadoStock({ ...exacto, disponible: 0 })).toEqual({ tipo: "SIN_STOCK" });
    expect(estadoStock({ ...exacto, disponible: -1 })).toEqual({ tipo: "SIN_STOCK" });
  });

  it("pocas unidades igual lleva su cantidad", () => {
    expect(estadoStock({ ...exacto, disponible: 3 })).toEqual({ tipo: "POCAS", cantidad: 3 });
  });

  it("mínimo 0: nunca pocas", () => {
    expect(estadoStock({ ...exacto, stockMinimo: 0, disponible: 1 })).toEqual({
      tipo: "DISPONIBLE",
      cantidad: 1,
    });
  });
});

describe("estadoStock con DescuentaStock = false (STOCK-11)", () => {
  it.each(["EXACTO", "RANGO"] as const)("siempre disponible, sin cantidad (%s)", (mostrar) => {
    for (const disponible of [0, -5, 3, 50]) {
      expect(
        estadoStock({ descuentaStock: false, disponible, stockMinimo: 5, mostrar }),
      ).toEqual({ tipo: "DISPONIBLE" });
    }
  });
});

describe("pluralUnidad", () => {
  it.each([
    ["Caja", "cajas"],
    ["Unidad", "unidades"],
    ["Pack", "packs"],
    ["Bolsa", "bolsas"],
    ["Display", "displays"],
    ["Cajón", "cajones"],
    ["Luz", "luces"],
    ["Panel", "paneles"],
    ["Pallet", "pallets"],
    ["Par", "pares"],
    ["Docena", "docenas"],
    ["Bulto", "bultos"],
    ["Kit", "kits"],
    ["Pares", "pares"],
  ])("%s → %s", (singular, plural) => {
    expect(pluralUnidad(singular)).toBe(plural);
  });

  it("ignora espacios y mayúsculas", () => {
    expect(pluralUnidad("  CAJA ")).toBe("cajas");
  });

  it("nombre vacío: unidades", () => {
    expect(pluralUnidad("  ")).toBe("unidades");
  });
});

describe("textoStock", () => {
  it("rango: Disponible, Pocas unidades y Sin stock", () => {
    expect(textoStock({ tipo: "DISPONIBLE" }, "Caja")).toBe("Disponible");
    expect(textoStock({ tipo: "POCAS" }, "Caja")).toBe("Pocas unidades");
    expect(textoStock({ tipo: "SIN_STOCK" }, "Caja")).toBe("Sin stock");
  });

  it("exacto: cantidad con el plural de la unidad", () => {
    expect(textoStock({ tipo: "DISPONIBLE", cantidad: 38 }, "Caja")).toBe("38 cajas");
    expect(textoStock({ tipo: "POCAS", cantidad: 3 }, "Unidad")).toBe("3 unidades");
  });

  it("exacto con 1: singular en minúsculas", () => {
    expect(textoStock({ tipo: "POCAS", cantidad: 1 }, "Caja")).toBe("1 caja");
  });

  it("sin stock gana aunque venga una cantidad", () => {
    expect(textoStock({ tipo: "SIN_STOCK", cantidad: 0 }, "Caja")).toBe("Sin stock");
  });

  it("de punta a punta: 38.9 cajas con EXACTO", () => {
    const estado = estadoStock({
      descuentaStock: true,
      disponible: 38.9,
      stockMinimo: 5,
      mostrar: "EXACTO",
    });
    expect(textoStock(estado, "Caja")).toBe("38 cajas");
  });
});
