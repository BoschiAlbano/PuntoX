/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllClientState } from "@/lib/auth/clearClientState";
import { perfilDe } from "./perfiles";
import {
  borrarPreferencias,
  CLAVE_BALANZA,
  estaHabilitada,
  guardarPreferencias,
  huella,
  leerPreferencias,
} from "./preferencias";

const datos = perfilDe("cuora").datos;
const puerto = "0403:6001";
const probada = { datos, puerto, prueba: huella(datos, puerto) };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("preferencias de la balanza", () => {
  it("guarda, lee y borra; cerrar sesión no la borra", () => {
    expect(leerPreferencias()).toBeNull();
    expect(guardarPreferencias(probada)).toBe(true);
    clearAllClientState();
    expect(leerPreferencias()).toEqual(probada);
    expect(estaHabilitada(leerPreferencias())).toBe(true);
    borrarPreferencias();
    expect(leerPreferencias()).toBeNull();
  });

  it("cambiar cualquier dato o el puerto anula la prueba (B5)", () => {
    const cambios = [
      { baudRate: 9600 },
      { dataBits: 7 as const },
      { parity: "even" as const },
      { stopBits: 2 as const },
      { unidad: "g" as const },
      { decimales: 2 },
      { direccion: 1 },
      { perfil: "systel-a" as const },
    ];
    for (const c of cambios) {
      expect(estaHabilitada({ ...probada, datos: { ...datos, ...c } })).toBe(false);
    }
    expect(estaHabilitada({ ...probada, puerto: "com" })).toBe(false);
    expect(estaHabilitada({ ...probada, prueba: null })).toBe(false);
    expect(estaHabilitada(null)).toBe(false);
  });

  it("el orden de los datos no cambia la huella", () => {
    const alReves = Object.fromEntries(Object.entries(datos).reverse()) as typeof datos;
    expect(huella(alReves, puerto)).toBe(probada.prueba);
  });

  it("dañada o sin acceso equivale a sin configurar", () => {
    for (const malo of ["{", "null", "[]", "3", '{"datos":{"perfil":"x"},"puerto":"com"}']) {
      localStorage.setItem(CLAVE_BALANZA, malo);
      expect(leerPreferencias()).toBeNull();
    }
    const bloqueado = () => {
      throw new Error("bloqueado");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(bloqueado);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(bloqueado);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(bloqueado);
    expect(leerPreferencias()).toBeNull();
    expect(guardarPreferencias(probada)).toBe(false);
    expect(() => borrarPreferencias()).not.toThrow();
  });
});
