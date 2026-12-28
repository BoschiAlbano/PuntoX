import { describe, expect, it, vi } from "vitest";
import { buscarDireccion, centroDeLocalidad } from "./georef";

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

describe("centroDeLocalidad (Georef)", () => {
  const tucuman = { localidad: "San Miguel", departamento: "Capital", provincia: "Tucumán" };
  const lugares = (recurso: string, lista: unknown[]) => ({ ok: true, json: async () => ({ [recurso]: lista }) });
  const en = (nombre: string, lat: number, lon: number) => ({ nombre, centroide: { lat, lon } });

  it("prefiere el nombre exacto entre los parecidos", async () => {
    const pedir = vi.fn().mockResolvedValue(
      lugares("localidades", [en("San Miguel del Monte", -35, -58), en("San Miguel", -26.83, -65.2)]),
    );
    expect(await centroDeLocalidad(tucuman, pedir)).toEqual({ latitud: -26.83, longitud: -65.2 });
    const url = new URL(pedir.mock.calls[0][0]);
    expect(url.pathname).toMatch(/localidades$/);
    expect(url.searchParams.get("departamento")).toBe("Capital");
  });

  it("si la localidad no figura, usa el departamento", async () => {
    const pedir = vi.fn()
      .mockResolvedValueOnce(lugares("localidades", []))
      .mockResolvedValueOnce(lugares("departamentos", [en("Capital", -26.8, -65.2)]));
    expect(await centroDeLocalidad(tucuman, pedir)).toEqual({ latitud: -26.8, longitud: -65.2 });
  });

  it("null si no figura o el servicio se cae", async () => {
    expect(await centroDeLocalidad(tucuman, vi.fn().mockResolvedValue(lugares("localidades", [])))).toBeNull();
    expect(await centroDeLocalidad(tucuman, vi.fn().mockRejectedValue(new Error("red")))).toBeNull();
  });
});
