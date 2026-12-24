/** Política de autorización fiscal: herencia y matriz de elegibilidad (SPEC-FISC-005 §5.2). */
import { describe, expect, it } from "vitest";
import {
  evaluarElegibilidadAutorizacion,
  plazoDeReferencia,
  resolverPoliticaEfectiva,
  type OperacionAutorizable,
} from "./politicaAutorizacion";

const DELEGADA = { PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: true } as const;

describe("resolverPoliticaEfectiva", () => {
  it("sin configuración: automática", () => {
    expect(resolverPoliticaEfectiva(null, null)).toEqual({
      modalidad: "AUTOMATICA", solicitarAlConfirmar: true, heredada: true,
    });
  });

  it("Norte pisa con la suya y Sur hereda", () => {
    const norte = { PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: false } as const;
    expect(resolverPoliticaEfectiva(norte, DELEGADA)).toMatchObject({ solicitarAlConfirmar: false, heredada: false });
    expect(resolverPoliticaEfectiva({ PoliticaAutorizacion: null }, DELEGADA)).toMatchObject({
      modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: true, heredada: true,
    });
  });

  it("lo propio es completo: no mezcla con el comercio", () => {
    const comercio = { ...DELEGADA, SolicitarArcaAlConfirmar: false };
    // Preferencia suelta sin modalidad propia: no cuenta
    expect(
      resolverPoliticaEfectiva({ PoliticaAutorizacion: null, SolicitarArcaAlConfirmar: true }, comercio),
    ).toMatchObject({ solicitarAlConfirmar: false, heredada: true });
    expect(resolverPoliticaEfectiva({ PoliticaAutorizacion: "AUTOMATICA" }, comercio)).toMatchObject({
      modalidad: "AUTOMATICA", solicitarAlConfirmar: true, heredada: false,
    });
  });
});

describe("evaluarElegibilidadAutorizacion: todas las combinaciones", () => {
  const operaciones: OperacionAutorizable[] = [
    "nota-credito", "nota-debito", "venta", "cobro", "pedido-b2b", "no-fiscal",
  ];
  const si = [true, false];
  const casos = operaciones.flatMap((operacion) =>
    (["AUTOMATICA", "DELEGADA_CONTROLADA"] as const).flatMap((modalidad) =>
      si.flatMap((solicitarAlConfirmar) =>
        si.flatMap((arcaHabilitada) =>
          si.flatMap((tienePermiso) =>
            si.map((facturaAutorizada) => ({
              operacion, politica: { modalidad, solicitarAlConfirmar }, arcaHabilitada, tienePermiso, facturaAutorizada,
            })),
          ),
        ),
      ),
    ),
  );

  it(`las ${casos.length} siguen la matriz`, () => {
    for (const c of casos) {
      const esperado =
        c.operacion.startsWith("nota-") &&
        c.politica.modalidad === "DELEGADA_CONTROLADA" &&
        c.arcaHabilitada &&
        c.facturaAutorizada;
      const r = evaluarElegibilidadAutorizacion(c);
      const nombre = JSON.stringify(c);
      expect(r.elegible, nombre).toBe(esperado);
      expect(r.ofrecer, nombre).toBe(esperado && c.tienePermiso);
      // Solo quien puede elegir ve la preferencia; al resto se le autoriza
      expect(r.valorInicial, nombre).toBe(r.ofrecer ? c.politica.solicitarAlConfirmar : true);
      expect(r.motivo === null, nombre).toBe(esperado);
      expect(r.regla !== null, nombre).toBe(esperado);
    }
  });
});

it("el plazo de referencia son 5 días, también al cambiar de mes", () => {
  expect(plazoDeReferencia("2026-12-29")).toBe("2027-01-03");
});
