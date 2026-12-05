/**
 * Tests de la lógica pura del cartel de instalación
 * (SPEC-PWA-001, §5.2 y R3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLAVE_INSTALACION,
  debeMostrarCartel,
  guardarRespuesta,
  leerRespuesta,
  type EntradaDecision,
  type RespuestaInstalacion,
} from "./instalacion";

/** Storage falso en memoria. */
function crearStorage(inicial: Record<string, string> = {}) {
  const datos = new Map<string, string>(Object.entries(inicial));
  return {
    datos,
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => {
      datos.set(clave, valor);
    },
  };
}

/** Storage que lanza siempre (modo privado estricto). */
const storageQueLanza = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("CLAVE_INSTALACION", () => {
  it("es puntox_pwa_instalacion (R3)", () => {
    expect(CLAVE_INSTALACION).toBe("puntox_pwa_instalacion");
  });
});

describe("leerRespuesta", () => {
  it("sin storage (null o undefined) devuelve null", () => {
    expect(leerRespuesta(null)).toBeNull();
    expect(leerRespuesta(undefined)).toBeNull();
  });

  it("sin la clave devuelve null", () => {
    expect(leerRespuesta(crearStorage())).toBeNull();
  });

  it("lee la clave puntox_pwa_instalacion y no otra", () => {
    const getItem = vi.fn(() => null);
    leerRespuesta({ getItem });
    expect(getItem).toHaveBeenCalledWith("puntox_pwa_instalacion");
  });

  it("con JSON roto devuelve null", () => {
    const storage = crearStorage({ [CLAVE_INSTALACION]: "{no es json" });
    expect(leerRespuesta(storage)).toBeNull();
  });

  it("con un valor que no es objeto devuelve null", () => {
    expect(
      leerRespuesta(crearStorage({ [CLAVE_INSTALACION]: "null" })),
    ).toBeNull();
    expect(
      leerRespuesta(crearStorage({ [CLAVE_INSTALACION]: '"rechazada"' })),
    ).toBeNull();
    expect(
      leerRespuesta(crearStorage({ [CLAVE_INSTALACION]: "42" })),
    ).toBeNull();
  });

  it("con estado desconocido o ausente devuelve null", () => {
    const desconocido = crearStorage({
      [CLAVE_INSTALACION]: JSON.stringify({
        estado: "quizas",
        fecha: "2026-12-04T10:00:00.000Z",
      }),
    });
    expect(leerRespuesta(desconocido)).toBeNull();

    const sinEstado = crearStorage({
      [CLAVE_INSTALACION]: JSON.stringify({ fecha: "2026-12-04T10:00:00.000Z" }),
    });
    expect(leerRespuesta(sinEstado)).toBeNull();

    const estadoNoTexto = crearStorage({
      [CLAVE_INSTALACION]: JSON.stringify({ estado: 1, fecha: "x" }),
    });
    expect(leerRespuesta(estadoNoTexto)).toBeNull();
  });

  it("con un storage que lanza devuelve null y no rompe", () => {
    expect(() => leerRespuesta(storageQueLanza)).not.toThrow();
    expect(leerRespuesta(storageQueLanza)).toBeNull();
  });

  it.each(["rechazada", "instalada"] as const)(
    "estado %s válido devuelve el objeto",
    (estado) => {
      const fecha = "2026-12-04T10:00:00.000Z";
      const storage = crearStorage({
        [CLAVE_INSTALACION]: JSON.stringify({ estado, fecha }),
      });
      expect(leerRespuesta(storage)).toEqual({ estado, fecha });
    },
  );
});

describe("guardarRespuesta", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T15:30:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["rechazada", "instalada"] as const)(
    "guarda JSON con estado %s y fecha ISO bajo la clave",
    (estado) => {
      const storage = crearStorage();
      guardarRespuesta(storage, estado);

      const crudo = storage.datos.get("puntox_pwa_instalacion");
      expect(crudo).toBeDefined();
      const guardado = JSON.parse(crudo as string);
      expect(guardado).toEqual({
        estado,
        fecha: "2026-12-04T15:30:00.000Z",
      });
      expect(new Date(guardado.fecha).toISOString()).toBe(guardado.fecha);
    },
  );

  it("devuelve la respuesta armada", () => {
    const respuesta = guardarRespuesta(crearStorage(), "rechazada");
    expect(respuesta).toEqual({
      estado: "rechazada",
      fecha: "2026-12-04T15:30:00.000Z",
    });
  });

  it("con un storage que lanza no lanza y devuelve la respuesta", () => {
    expect(() => guardarRespuesta(storageQueLanza, "instalada")).not.toThrow();
    expect(guardarRespuesta(storageQueLanza, "instalada")).toEqual({
      estado: "instalada",
      fecha: "2026-12-04T15:30:00.000Z",
    });
  });

  it("con storage null o undefined no lanza y devuelve la respuesta", () => {
    expect(guardarRespuesta(null, "rechazada").estado).toBe("rechazada");
    expect(guardarRespuesta(undefined, "instalada").estado).toBe("instalada");
  });

  it("ida y vuelta: lo guardado se lee igual", () => {
    const storage = crearStorage();
    const guardada = guardarRespuesta(storage, "instalada");
    expect(leerRespuesta(storage)).toEqual(guardada);
  });

  it("guardar otra vez pisa la respuesta anterior", () => {
    const storage = crearStorage();
    guardarRespuesta(storage, "rechazada");
    guardarRespuesta(storage, "instalada");
    expect(leerRespuesta(storage)?.estado).toBe("instalada");
  });
});

