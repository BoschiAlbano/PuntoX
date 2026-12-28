import { describe, expect, it, vi } from "vitest";
import { coordenadasDeLink, linkGoogleMaps, ubicacionDeLink } from "./ubicacion";

const PUNTO = { latitud: -38.7183, longitud: -62.2663 };

describe("coordenadasDeLink (D9)", () => {
  it.each([
    "https://www.google.com/maps/place/Don+Pepe/@-38.70,-62.20,17z/data=!3m1!4b1!4m6!3m5!8m2!3d-38.7183!4d-62.2663!16s",
    "https://www.google.com/maps/@-38.7183,-62.2663,17z",
    "https://www.google.com.ar/maps?q=-38.7183,-62.2663",
    "https://maps.google.com/?q=loc:-38.7183,-62.2663",
    "https://www.google.com/maps/search/?api=1&query=-38.7183%2C-62.2663",
    "https://www.google.com/maps/dir/?api=1&destination=-38.7183,-62.2663",
    "https://www.google.com/maps/search/-38.7183,+-62.2663?entry=tts",
    "https://www.google.com/maps/place/-38.7183,-62.2663",
    "www.google.com/maps/@-38.7183,-62.2663,17z",
    "  -38.7183, -62.2663 ",
  ])("lee %s", (link) => expect(coordenadasDeLink(link)).toEqual(PUNTO));

  it("guarda 6 decimales", () => {
    expect(coordenadasDeLink("-38.71831234567,-62.26639999999")).toEqual({
      latitud: -38.718312,
      longitud: -62.2664,
    });
  });

  it.each([
    "https://ejemplo.com/maps/@-38.7183,-62.2663,17z",
    "https://google.com.atacante.com/maps/@-38.7183,-62.2663",
    "https://www.google.com@ejemplo.com/maps/@-38.7183,-62.2663",
    "https://www.google.com:8443/maps/@-38.7183,-62.2663",
    "ftp://www.google.com/maps/@-38.7183,-62.2663",
    "https://www.google.com/maps/@-98.7183,-62.2663",
    "-38.7183,-262.2663",
    "https://www.google.com/maps/place/Don+Pepe",
    "https://www.google.com/maps/%E0%A4%A",
    "Alsina 150",
    "",
  ])("rechaza %s", (link) => expect(coordenadasDeLink(link)).toBeNull());
});

describe("ubicacionDeLink (C1)", () => {
  const redirige = (...destinos: (string | null)[]) => {
    const pedir = vi.fn();
    for (const d of destinos) {
      pedir.mockResolvedValueOnce(
        new Response(null, d ? { status: 302, headers: { location: d } } : { status: 200 }),
      );
    }
    return pedir as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  };
  const CORTO = "https://maps.app.goo.gl/AbC123";

  it("un link largo no pide nada", async () => {
    const pedir = redirige();
    expect(await ubicacionDeLink("https://www.google.com/maps/@-38.7183,-62.2663,17z", pedir)).toEqual({
      ok: true,
      coordenadas: PUNTO,
    });
    expect(pedir).not.toHaveBeenCalled();
  });

  it("abre un link corto sin seguir solo las redirecciones ni descargar el destino", async () => {
    const pedir = redirige("https://www.google.com/maps/place/X/data=!3d-38.7183!4d-62.2663");
    expect(await ubicacionDeLink(CORTO, pedir)).toEqual({ ok: true, coordenadas: PUNTO });
    expect(pedir).toHaveBeenCalledTimes(1);
    expect(pedir.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("pasa por la pantalla de cookies de Google", async () => {
    const destino = encodeURIComponent("https://www.google.com/maps/@-38.7183,-62.2663,17z");
    const pedir = redirige(`https://consent.google.com/m?continue=${destino}`);
    expect(await ubicacionDeLink(CORTO, pedir)).toMatchObject({ ok: true });
  });

  it.each(["http://169.254.169.254/latest", "https://ejemplo.com/@-38.7183,-62.2663", "file:///etc/passwd"])(
    "si redirige a %s, lo rechaza sin pedirlo",
    async (destino) => {
      const pedir = redirige(destino);
      expect(await ubicacionDeLink(CORTO, pedir)).toEqual({ ok: false, motivo: "NO_ES_GOOGLE" });
      expect(pedir).toHaveBeenCalledTimes(1);
    },
  );

  it("corta a los 3 saltos", async () => {
    const pedir = redirige(CORTO, CORTO, CORTO, CORTO);
    expect(await ubicacionDeLink(CORTO, pedir)).toEqual({ ok: false, motivo: "SIN_COORDENADAS" });
    expect(pedir).toHaveBeenCalledTimes(3);
  });

  it("sin coordenadas en el destino, o sin respuesta, lo dice", async () => {
    expect(await ubicacionDeLink(CORTO, redirige("https://www.google.com/maps/place/Don+Pepe"))).toEqual({
      ok: false,
      motivo: "SIN_COORDENADAS",
    });
    const caido = vi.fn().mockRejectedValue(new Error("timeout")) as unknown as typeof fetch;
    expect(await ubicacionDeLink(CORTO, caido)).toEqual({ ok: false, motivo: "SIN_RESPUESTA" });
  });

  it("otro sitio no se pide nunca", async () => {
    const pedir = redirige();
    expect(await ubicacionDeLink("http://localhost:3000/api", pedir)).toEqual({
      ok: false,
      motivo: "NO_ES_GOOGLE",
    });
    expect(pedir).not.toHaveBeenCalled();
  });
});

describe("linkGoogleMaps", () => {
  it("usa las coordenadas o, si no hay, la dirección", () => {
    expect(linkGoogleMaps(PUNTO, "x")).toContain("query=-38.7183%2C-62.2663");
    expect(linkGoogleMaps(null, "Alsina 150, Bahía Blanca")).toContain("query=Alsina%20150%2C%20Bah");
  });
});
