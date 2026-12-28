import { describe, expect, it, vi } from "vitest";
import { buscarDireccion } from "./georef";

const lugar = { direccion: "Alsina 150", localidad: "Bahía Blanca", provincia: "Buenos Aires" };
const respuesta = (direcciones: unknown[], ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => ({ direcciones }) });
const punto = { nomenclatura: "ALSINA 150, Bahía Blanca", ubicacion: { lat: -38.71729561896165, lon: -62.263213290325254 } };

describe("buscarDireccion (Georef)", () => {
  it("manda solo dirección, localidad y provincia, y devuelve opciones con 6 decimales", async () => {
    const pedir = vi.fn().mockResolvedValue(respuesta([punto, { nomenclatura: "sin punto", ubicacion: { lat: null, lon: null } }]));
    expect(await buscarDireccion(lugar, pedir)).toEqual([
      { etiqueta: "ALSINA 150, Bahía Blanca", latitud: -38.717296, longitud: -62.263213 },
    ]);
    const url = new URL(pedir.mock.calls[0][0]);
    expect(url.origin).toBe("https://apis.datos.gob.ar");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...lugar, max: "5" });
    expect(pedir).toHaveBeenCalledTimes(1);
  });

  it("sin resultados prueba con el departamento", async () => {
    const pedir = vi.fn().mockResolvedValueOnce(respuesta([])).mockResolvedValueOnce(respuesta([punto]));
    expect(await buscarDireccion(lugar, pedir)).toHaveLength(1);
    expect(new URL(pedir.mock.calls[1][0]).searchParams.get("departamento")).toBe("Bahía Blanca");
  });

  it("null si el servicio falla o se cae", async () => {
    expect(await buscarDireccion(lugar, vi.fn().mockResolvedValue(respuesta([], false)))).toBeNull();
    expect(await buscarDireccion(lugar, vi.fn().mockRejectedValue(new Error("red")))).toBeNull();
  });
});
