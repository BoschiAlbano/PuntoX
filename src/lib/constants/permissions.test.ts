import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  PERMISSION_DEFINITIONS,
  PERMISSION_MODULES,
  clavesDeTipo,
  modulosDePermisos,
  moduloDeClave,
  type DefinicionPermiso,
} from "./permissions";

const FICTICIAS: Record<string, DefinicionPermiso> = {
  ...PERMISSION_DEFINITIONS,
  PUBLICACIONES: {
    module: "publicaciones",
    label: "Publicaciones",
    page: "publicaciones:page",
    get: "publicaciones:get",
    set: "publicaciones:set",
    tipos: ["PROVEEDOR"],
  },
  MARKETPLACE: {
    module: "marketplace",
    label: "Marketplace",
    page: "marketplace:page",
    get: "marketplace:get",
    tipos: ["TIENDA"],
  },
};

describe("permisos por tipo de comercio", () => {
  it("los 16 módulos de hoy no declaran `tipos` (sirven a los dos)", () => {
    const definiciones = Object.values(PERMISSION_DEFINITIONS) as DefinicionPermiso[];
    expect(definiciones).toHaveLength(16);
    for (const definicion of definiciones) {
      expect(definicion.tipos).toBeUndefined();
    }
  });

  it("R8: la tienda obtiene los 16 módulos y las 45 claves de hoy, en el mismo orden", () => {
    const modulos = modulosDePermisos("TIENDA");
    expect(modulos.map((m) => m.module)).toEqual(PERMISSION_MODULES);
    expect(modulos).toHaveLength(16);
    expect(clavesDeTipo("TIENDA")).toEqual(ALL_PERMISSIONS);
    expect(clavesDeTipo("TIENDA")).toHaveLength(45);
  });

  it("el proveedor ve hoy exactamente lo mismo que la tienda", () => {
    expect(modulosDePermisos("PROVEEDOR")).toEqual(modulosDePermisos("TIENDA"));
    expect(clavesDeTipo("PROVEEDOR")).toEqual(clavesDeTipo("TIENDA"));
  });

  it("un módulo solo de proveedor aparece solo para proveedor, con sus claves", () => {
    const proveedor = modulosDePermisos("PROVEEDOR", FICTICIAS).map((m) => m.module);
    const tienda = modulosDePermisos("TIENDA", FICTICIAS).map((m) => m.module);
    expect(proveedor).toContain("publicaciones");
    expect(proveedor).not.toContain("marketplace");
    expect(tienda).not.toContain("publicaciones");
    expect(tienda).toContain("marketplace");

    const clavesProv = clavesDeTipo("PROVEEDOR", FICTICIAS);
    const clavesTienda = clavesDeTipo("TIENDA", FICTICIAS);
    expect(clavesProv).toEqual(
      expect.arrayContaining([
        "publicaciones:page",
        "publicaciones:get",
        "publicaciones:set",
      ]),
    );
    expect(clavesProv).not.toContain("marketplace:page");
    expect(clavesTienda).not.toContain("publicaciones:set");
    expect(clavesTienda).toEqual(
      expect.arrayContaining(["marketplace:page", "marketplace:get"]),
    );
    expect(clavesTienda).not.toContain("marketplace:set");
  });

  it("moduloDeClave devuelve la definición del módulo o undefined", () => {
    expect(moduloDeClave("ventas:set")?.module).toBe("ventas");
    expect(moduloDeClave("reportes:get")?.module).toBe("reportes");
    expect(moduloDeClave("reportes:set")).toBeUndefined();
    expect(moduloDeClave("inexistente:page")).toBeUndefined();
    expect(moduloDeClave("publicaciones:set", FICTICIAS)?.tipos).toEqual([
      "PROVEEDOR",
    ]);
  });
});
