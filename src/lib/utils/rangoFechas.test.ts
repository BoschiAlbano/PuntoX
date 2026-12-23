import { describe, expect, it } from "vitest";
import {
  fechaArgentina,
  parseFechaDesde,
  parseFechaHasta,
  rangoDiaArgentina,
  rangoMesArgentina,
  sumarDias,
  fechaDbAString,
  fechaStringADb,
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

describe("sumarDias", () => {
  it("suma dentro del mes y cruza de mes", () => {
    expect(sumarDias("2026-12-01", 15)).toBe("2026-12-16");
    expect(sumarDias("2026-11-20", 15)).toBe("2026-12-05");
  });

  it("cruza de año", () => {
    expect(sumarDias("2026-12-20", 15)).toBe("2027-01-04");
    expect(sumarDias("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("respeta el año bisiesto", () => {
    expect(sumarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(sumarDias("2028-02-28", 2)).toBe("2028-03-01");
    expect(sumarDias("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("sumar 0 devuelve la misma fecha y permite plazos de hasta 365 días", () => {
    expect(sumarDias("2026-12-01", 0)).toBe("2026-12-01");
    expect(sumarDias("2026-12-01", 365)).toBe("2027-12-01");
  });
});

describe("fechaDbAString / fechaStringADb", () => {
  it("ida y vuelta string -> Date -> string", () => {
    for (const f of ["2026-12-16", "2027-01-01", "2028-02-29"]) {
      expect(fechaDbAString(fechaStringADb(f))).toBe(f);
    }
  });

  it("ida y vuelta Date -> string -> Date", () => {
    const d = new Date("2026-12-16T00:00:00.000Z");
    expect(fechaStringADb(fechaDbAString(d)).getTime()).toBe(d.getTime());
  });

  it("guarda la fecha a medianoche UTC (lo que espera @db.Date)", () => {
    expect(fechaStringADb("2026-12-16").toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });

  it("rechaza formatos que no son AAAA-MM-DD", () => {
    for (const f of ["16/12/2026", "2026-12-16T00:00:00Z", "2026-1-5", "", "hoy"]) {
      expect(() => fechaStringADb(f)).toThrow();
    }
  });

  it("rechaza días que no existen", () => {
    expect(() => fechaStringADb("2026-02-30")).toThrow();
    expect(() => fechaStringADb("2026-13-01")).toThrow();
    expect(() => fechaStringADb("2027-02-29")).toThrow();
  });
});

describe("vencimiento de una venta de noche (hora Argentina)", () => {
  it("22:30 en Argentina (01:30 UTC del día siguiente) cuenta como el día argentino", () => {
    // 30/11/2026 22:30 AR = 01/12/2026 01:30 UTC
    const venta = new Date("2026-11-30T22:30:00-03:00");
    expect(venta.toISOString()).toBe("2026-12-01T01:30:00.000Z");
    const dia = fechaArgentina(venta);
    expect(dia).toBe("2026-11-30");
    // plazo de 15 días: vence el 15/12, no el 16/12
    const vence = sumarDias(dia, 15);
    expect(vence).toBe("2026-12-15");
    // y se guarda y se lee sin correrse un día
    expect(fechaDbAString(fechaStringADb(vence))).toBe("2026-12-15");
  });

  it("cruce de año de noche: 31/12 22:30 AR con plazo de 1 día vence el 01/01", () => {
    const venta = new Date("2026-12-31T22:30:00-03:00");
    expect(fechaArgentina(venta)).toBe("2026-12-31");
    expect(sumarDias(fechaArgentina(venta), 1)).toBe("2027-01-01");
  });

  it("plazo 0 (contado) vence el mismo día argentino", () => {
    const venta = new Date("2026-11-30T22:30:00-03:00");
    expect(sumarDias(fechaArgentina(venta), 0)).toBe("2026-11-30");
  });
});
