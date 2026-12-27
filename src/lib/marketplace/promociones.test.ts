import { describe, expect, it } from "vitest";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import {
  calcularTramos,
  estadoPromocion,
  estaVigente,
  type DatosEstadoPromocion,
  type PromocionAplicable,
} from "./promociones";

const porcentaje = (id: number, valor: number, extra: Partial<PromocionAplicable> = {}): PromocionAplicable => ({
  id,
  tipo: "PORCENTAJE",
  porcentaje: valor,
  precioEspecial: null,
  topePorPedido: null,
  unidadesRestantes: null,
  ...extra,
});
const especial = (id: number, precio: number, extra: Partial<PromocionAplicable> = {}): PromocionAplicable => ({
  ...porcentaje(id, 0, extra),
  tipo: "PRECIO_ESPECIAL",
  porcentaje: null,
  precioEspecial: precio,
});
const llevando = (id: number, cantidad: number, valor: number) => ({ id, cantidad, porcentaje: valor });

const calcular = (
  cantidad: number,
  promociones: PromocionAplicable[] = [],
  promosCantidad: ReturnType<typeof llevando>[] = [],
  precioLista: number | string = 10_000,
) => calcularTramos({ precioLista, cantidad, promociones, promosCantidad });

const LISTA = { promocionId: null, promocionCantidadId: null, porcentaje: null };

describe("calcularTramos", () => {
  it("sin promociones: un tramo a precio de lista", () => {
    expect(calcular(3)).toEqual([{ cantidad: 3, precioUnitario: 10_000, subtotal: 30_000, ...LISTA }]);
  });

  it("20 % sobre $10.000 da $8.000 (D3)", () => {
    expect(calcular(10, [porcentaje(1, 20)])).toEqual([
      { cantidad: 10, precioUnitario: 8_000, subtotal: 80_000, promocionId: 1, promocionCantidadId: null, porcentaje: 20 },
    ]);
  });

  it("aplica el precio especial, sin porcentaje", () => {
    expect(calcular(2, [especial(1, 3_800)], [], 4_000)).toEqual([
      { cantidad: 2, precioUnitario: 3_800, subtotal: 7_600, promocionId: 1, promocionCantidadId: null, porcentaje: null },
    ]);
  });

  it.each([3_600, 3_800])("un precio especial de $3.800 no sube ni iguala una lista de $%i (R3)", (lista) => {
    expect(calcular(1, [especial(1, 3_800)], [], lista)).toEqual([
      { cantidad: 1, precioUnitario: lista, subtotal: lista, ...LISTA },
    ]);
  });

  it("redondea a centavos, con la mitad para arriba", () => {
    // 10,45 × 0,9 = 9,405: en coma flotante daría 9,40
    expect(calcular(3, [porcentaje(1, 10)], [], 10.45)[0]).toMatchObject({ precioUnitario: 9.41, subtotal: 28.23 });
    expect(calcular(1, [porcentaje(1, 33.33)], [], 99.99)[0].precioUnitario).toBe(66.66);
  });

  it("acepta los Decimal de Prisma como texto", () => {
    const promo = porcentaje(1, 0, { porcentaje: "20.00", topePorPedido: "10.000", unidadesRestantes: "50.000" });
    expect(calcular(12, [promo], [], "10000.00").map((t) => [t.cantidad, t.precioUnitario])).toEqual([
      [10, 8_000],
      [2, 10_000],
    ]);
  });

  it("entre 15 % y 20 % aplica 20 %, una sola vez (D5)", () => {
    for (const promos of [[porcentaje(1, 15), porcentaje(2, 20)], [porcentaje(2, 20), porcentaje(1, 15)]]) {
      const tramos = calcular(1, promos);
      expect(tramos).toHaveLength(1);
      expect(tramos[0]).toMatchObject({ precioUnitario: 8_000, promocionId: 2 });
    }
  });

  it("con igual precio usa la de Id más bajo, sin importar el orden", () => {
    expect(calcular(1, [porcentaje(7, 20), especial(3, 8_000)])[0].promocionId).toBe(3);
    expect(calcular(1, [especial(3, 8_000), porcentaje(7, 20)])[0].promocionId).toBe(3);
  });

  it("ignora promociones con datos que no sirven", () => {
    const tramos = calcular(1, [especial(1, 0), porcentaje(2, 0), porcentaje(3, 120), porcentaje(4, NaN)]);
    expect(tramos).toEqual([{ cantidad: 1, precioUnitario: 10_000, subtotal: 10_000, ...LISTA }]);
  });

  describe("promoción por cantidad (D6)", () => {
    it("toma la de mayor cantidad alcanzada, como el POS", () => {
      const promos = [llevando(1, 3, 15), llevando(2, 6, 10), llevando(3, 24, 30)];
      expect(calcular(12, [], promos)).toEqual([
        { cantidad: 12, precioUnitario: 9_000, subtotal: 108_000, promocionId: null, promocionCantidadId: 2, porcentaje: 10 },
      ]);
    });

    it("vale justo en la cantidad y no antes", () => {
      expect(calcular(6, [], [llevando(1, 6, 10)])[0].precioUnitario).toBe(9_000);
      expect(calcular(5, [], [llevando(1, 6, 10)])[0]).toMatchObject({ precioUnitario: 10_000, ...LISTA });
    });

    it("nunca se suma con la del proveedor: gana el menor precio", () => {
      expect(calcular(10, [porcentaje(1, 20)], [llevando(9, 6, 10)])).toEqual([
        { cantidad: 10, precioUnitario: 8_000, subtotal: 80_000, promocionId: 1, promocionCantidadId: null, porcentaje: 20 },
      ]);
    });

    it.each([30, 20])("si es mejor o igual (%i %%), un solo tramo y no usa tope", (valor) => {
      const tramos = calcular(12, [porcentaje(1, 20, { topePorPedido: 10 })], [llevando(9, 6, valor)]);
      expect(tramos).toHaveLength(1);
      expect(tramos[0]).toMatchObject({ cantidad: 12, promocionId: null, promocionCantidadId: 9 });
    });
  });

  describe("topes (D4)", () => {
    const conTope = porcentaje(1, 20, { topePorPedido: 10 });

    it("tope de 10 y pedido de 12: 10 con promoción y 2 a precio de lista", () => {
      expect(calcular(12, [conTope])).toEqual([
        { cantidad: 10, precioUnitario: 8_000, subtotal: 80_000, promocionId: 1, promocionCantidadId: null, porcentaje: 20 },
        { cantidad: 2, precioUnitario: 10_000, subtotal: 20_000, ...LISTA },
      ]);
    });

    it("con 'llevando 6, 10 %', los 2 que pasan el tope van al 10 % (PQ5)", () => {
      expect(calcular(12, [conTope], [llevando(9, 6, 10)])).toEqual([
        { cantidad: 10, precioUnitario: 8_000, subtotal: 80_000, promocionId: 1, promocionCantidadId: null, porcentaje: 20 },
        { cantidad: 2, precioUnitario: 9_000, subtotal: 18_000, promocionId: null, promocionCantidadId: 9, porcentaje: 10 },
      ]);
    });

    it("justo en el tope, un solo tramo", () => {
      expect(calcular(10, [conTope])).toHaveLength(1);
    });

    it("manda el menor entre el tope por pedido y lo que queda del total", () => {
      const cantidades = (restantes: number) =>
        calcular(12, [{ ...conTope, unidadesRestantes: restantes }]).map((t) => t.cantidad);
      expect(cantidades(5)).toEqual([5, 7]);
      expect(cantidades(50)).toEqual([10, 2]);
    });

    it.each([0, -1])("con %i unidades restantes pasa a la siguiente mejor promoción", (unidadesRestantes) => {
      expect(calcular(1, [porcentaje(1, 20, { unidadesRestantes }), porcentaje(2, 15)])).toMatchObject([
        { precioUnitario: 8_500, promocionId: 2 },
      ]);
    });
  });

  it.each([0, -3, NaN])("no lanza con cantidad %d: un tramo a precio de lista", (cantidad) => {
    const tramos = calcular(cantidad, [porcentaje(1, 20, { topePorPedido: 10 })], [llevando(9, 6, 10)]);
    expect(tramos).toHaveLength(1);
    expect(tramos[0]).toMatchObject({ cantidad, precioUnitario: 10_000, ...LISTA });
  });

  it("no lanza con una cantidad no entera y no arrastra error al partirla", () => {
    expect(calcular(10.3, [porcentaje(1, 20, { topePorPedido: 10 })]).map((t) => t.cantidad)).toEqual([10, 0.3]);
  });
});

