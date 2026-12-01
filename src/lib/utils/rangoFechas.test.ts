import { describe, expect, it } from "vitest";
import {
  fechaArgentina,
  parseFechaDesde,
  parseFechaHasta,
  rangoDiaArgentina,
  rangoMesArgentina,
} from "./rangoFechas";

describe("rangoFechas", () => {
  it("parseFechaDesde toma una fecha sola como el comienzo del día en Argentina", () => {
    expect(parseFechaDesde("2026-10-22").toISOString()).toBe("2026-10-22T03:00:00.000Z");
  });

  it("parseFechaHasta toma una fecha sola como el final del día en Argentina", () => {
    expect(parseFechaHasta("2026-10-22").toISOString()).toBe("2026-10-23T02:59:59.999Z");
  });

  it("incluye una venta del último día (18:33 en Argentina)", () => {
    const venta = new Date("2026-10-22T18:33:00-03:00");
    expect(venta.getTime()).toBeLessThanOrEqual(parseFechaHasta("2026-10-22").getTime());
  });

  it("respeta un ISO completo sin modificarlo", () => {
    const iso = "2026-10-22T12:00:00.000Z";
    expect(parseFechaDesde(iso).toISOString()).toBe(iso);
    expect(parseFechaHasta(iso).toISOString()).toBe(iso);
  });
});

describe("rangos en hora Argentina", () => {
  // 30/11/2026 a las 22:30 de Argentina = 01/12 01:30 UTC
  const nocheAR = new Date("2026-12-01T01:30:00Z");

  it("fechaArgentina usa el día de Argentina, no el de UTC", () => {
    expect(fechaArgentina(nocheAR)).toBe("2026-11-30");
  });

  it("rangoDiaArgentina: hoy y ayer completos", () => {
    expect(rangoDiaArgentina(nocheAR)).toEqual({
      fecha: "2026-11-30",
      desde: new Date("2026-11-30T03:00:00Z"),
      hasta: new Date("2026-12-01T03:00:00Z"),
    });
    expect(rangoDiaArgentina(nocheAR, -1).fecha).toBe("2026-11-29");
  });

  it("rangoMesArgentina: el mes de Argentina y el anterior", () => {
    expect(rangoMesArgentina(nocheAR)).toEqual({
      desde: new Date("2026-11-01T03:00:00Z"),
      hasta: new Date("2026-12-01T03:00:00Z"),
    });
    expect(rangoMesArgentina(nocheAR, -1).desde).toEqual(
      new Date("2026-10-01T03:00:00Z"),
    );
  });
});
