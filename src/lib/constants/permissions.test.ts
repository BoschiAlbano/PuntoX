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
  CATALOGO: {
    module: "catalogo",
    label: "Catálogo",
    page: "catalogo:page",
    get: "catalogo:get",
    tipos: ["TIENDA"],
  },
};

describe("permisos por tipo de comercio", () => {
  const COMUNES = Object.values(PERMISSION_DEFINITIONS).filter(
    (d) => d.module !== "vinculos" && d.module !== "marketplace",
  ) as DefinicionPermiso[];

  it("los 16 módulos de siempre no declaran `tipos` (sirven a los dos)", () => {
    expect(COMUNES).toHaveLength(16);
    for (const definicion of COMUNES) {
      expect(definicion.tipos).toBeUndefined();
    }
  });

  it("D12: vinculos es solo del proveedor y marketplace solo de la tienda, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.VINCULOS).toMatchObject({
      module: "vinculos",
      page: "vinculos:page",
      get: "vinculos:get",
      set: "vinculos:set",
      tipos: ["PROVEEDOR"],
    });
    expect(PERMISSION_DEFINITIONS.MARKETPLACE).toMatchObject({
      module: "marketplace",
      page: "marketplace:page",
      get: "marketplace:get",
      set: "marketplace:set",
      tipos: ["TIENDA"],
    });
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "vinculos:page",
        "vinculos:get",
        "vinculos:set",
        "marketplace:page",
        "marketplace:get",
        "marketplace:set",
      ]),
    );
  });

  it("R8: la tienda obtiene los 16 módulos de siempre, en el mismo orden, más marketplace", () => {
    const modulos = modulosDePermisos("TIENDA").map((m) => m.module);
    expect(modulos).toEqual([...COMUNES.map((m) => m.module), "marketplace"]);
    const claves = clavesDeTipo("TIENDA");
    expect(claves).toHaveLength(48);
    expect(claves).not.toContain("vinculos:page");
    expect(claves).not.toContain("vinculos:get");
    expect(claves).not.toContain("vinculos:set");
    expect(claves).toEqual(expect.arrayContaining(["marketplace:page", "marketplace:get", "marketplace:set"]));
  });

  it("el proveedor obtiene los 16 módulos de siempre más vinculos, y nada de marketplace", () => {
    const modulos = modulosDePermisos("PROVEEDOR").map((m) => m.module);
    expect(modulos).toEqual([...COMUNES.map((m) => m.module), "vinculos"]);
    const claves = clavesDeTipo("PROVEEDOR");
    expect(claves).toHaveLength(48);
    expect(claves).not.toContain("marketplace:page");
    expect(claves).not.toContain("marketplace:get");
    expect(claves).not.toContain("marketplace:set");
    expect(claves).toEqual(expect.arrayContaining(["vinculos:page", "vinculos:get", "vinculos:set"]));
  });

  it("un módulo solo de proveedor aparece solo para proveedor, con sus claves", () => {
    const proveedor = modulosDePermisos("PROVEEDOR", FICTICIAS).map((m) => m.module);
    const tienda = modulosDePermisos("TIENDA", FICTICIAS).map((m) => m.module);
    expect(proveedor).toContain("publicaciones");
    expect(proveedor).not.toContain("catalogo");
    expect(tienda).not.toContain("publicaciones");
    expect(tienda).toContain("catalogo");

    const clavesProv = clavesDeTipo("PROVEEDOR", FICTICIAS);
    const clavesTienda = clavesDeTipo("TIENDA", FICTICIAS);
    expect(clavesProv).toEqual(
      expect.arrayContaining([
        "publicaciones:page",
        "publicaciones:get",
        "publicaciones:set",
      ]),
    );
    expect(clavesProv).not.toContain("catalogo:page");
    expect(clavesTienda).not.toContain("publicaciones:set");
    expect(clavesTienda).toEqual(
      expect.arrayContaining(["catalogo:page", "catalogo:get"]),
    );
    expect(clavesTienda).not.toContain("catalogo:set");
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