describe("estadoPromocion y estaVigente", () => {
  const promo = (extra: Partial<DatosEstadoPromocion> = {}): DatosEstadoPromocion => ({
    fechaDesde: fechaStringADb("2026-12-07"),
    fechaHasta: fechaStringADb("2026-12-13"),
    estaActiva: true,
    topeUnidadesTotal: null,
    unidadesUsadas: 0,
    ...extra,
  });
  const antes = new Date("2026-12-01T12:00:00-03:00");
  const durante = new Date("2026-12-10T12:00:00-03:00");
  const despues = new Date("2026-12-20T12:00:00-03:00");
  const agotada = { topeUnidadesTotal: "500.000", unidadesUsadas: "500.000" };

  it.each([
    ["PROGRAMADA", {}, antes],
    ["VIGENTE", {}, durante],
    ["AGOTADA", agotada, durante],
    ["PAUSADA", { estaActiva: false }, durante],
    ["TERMINADA", {}, despues],
  ] as const)("%s", (estado, extra, ahora) => {
    expect(estadoPromocion(promo(extra), ahora)).toBe(estado);
    expect(estaVigente(promo(extra), ahora)).toBe(estado === "VIGENTE");
  });

  it("si valen varios: Terminada, Pausada, Agotada, Programada", () => {
    const todo = { ...agotada, estaActiva: false };
    expect(estadoPromocion(promo(todo), despues)).toBe("TERMINADA");
    expect(estadoPromocion(promo(todo), antes)).toBe("PAUSADA");
    expect(estadoPromocion(promo(agotada), antes)).toBe("AGOTADA");
  });

  it("con unidades por usar sigue vigente", () => {
    expect(estaVigente(promo({ topeUnidadesTotal: 500, unidadesUsadas: 499 }), durante)).toBe(true);
  });

  it("empieza a las 00:00 y termina a las 23:59 de Argentina, no de UTC (R4)", () => {
    expect(estadoPromocion(promo(), new Date("2026-12-06T23:59:59-03:00"))).toBe("PROGRAMADA");
    expect(estadoPromocion(promo(), new Date("2026-12-07T00:00:00-03:00"))).toBe("VIGENTE");
    expect(estadoPromocion(promo(), new Date("2026-12-13T23:59:59-03:00"))).toBe("VIGENTE");
    expect(estadoPromocion(promo(), new Date("2026-12-14T00:00:00-03:00"))).toBe("TERMINADA");
  });
});
