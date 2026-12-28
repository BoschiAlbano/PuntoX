/**
 * Tests de calcularCambio (SPEC-PREC-001, PD3 y R6).
 * Los valores esperados son los que daban la ruta actualizar-masivo y la vista
 * previa antes de compartir el cálculo.
 */
import { describe, it, expect } from "vitest";
import {
  calcularCambio,
  renglonesConCambio,
  type ArticuloParaCambio,
  type ReglaCambioPrecio,
} from "./cambioPrecio";

const ARTICULO: ArticuloParaCambio<number> = {
  id: 1,
  costo: 1000,
  listas: [
    { listaPrecioId: 1, porcentaje: 30, precio: 1300 },
    { listaPrecioId: 2, porcentaje: 50, precio: 1500 },
  ],
};

function calcular(
  regla: Partial<ReglaCambioPrecio>,
  articulo: Partial<ArticuloParaCambio<number>> = {},
) {
  return calcularCambio({
    articulos: [{ ...ARTICULO, ...articulo }],
    regla: {
      objetivo: "todas_las_listas",
      tipo: "incremento_porcentaje",
      valor: 0,
      redondear: false,
      redondeoTipo: "none",
      ...regla,
    },
  });
}

/** [lista (null = costo), precio nuevo, % nuevo] de cada renglón. */
function resumen(r: ReturnType<typeof calcular>) {
  return r.renglones.map((x) => [x.listaPrecioId, x.precioNuevo, x.porcentajeNuevo]);
}

describe("calcularCambio - listas", () => {
  it.each([
    ["incremento_porcentaje", 8, [[1, 1324, 32.4], [2, 1540, 54]]],
    ["decremento_porcentaje", 10, [[1, 1270, 27], [2, 1450, 45]]],
    ["incremento_fijo", 5, [[1, 1350, 35], [2, 1550, 55]]],
    ["decremento_fijo", 5, [[1, 1250, 25], [2, 1450, 45]]],
  ] as const)("%s %d ajusta el %% de ganancia", (tipo, valor, esperado) => {
    const r = calcular({ tipo, valor });
    expect(resumen(r)).toEqual(esperado);
    expect(r.advertencias).toEqual([]);
  });

  it("lista específica: solo la elegida, también con ids bigint", () => {
    const regla = { objetivo: "lista_especifica", listaPrecioId: 2, valor: 10 } as const;
    expect(resumen(calcular(regla))).toEqual([[2, 1550, 55]]);

    const r = calcularCambio({
      articulos: [
        {
          id: BigInt(1),
          costo: 1000,
          listas: [
            { listaPrecioId: BigInt(1), porcentaje: 30, precio: 1300 },
            { listaPrecioId: BigInt(2), porcentaje: 50, precio: 1500 },
          ],
        },
      ],
      regla: { ...regla, tipo: "incremento_porcentaje", redondear: false, redondeoTipo: "none" },
    });
    expect(r.renglones).toEqual([
      {
        articuloId: BigInt(1),
        listaPrecioId: BigInt(2),
        precioAnterior: 1500,
        precioNuevo: 1550,
        porcentajeAnterior: 50,
        porcentajeNuevo: 55,
      },
    ]);
  });

  it("redondea el porcentaje a dos decimales antes de calcular el precio", () => {
    // 33,33 % + 7 % = 35,6631 -> 35,66
    const r = calcular(
      { valor: 7 },
      { listas: [{ listaPrecioId: 1, porcentaje: 33.33, precio: 1333.3 }] },
    );
    expect(resumen(r)).toEqual([[1, 1356.6, 35.66]]);
  });

  it("sin costo se omite y se informa", () => {
    const r = calcular({ valor: 10 }, { costo: 0 });
    expect(r).toEqual({
      renglones: [],
      advertencias: [
        "Artículo Id=1: sin precio de costo, no se puede recalcular el precio desde el % de ganancia",
      ],
    });
  });

  it("un porcentaje negativo se omite solo en esa lista", () => {
    const r = calcular({ tipo: "decremento_fijo", valor: 40 });
    expect(resumen(r)).toEqual([[2, 1100, 10]]);
    expect(r.advertencias).toEqual([
      "Artículo Id=1 / Lista Id=1: el porcentaje resultante sería inválido (null)",
    ]);
  });

  it("la ganancia puede quedar en 0", () => {
    const r = calcular({ tipo: "decremento_porcentaje", valor: 100 });
    expect(resumen(r)).toEqual([[1, 1000, 0], [2, 1000, 0]]);
  });
});

