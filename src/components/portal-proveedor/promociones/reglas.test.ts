/** Textos, acciones por estado y validación de las promociones (SPEC-PROV-013, T10). */
import { describe, expect, it } from "vitest";
import { accionesDe, descripcionAccion } from "./acciones";
import { en, HOY, promocion } from "./fixtures-tests";
import { puedeAvisar, validarPromocion, type CuerpoPromocion } from "./formulario";
import { textoAviso, textoVigencia } from "./tipos";

describe("textos", () => {
  it("las fechas no se corren de día y llevan el año solo si es otro", () => {
    const hoy = "2026-12-07";
    expect(textoVigencia({ fechaDesde: "2026-12-07", fechaHasta: "2026-12-13" }, hoy)).toBe("del 07/12 al 13/12");
    expect(textoVigencia({ fechaDesde: "2026-12-07", fechaHasta: "2026-12-07" }, hoy)).toBe("solo el 07/12");
    expect(textoVigencia({ fechaDesde: "2026-12-30", fechaHasta: "2027-01-02" }, hoy)).toBe("del 30/12 al 02/01/2027");
  });

  it("un aviso en borrador o sin confirmar nunca dice que salió", () => {
    const base = { fecha: null, alcanzados: undefined, pendientes: undefined };
    expect(textoAviso({ ...base, estado: "BORRADOR" }, HOY)).toMatch(/no sale solo/);
    expect(textoAviso({ ...base, estado: null }, HOY)).toBeNull();
    expect(textoAviso({ ...base, estado: "PROGRAMADO", fecha: HOY }, HOY)).toMatch(/próximo envío/);
  });
});

describe("acciones por estado (D10)", () => {
  const usada = { unidades: 1, pedidos: 1, importeDescontado: 1, unidadesUsadas: 1 };
  const empezada = { empezada: true, fechaDesde: en(-2), fechaHasta: en(3), resultados: usada };
  it.each([
    ["programada", promocion(), ["PAUSAR", "BORRAR"]],
    ["vigente", promocion({ ...empezada, estado: "VIGENTE" }), ["PAUSAR", "TERMINAR"]],
    ["vigente en su último día", promocion({ ...empezada, estado: "VIGENTE", fechaHasta: HOY }), ["PAUSAR"]],
    ["agotada", promocion({ ...empezada, estado: "AGOTADA" }), ["PAUSAR", "TERMINAR"]],
    ["pausada", promocion({ ...empezada, estado: "PAUSADA", estaActiva: false }), ["REANUDAR", "TERMINAR"]],
    ["pausada sin empezar", promocion({ estado: "PAUSADA", estaActiva: false }), ["REANUDAR", "BORRAR"]],
    ["terminada con pedidos", promocion({ ...empezada, estado: "TERMINADA", fechaHasta: en(-1) }), []],
  ])("%s", (_, p, esperadas) => expect(accionesDe(p, HOY)).toEqual(esperadas));

  it("explica qué pasa con el aviso", () => {
    const programado = promocion({ aviso: { comunicadoId: 1, estado: "PROGRAMADO", fecha: en(5) } });
    expect(descripcionAccion("PAUSAR", programado)).toMatch(/queda como borrador/);
    const borrador = promocion({ estado: "PAUSADA", aviso: { comunicadoId: 1, estado: "BORRADOR", fecha: null } });
    expect(descripcionAccion("REANUDAR", borrador)).toMatch(/no se vuelve a programar/);
    expect(descripcionAccion("REANUDAR", promocion())).not.toMatch(/aviso/);
  });
});

describe("validarPromocion", () => {
  const cuerpo = (extra: Partial<CuerpoPromocion> = {}): CuerpoPromocion => ({
    nombre: "Promo",
    tipo: "PORCENTAJE",
    porcentaje: 20,
    articulos: [{ articuloId: 60, precioEspecial: null }],
    fechaDesde: HOY,
    fechaHasta: en(3),
    audiencia: "CLIENTES",
    audienciaRefIds: [],
    topePorPedido: null,
    topeTotal: null,
    ...extra,
  });
  const validar = (c: CuerpoPromocion, p: Partial<Parameters<typeof validarPromocion>[1]> = {}) =>
    validarPromocion(c, { inicial: null, hoy: HOY, diaAviso: null, ...p });

  it("acepta una completa", () => expect(validar(cuerpo()).valido).toBe(true));

  it("marca todo lo que falta de una vez", () => {
    const r = validar(
      cuerpo({ nombre: "", porcentaje: null, articulos: [], fechaDesde: "", fechaHasta: "", audiencia: "ZONAS" }),
    );
    expect(Object.keys(r.campos).sort()).toEqual(
      ["articulos", "audienciaRefIds", "fechaDesde", "fechaHasta", "nombre", "porcentaje"].sort(),
    );
  });

  it("marca el precio especial del artículo que lo tiene mal", () => {
    const articulos = [
      { articuloId: 60, precioEspecial: 100 },
      { articuloId: 61, precioEspecial: 0 },
      { articuloId: 62, precioEspecial: null },
    ];
    const r = validar(cuerpo({ tipo: "PRECIO_ESPECIAL", porcentaje: null, articulos }));
    expect(Object.keys(r.precios)).toEqual(["61", "62"]);
  });

  it("controla el inicio, el tope usado y el día del aviso", () => {
    expect(validar(cuerpo({ fechaDesde: en(91), fechaHasta: en(95) })).campos.fechaDesde).toMatch(/90 días/);
    expect(validar(cuerpo(), { diaAviso: en(4) }).campos.avisarEl).toMatch(/último día/);
    expect(validar(cuerpo(), { diaAviso: en(-1) }).campos.avisarEl).toMatch(/entre hoy/);
    const inicial = promocion({
      empezada: true,
      fechaDesde: en(-2),
      resultados: { unidades: 0, pedidos: 0, importeDescontado: 0, unidadesUsadas: 12 },
    });
    const r = validar(cuerpo({ fechaDesde: en(-2), topeTotal: 11 }), { inicial });
    expect(r.campos).toEqual({ topeTotal: "No puede ser menor que las 12 unidades ya usadas" });
  });

  it("no se avisa de una pausada; de una agotada, solo si se sube el tope", () => {
    const resultados = { unidades: 0, pedidos: 0, importeDescontado: 0, unidadesUsadas: 5 };
    expect(puedeAvisar(promocion({ estaActiva: false }), null)).toBe(false);
    expect(puedeAvisar(promocion({ resultados }), 5)).toBe(false);
    expect(puedeAvisar(promocion({ resultados }), 6)).toBe(true);
  });
});
