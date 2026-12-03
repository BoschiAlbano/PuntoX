import { describe, it, expect } from "vitest";
import { diaComprobante } from "./fechaComprobante";

describe("diaComprobante", () => {
  it("22:30 de Argentina (01:30 UTC del día siguiente) es el mismo día", () => {
    expect(diaComprobante(new Date("2026-12-02T01:30:00.000Z"))).toBe("2026-12-01");
  });

  it("00:00 UTC es el día anterior en Argentina", () => {
    expect(diaComprobante(new Date("2026-12-02T00:00:00.000Z"))).toBe("2026-12-01");
  });

  it("03:00 UTC es la medianoche de Argentina: día nuevo", () => {
    expect(diaComprobante(new Date("2026-12-02T03:00:00.000Z"))).toBe("2026-12-02");
  });

  it("el mediodía de Argentina (15:00 UTC) da ese mismo día", () => {
    expect(diaComprobante(new Date("2026-12-01T15:00:00.000Z"))).toBe("2026-12-01");
  });

  it("acepta un string ISO igual que un Date", () => {
    expect(diaComprobante("2026-12-02T01:30:00.000Z")).toBe("2026-12-01");
  });

  it("lanza con una fecha inválida", () => {
    expect(() => diaComprobante("nada")).toThrow();
  });

  it("lanza con un Date inválido (Invalid Date)", () => {
    expect(() => diaComprobante(new Date("nada"))).toThrow();
  });

  describe("borde exacto de la medianoche argentina (03:00 UTC)", () => {
    it("02:59:59.999 UTC todavía es el día anterior; 03:00:00.000 UTC ya es el nuevo", () => {
      expect(diaComprobante(new Date("2026-12-04T02:59:59.999Z"))).toBe("2026-12-03");
      expect(diaComprobante(new Date("2026-12-04T03:00:00.000Z"))).toBe("2026-12-04");
    });

    it("02:59:59Z vs 03:00:00Z como string ISO (sin milisegundos)", () => {
      expect(diaComprobante("2026-12-04T02:59:59Z")).toBe("2026-12-03");
      expect(diaComprobante("2026-12-04T03:00:00Z")).toBe("2026-12-04");
    });

    it("el último y el primer instante del día, en hora Argentina, caen en el mismo día", () => {
      expect(diaComprobante("2026-12-03T00:00:00.000-03:00")).toBe("2026-12-03");
      expect(diaComprobante("2026-12-03T23:59:59.999-03:00")).toBe("2026-12-03");
    });
  });

  describe("cambios de mes y de año", () => {
    it("una factura de las 22:00 del 31/12 es del 31/12 aunque en UTC ya sea año nuevo", () => {
      expect(diaComprobante(new Date("2027-01-01T01:00:00.000Z"))).toBe("2026-12-31");
    });

    it("una factura de las 22:00 del último día de mes no pasa al mes siguiente", () => {
      expect(diaComprobante(new Date("2026-12-01T01:00:00.000Z"))).toBe("2026-11-30");
    });

    it("año bisiesto: 29/02/2028 a las 22:00 sigue siendo 29/02", () => {
      expect(diaComprobante(new Date("2028-03-01T01:00:00.000Z"))).toBe("2028-02-29");
      expect(diaComprobante(new Date("2028-03-01T03:00:00.000Z"))).toBe("2028-03-01");
    });
  });

  describe("fechas con offset explícito (la API puede devolver cualquier offset)", () => {
    it("22:30 con offset -03:00 es el mismo día calendario", () => {
      expect(diaComprobante("2026-12-03T22:30:00-03:00")).toBe("2026-12-03");
    });

    it("el mismo instante expresado en UTC y en hora Argentina da el mismo día", () => {
      expect(diaComprobante("2026-12-04T01:30:00+00:00")).toBe(
        diaComprobante("2026-12-03T22:30:00-03:00"),
      );
    });
  });

  it("el mediodía de Argentina que guarda el PATCH da siempre el día que se eligió", () => {
    for (const dia of ["2026-01-01", "2026-02-28", "2026-12-31", "2028-02-29"]) {
      expect(diaComprobante(new Date(`${dia}T12:00:00-03:00`))).toBe(dia);
    }
  });
});