describe("debeMostrarCartel (tabla de §5.2)", () => {
  const rechazada: RespuestaInstalacion = {
    estado: "rechazada",
    fecha: "2026-12-04T10:00:00.000Z",
  };
  const instalada: RespuestaInstalacion = {
    estado: "instalada",
    fecha: "2026-12-04T10:00:00.000Z",
  };

  /** Chrome en una pestaña, ruta válida, con evento: el caso feliz. */
  function entrada(parcial: Partial<EntradaDecision> = {}): EntradaDecision {
    return {
      ruta: "/dashboard",
      modoApp: false,
      respuesta: null,
      hayEvento: true,
      esIosSafari: false,
      ...parcial,
    };
  }

  describe("ruta", () => {
    it.each(["/signin", "/dashboard"])("%s es una ruta válida", (ruta) => {
      expect(debeMostrarCartel(entrada({ ruta }))).toBe("instalar");
    });

    it.each([
      "/ventas",
      "/caja",
      "/dashboard/algo",
      "/",
      "",
      "/signin/",
      "/Dashboard",
    ])("%s no es una ruta válida", (ruta) => {
      expect(debeMostrarCartel(entrada({ ruta }))).toBeNull();
    });

    it("una ruta inválida no muestra el cartel ni siquiera en iOS Safari", () => {
      expect(
        debeMostrarCartel(
          entrada({ ruta: "/ventas", hayEvento: false, esIosSafari: true }),
        ),
      ).toBeNull();
    });
  });

  describe("modo app", () => {
    it("abierta como app no muestra el cartel (con evento)", () => {
      expect(debeMostrarCartel(entrada({ modoApp: true }))).toBeNull();
    });

    it("abierta como app no muestra el cartel (iPhone sin evento)", () => {
      expect(
        debeMostrarCartel(
          entrada({ modoApp: true, hayEvento: false, esIosSafari: true }),
        ),
      ).toBeNull();
    });
  });

  describe("respuesta guardada", () => {
    it("con 'rechazada' no muestra el cartel", () => {
      expect(debeMostrarCartel(entrada({ respuesta: rechazada }))).toBeNull();
    });

    it("con 'instalada' no muestra el cartel", () => {
      expect(debeMostrarCartel(entrada({ respuesta: instalada }))).toBeNull();
    });

    it("con respuesta guardada no muestra la variante iOS", () => {
      expect(
        debeMostrarCartel(
          entrada({
            respuesta: rechazada,
            hayEvento: false,
            esIosSafari: true,
          }),
        ),
      ).toBeNull();
    });
  });

  describe("variante", () => {
    it("con evento del navegador: 'instalar'", () => {
      expect(debeMostrarCartel(entrada())).toBe("instalar");
    });

    it("sin evento y Safari de iPhone/iPad: 'ios'", () => {
      expect(
        debeMostrarCartel(entrada({ hayEvento: false, esIosSafari: true })),
      ).toBe("ios");
    });

    it("con evento e iOS a la vez: gana 'instalar'", () => {
      expect(
        debeMostrarCartel(entrada({ hayEvento: true, esIosSafari: true })),
      ).toBe("instalar");
    });

    it("sin evento y fuera de iOS (Firefox, Safari de Mac): null", () => {
      expect(
        debeMostrarCartel(entrada({ hayEvento: false, esIosSafari: false })),
      ).toBeNull();
    });
  });

  it("/signin sin evento en iOS Safari muestra 'ios'", () => {
    expect(
      debeMostrarCartel(
        entrada({ ruta: "/signin", hayEvento: false, esIosSafari: true }),
      ),
    ).toBe("ios");
  });
});
