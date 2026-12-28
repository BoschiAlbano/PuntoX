import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  GET_PERMISSIONS,
  SET_PERMISSIONS,
  PERMISSION_DEFINITIONS,
  PERMISSION_MODULES,
  clavesDeTipo,
  modulosDePermisos,
  moduloDeClave,
  type DefinicionPermiso,
} from "./permissions";

const FICTICIAS: Record<string, DefinicionPermiso> = {
  ...PERMISSION_DEFINITIONS,
  FICTICIO_PROVEEDOR: {
    module: "ficticio_proveedor",
    label: "Ficticio proveedor",
    page: "ficticio_proveedor:page",
    get: "ficticio_proveedor:get",
    set: "ficticio_proveedor:set",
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
    (d) =>
      d.module !== "vinculos" &&
      d.module !== "publicaciones" &&
      d.module !== "pedidos_b2b" &&
      d.module !== "entregas" &&
      d.module !== "reparto" &&
      d.module !== "comunicados" &&
      d.module !== "marketplace" &&
      // Módulo opcional de preventa (SPEC-CALLE-001): sus tests, en modulos.test.ts
      !("requiere" in d),
  ) as DefinicionPermiso[];

  it("los 17 módulos de siempre no declaran `tipos` (sirven a los dos)", () => {
    expect(COMUNES).toHaveLength(17);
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

  it("D11: publicaciones es solo del proveedor, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.PUBLICACIONES).toMatchObject({
      module: "publicaciones",
      page: "publicaciones:page",
      get: "publicaciones:get",
      set: "publicaciones:set",
      tipos: ["PROVEEDOR"],
    });
    expect(GET_PERMISSIONS.PUBLICACIONES).toBe("publicaciones:get");
    expect(SET_PERMISSIONS.PUBLICACIONES).toBe("publicaciones:set");
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "publicaciones:page",
        "publicaciones:get",
        "publicaciones:set",
      ]),
    );
  });

  it("PD10: pedidos_b2b es solo del proveedor, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.PEDIDOS_B2B).toMatchObject({
      module: "pedidos_b2b",
      page: "pedidos_b2b:page",
      get: "pedidos_b2b:get",
      set: "pedidos_b2b:set",
      tipos: ["PROVEEDOR"],
    });
    expect(GET_PERMISSIONS.PEDIDOS_B2B).toBe("pedidos_b2b:get");
    expect(SET_PERMISSIONS.PEDIDOS_B2B).toBe("pedidos_b2b:set");
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "pedidos_b2b:page",
        "pedidos_b2b:get",
        "pedidos_b2b:set",
      ]),
    );
  });

  it("D14: entregas es solo del proveedor, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.ENTREGAS).toMatchObject({
      module: "entregas",
      label: "Entregas",
      page: "entregas:page",
      get: "entregas:get",
      set: "entregas:set",
      tipos: ["PROVEEDOR"],
    });
    expect(GET_PERMISSIONS.ENTREGAS).toBe("entregas:get");
    expect(SET_PERMISSIONS.ENTREGAS).toBe("entregas:set");
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining(["entregas:page", "entregas:get", "entregas:set"]),
    );
  });

  it("D10/PD7: reparto es solo del proveedor, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.REPARTO).toMatchObject({
      module: "reparto",
      page: "reparto:page",
      get: "reparto:get",
      set: "reparto:set",
      tipos: ["PROVEEDOR"],
    });
    expect(GET_PERMISSIONS.REPARTO).toBe("reparto:get");
    expect(SET_PERMISSIONS.REPARTO).toBe("reparto:set");
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining(["reparto:page", "reparto:get", "reparto:set"]),
    );
  });

  it("PD13: comunicados es solo del proveedor, con page/get/set", () => {
    expect(PERMISSION_DEFINITIONS.COMUNICADOS).toMatchObject({
      module: "comunicados",
      page: "comunicados:page",
      get: "comunicados:get",
      set: "comunicados:set",
      tipos: ["PROVEEDOR"],
    });
    expect(GET_PERMISSIONS.COMUNICADOS).toBe("comunicados:get");
    expect(SET_PERMISSIONS.COMUNICADOS).toBe("comunicados:set");
    const claves = ["comunicados:page", "comunicados:get", "comunicados:set"];
    expect(ALL_PERMISSIONS).toEqual(expect.arrayContaining(claves));
    expect(clavesDeTipo("PROVEEDOR")).toEqual(expect.arrayContaining(claves));
    expect(clavesDeTipo("TIENDA").filter((c) => c.startsWith("comunicados:"))).toEqual([]);
  });

  it("R8: la tienda obtiene los 17 módulos de siempre, en el mismo orden, más marketplace", () => {
    const modulos = modulosDePermisos("TIENDA").map((m) => m.module);
    expect(modulos).toEqual([...COMUNES.map((m) => m.module), "marketplace"]);
    const claves = clavesDeTipo("TIENDA");
    expect(claves).toHaveLength(51);
    expect(claves).not.toContain("vinculos:page");
    expect(claves).not.toContain("vinculos:get");
    expect(claves).not.toContain("vinculos:set");
    expect(claves).not.toContain("publicaciones:page");
    expect(claves).not.toContain("publicaciones:get");
    expect(claves).not.toContain("publicaciones:set");
    expect(claves).not.toContain("pedidos_b2b:page");
    expect(claves).not.toContain("pedidos_b2b:get");
    expect(claves).not.toContain("pedidos_b2b:set");
    expect(claves).not.toContain("entregas:page");
    expect(claves).not.toContain("entregas:get");
    expect(claves).not.toContain("entregas:set");
    expect(claves).not.toContain("reparto:page");
    expect(claves).not.toContain("reparto:get");
    expect(claves).not.toContain("reparto:set");
    expect(claves).toEqual(expect.arrayContaining(["marketplace:page", "marketplace:get", "marketplace:set"]));
  });

  it("el proveedor obtiene los 17 módulos de siempre más vinculos, publicaciones, pedidos_b2b, entregas, reparto y comunicados, y nada de marketplace", () => {
    const modulos = modulosDePermisos("PROVEEDOR").map((m) => m.module);
    expect(modulos).toEqual([
      ...COMUNES.map((m) => m.module),
      "vinculos",
      "publicaciones",
      "pedidos_b2b",
      "entregas",
      "reparto",
      "comunicados",
    ]);
    expect(modulos).toHaveLength(23);
    const claves = clavesDeTipo("PROVEEDOR");
    expect(claves).toHaveLength(66);
    expect(claves).toEqual(
      expect.arrayContaining([
        "entregas:page",
        "entregas:get",
        "entregas:set",
        "reparto:page",
        "reparto:get",
        "reparto:set",
        "publicaciones:page",
        "publicaciones:get",
        "publicaciones:set",
        "pedidos_b2b:page",
        "pedidos_b2b:get",
        "pedidos_b2b:set",
      ]),
    );
    expect(claves).not.toContain("marketplace:page");
    expect(claves).not.toContain("marketplace:get");
    expect(claves).not.toContain("marketplace:set");
    expect(claves).toEqual(expect.arrayContaining(["vinculos:page", "vinculos:get", "vinculos:set"]));
  });

  it("un módulo solo de proveedor aparece solo para proveedor, con sus claves", () => {
    const proveedor = modulosDePermisos("PROVEEDOR", FICTICIAS).map((m) => m.module);
    const tienda = modulosDePermisos("TIENDA", FICTICIAS).map((m) => m.module);
    expect(proveedor).toContain("ficticio_proveedor");
    expect(proveedor).not.toContain("catalogo");
    expect(tienda).not.toContain("ficticio_proveedor");
    expect(tienda).toContain("catalogo");

    const clavesProv = clavesDeTipo("PROVEEDOR", FICTICIAS);
    const clavesTienda = clavesDeTipo("TIENDA", FICTICIAS);
    expect(clavesProv).toEqual(
      expect.arrayContaining([
        "ficticio_proveedor:page",
        "ficticio_proveedor:get",
        "ficticio_proveedor:set",
      ]),
    );
    expect(clavesProv).not.toContain("catalogo:page");
    expect(clavesTienda).not.toContain("ficticio_proveedor:set");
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
    expect(moduloDeClave("ficticio_proveedor:set", FICTICIAS)?.tipos).toEqual([
      "PROVEEDOR",
    ]);
  });
});