describe("calcularCambio - costo", () => {
  it.each([
    ["incremento_porcentaje", 8, [[null, 1080, null], [1, 1404, 30], [2, 1620, 50]]],
    ["decremento_porcentaje", 10, [[null, 900, null], [1, 1170, 30], [2, 1350, 50]]],
    ["incremento_fijo", 50, [[null, 1050, null], [1, 1365, 30], [2, 1575, 50]]],
    ["decremento_fijo", 50, [[null, 950, null], [1, 1235, 30], [2, 1425, 50]]],
  ] as const)("%s %d cambia el costo y mantiene la ganancia", (tipo, valor, esperado) => {
    expect(resumen(calcular({ objetivo: "costo", tipo, valor }))).toEqual(esperado);
  });

  it.each([
    ["decremento_porcentaje", 100, "0"],
    ["decremento_fijo", 1001, "null"],
  ] as const)("%s %d deja un costo inválido: se omite y se informa", (tipo, valor, texto) => {
    expect(calcular({ objetivo: "costo", tipo, valor })).toEqual({
      renglones: [],
      advertencias: [`Artículo Id=1: el costo resultante sería inválido (${texto})`],
    });
  });

  it("con costo 0 acepta un monto fijo", () => {
    const r = calcular({ objetivo: "costo", tipo: "incremento_fijo", valor: 50 }, { costo: 0 });
    expect(resumen(r)).toEqual([[null, 50, null], [1, 65, 30], [2, 75, 50]]);
  });
});

describe("calcularCambio - redondeos", () => {
  // Costo 1000 + 234,5 = 1234,5; la lista se calcula sobre el costo ya redondeado.
  it.each([
    [false, "ceil_99", 1234.5, 1357.95],
    [true, "none", 1234.5, 1357.95],
    [true, "ceil", 1235, 1359],
    [true, "floor", 1234, 1357],
    [true, "ceil_99", 1299, 1499],
  ] as const)("redondear=%s, %s", (redondear, redondeoTipo, costo, precio) => {
    const r = calcular(
      { objetivo: "costo", tipo: "incremento_fijo", valor: 234.5, redondear, redondeoTipo },
      { listas: [{ listaPrecioId: 1, porcentaje: 10, precio: 1100 }] },
    );
    expect(resumen(r)).toEqual([[null, costo, null], [1, precio, 10]]);
  });

  it("en listas redondea el precio y no el porcentaje", () => {
    const r = calcular({ valor: 10, redondear: true, redondeoTipo: "ceil_99" });
    expect(resumen(r)).toEqual([[1, 1399, 33], [2, 1599, 55]]);
  });
});

describe("renglonesConCambio", () => {
  it("calcularCambio devuelve también lo que no cambia; el filtro lo saca", () => {
    const { renglones } = calcular({ valor: 0 });
    expect(renglones).toHaveLength(2);
    expect(renglonesConCambio(renglones)).toEqual([]);
  });

  it("conserva el renglón si cambia solo el porcentaje o solo el precio", () => {
    const base = {
      articuloId: 1,
      listaPrecioId: 1,
      precioAnterior: 1399,
      precioNuevo: 1399,
      porcentajeAnterior: 30,
      porcentajeNuevo: 30,
    };
    const soloPorcentaje = { ...base, porcentajeNuevo: 33 };
    const soloPrecio = { ...base, precioNuevo: 1499 };
    expect(renglonesConCambio([base, soloPorcentaje, soloPrecio])).toEqual([
      soloPorcentaje,
      soloPrecio,
    ]);
  });
});
