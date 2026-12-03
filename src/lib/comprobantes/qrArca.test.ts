import { describe, it, expect, vi } from "vitest";
import { armarUrlQrArca, type ParamsQrArca } from "./qrArca";
import { diaComprobante } from "./fechaComprobante";

const base: ParamsQrArca = {
  cuit: "30-71234567-8",
  puntoVenta: 3,
  cbteNro: 77,
  tipoCbte: 6,
  importe: 1500.5,
  moneda: "PES",
  cae: "75123456789012",
  fechaEmision: new Date("2026-12-01T15:00:00.000Z"),
};

/** Decodifica el parámetro `p` de la URL del QR. */
function decodificar(url: string) {
  const parsed = new URL(url);
  expect(parsed.origin + parsed.pathname).toBe("https://www.afip.gob.ar/fe/qr/");
  return JSON.parse(Buffer.from(parsed.searchParams.get("p")!, "base64").toString());
}

describe("armarUrlQrArca", () => {
  it("usa la fecha de emisión (AAAA-MM-DD) y no la del día", () => {
    const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: new Date("2020-03-05T15:00:00.000Z") }));

    expect(qr.fecha).toBe("2020-03-05");
  });

  it("acepta la fecha como string ISO, como llega de la API", () => {
    const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: "2026-12-01T15:00:00.000Z" }));

    expect(qr.fecha).toBe("2026-12-01");
  });

  it("toma el día en hora Argentina: 01:00 UTC todavía es el día anterior", () => {
    // 2026-12-02 01:00 UTC = 2026-12-01 22:00 en Argentina
    const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: new Date("2026-12-02T01:00:00.000Z") }));

    expect(qr.fecha).toBe("2026-12-01");
  });

  it("03:00 UTC ya es el día nuevo en Argentina (medianoche local)", () => {
    const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: new Date("2026-12-02T03:00:00.000Z") }));

    expect(qr.fecha).toBe("2026-12-02");
  });

  it("borde exacto de la medianoche argentina: 02:59:59.999Z es el día anterior y 03:00:00.000Z el nuevo", () => {
    const antes = decodificar(armarUrlQrArca({ ...base, fechaEmision: new Date("2026-12-04T02:59:59.999Z") }));
    const despues = decodificar(armarUrlQrArca({ ...base, fechaEmision: new Date("2026-12-04T03:00:00.000Z") }));

    expect(antes.fecha).toBe("2026-12-03");
    expect(despues.fecha).toBe("2026-12-04");
  });

  it("factura emitida a la noche (22:30 de Argentina del 03/12/2026): el QR lleva 2026-12-03", () => {
    // 22:30 en Argentina = 01:30 UTC del día siguiente
    const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: "2026-12-04T01:30:00.000Z" }));

    expect(qr.fecha).toBe("2026-12-03");
  });

  it("la fecha del QR es siempre la misma que da diaComprobante (la que se informa a ARCA)", () => {
    for (const iso of [
      "2026-12-04T01:30:00.000Z",
      "2026-12-04T02:59:59.999Z",
      "2026-12-04T03:00:00.000Z",
      "2026-12-01T15:00:00.000Z",
      "2027-01-01T01:00:00.000Z",
    ]) {
      const qr = decodificar(armarUrlQrArca({ ...base, fechaEmision: iso }));
      expect(qr.fecha, iso).toBe(diaComprobante(iso));
    }
  });

  it("no depende de cuándo se arma: la misma fecha de emisión da siempre el mismo QR", () => {
    const params = { ...base, fechaEmision: new Date("2026-12-01T15:00:00.000Z") };
    const primero = armarUrlQrArca(params);

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2031-06-15T20:00:00.000Z"));
      expect(armarUrlQrArca(params)).toBe(primero);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lleva los campos de la RG 4291", () => {
    const qr = decodificar(armarUrlQrArca(base));

    expect(qr).toEqual({
      ver: 1,
      fecha: "2026-12-01",
      cuit: 30712345678,
      ptoVta: 3,
      tipoCmp: 6,
      nroCmp: 77,
      importe: 1500.5,
      moneda: "PES",
      ctz: 1,
      tipoDocRec: 99,
      nroDocRec: 0,
      tipoCodAut: "E",
      codAut: 75123456789012,
    });
  });

  it("limpia guiones y espacios del CUIT", () => {
    expect(decodificar(armarUrlQrArca({ ...base, cuit: "30 71234567 8" })).cuit).toBe(30712345678);
  });

  it("falla con una fecha de emisión inválida", () => {
    expect(() => armarUrlQrArca({ ...base, fechaEmision: "no es una fecha" })).toThrow();
  });
});
