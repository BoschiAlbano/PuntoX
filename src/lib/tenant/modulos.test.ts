import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  PERMISSION_MODULES,
  type DefinicionPermiso,
} from "@/lib/constants/permissions";
import {
  PREFIJOS_EXCLUSIVOS,
  clavesDeTipo,
  modulosActivos,
  modulosDePermisos,
  pasosOnboarding,
  rutaPermitida,
  tipoComercioDe,
} from "./modulos";

/** Rutas de pantalla que existen hoy en el dashboard (carpetas con `page.tsx`). */
function rutasDelDashboard(): string[] {
  const raiz = join(process.cwd(), "src", "app", "(dashboard)");
  const rutas: string[] = [];
  const recorrer = (dir: string, ruta: string) => {
    for (const nombre of readdirSync(dir)) {
      const completo = join(dir, nombre);
      if (!statSync(completo).isDirectory()) {
        if (nombre === "page.tsx") rutas.push(ruta || "/");
        continue;
      }
      // Los grupos `(x)` no suman segmento a la URL.
      const segmento = /^\(.*\)$/.test(nombre) ? "" : `/${nombre}`;
      recorrer(completo, ruta + segmento);
    }
  };
  recorrer(raiz, "");
  return rutas;
}

describe("tipoComercioDe", () => {
  it("normaliza vacío, desconocido y tipos inválidos a TIENDA (R8)", () => {
    for (const valor of [undefined, null, "", "tienda", "proveedor", "OTRO", 0, {}, []]) {
      expect(tipoComercioDe(valor)).toBe("TIENDA");
    }
    expect(tipoComercioDe("TIENDA")).toBe("TIENDA");
    expect(tipoComercioDe("PROVEEDOR")).toBe("PROVEEDOR");
  });
});

describe("rutaPermitida", () => {
  /** Tipo exclusivo de una ruta del dashboard, o null si es de los dos. */
  const exclusivaDe = (ruta: string) =>
    PREFIJOS_EXCLUSIVOS.find(
      ({ prefijo }) => ruta === prefijo || ruta.startsWith(`${prefijo}/`),
    )?.tipo ?? null;

  it("R8: la tienda puede usar todas las rutas de hoy (y ninguna exclusiva del proveedor)", () => {
    const rutas = rutasDelDashboard();
    expect(rutas.length).toBeGreaterThan(5);
    const comunes = rutas.filter((r) => exclusivaDe(r) !== "PROVEEDOR");
    for (const ruta of [...comunes, "/dashboard", "/ventas", "/compras", "/api/roles"]) {
      expect(rutaPermitida("TIENDA", ruta), ruta).toBe(true);
    }
    for (const ruta of rutas.filter((r) => exclusivaDe(r) === "PROVEEDOR")) {
      expect(rutaPermitida("TIENDA", ruta), ruta).toBe(false);
    }
  });

  it("el proveedor puede usar todo lo de la tienda más /portal-proveedor", () => {
    for (const ruta of rutasDelDashboard().filter((r) => exclusivaDe(r) !== "TIENDA")) {
      expect(rutaPermitida("PROVEEDOR", ruta, ["PREVENTA"]), ruta).toBe(true);
    }
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/perfil")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras")).toBe(true);
  });

  it("/portal-proveedor es solo del proveedor y /compras/marketplace solo de la tienda", () => {
    expect(rutaPermitida("TIENDA", "/portal-proveedor")).toBe(false);
    expect(rutaPermitida("TIENDA", "/portal-proveedor/perfil")).toBe(false);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace")).toBe(false);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace/invitaciones")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace")).toBe(true);
    expect(rutaPermitida("TIENDA", "/compras/marketplace/invitaciones")).toBe(true);
  });

  it("PROV-003: las pantallas de vínculos son de un solo tipo", () => {
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/vinculos")).toBe(true);
    expect(rutaPermitida("TIENDA", "/portal-proveedor/vinculos")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace/proveedores")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace/proveedores")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace/vincular/abc")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace/vincular/abc")).toBe(false);
  });

  it("PROV-004: publicaciones (proveedor) y marketplace (tienda) son de un solo tipo", () => {
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/publicaciones")).toBe(true);
    expect(rutaPermitida("TIENDA", "/portal-proveedor/publicaciones")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace")).toBe(false);
  });

  it("PROV-005: pedidos del proveedor y de la tienda son de un solo tipo", () => {
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/pedidos")).toBe(true);
    expect(rutaPermitida("TIENDA", "/portal-proveedor/pedidos")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace/pedidos")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace/pedidos")).toBe(false);
    expect(rutaPermitida("TIENDA", "/compras/marketplace/carrito")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace/carrito")).toBe(false);
  });

  it("compara por segmento, no por substring", () => {
    expect(rutaPermitida("TIENDA", "/portal-proveedores-x")).toBe(true);
    expect(rutaPermitida("TIENDA", "/portal-proveedor-x/algo")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace-viejo")).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplaces")).toBe(true);
    expect(rutaPermitida("TIENDA", "/x/portal-proveedor")).toBe(true);
  });

  it("ignora query, hash y barra final", () => {
    expect(rutaPermitida("TIENDA", "/portal-proveedor/")).toBe(false);
    expect(rutaPermitida("TIENDA", "/portal-proveedor?x=1")).toBe(false);
    expect(rutaPermitida("PROVEEDOR", "/compras/marketplace#a")).toBe(false);
  });

  it("un tipo inválido se comporta como TIENDA", () => {
    for (const tipo of [undefined, null, "", "xyz"]) {
      expect(rutaPermitida(tipo, "/portal-proveedor")).toBe(false);
      expect(rutaPermitida(tipo, "/compras/marketplace")).toBe(true);
    }
  });

  it("exporta los prefijos exclusivos para la guardia del servidor", () => {
    expect(PREFIJOS_EXCLUSIVOS).toEqual([
      { prefijo: "/portal-proveedor", tipo: "PROVEEDOR" },
      { prefijo: "/compras/marketplace", tipo: "TIENDA" },
      { prefijo: "/caja/rendiciones", tipo: "PROVEEDOR" },
      { prefijo: "/calle", tipo: "PROVEEDOR" },
    ]);
  });
});

describe("pasosOnboarding", () => {
  it("R8: la tienda conserva los 5 pasos de hoy", () => {
    expect(pasosOnboarding("TIENDA")).toEqual([
      "perfil",
      "fiscal",
      "ventas",
      "seguridad",
      "notificaciones",
    ]);
  });

  it("el proveedor suma perfil-comercial después de perfil", () => {
    expect(pasosOnboarding("PROVEEDOR")).toEqual([
      "perfil",
      "perfil-comercial",
      "fiscal",
      "ventas",
      "seguridad",
      "notificaciones",
    ]);
  });

  it("un tipo inválido da los pasos de la tienda y no comparte el arreglo", () => {
    expect(pasosOnboarding("???")).toEqual(pasosOnboarding("TIENDA"));
    pasosOnboarding("TIENDA").push("perfil-comercial");
    expect(pasosOnboarding("TIENDA")).toHaveLength(5);
  });
});

/** Módulos que piden la preventa activa (SPEC-CALLE-001 D2). */
const PREVENTA = ["preventa", "calle_preventa", "calle_reparto", "calle_autoventa"];

describe("preventa, módulo opcional (SPEC-CALLE-001 D1, D2, R1)", () => {
  const proveedor = (activo: unknown) => ({
    Tipo: "PROVEEDOR",
    PerfilProveedor: { ModuloPreventaActivo: activo },
  });

  it("está activo solo si un proveedor lo prendió", () => {
    expect(modulosActivos(proveedor(true))).toEqual(["PREVENTA"]);
    expect(modulosActivos(proveedor(false))).toEqual([]);
    expect(modulosActivos({ Tipo: "PROVEEDOR", PerfilProveedor: null })).toEqual([]);
    expect(modulosActivos({ ...proveedor(true), Tipo: "TIENDA" })).toEqual([]);
    expect(modulosActivos(null)).toEqual([]);
    expect(modulosActivos(undefined)).toEqual([]);
  });

  it("sus permisos se ofrecen solo con el módulo activo, y nunca a una tienda", () => {
    const de = (tipo: string, activos: "PREVENTA"[]) =>
      modulosDePermisos(tipo, undefined, activos)
        .map((m) => m.module)
        .filter((m) => PREVENTA.includes(m));
    expect(de("PROVEEDOR", ["PREVENTA"])).toEqual(PREVENTA);
    expect(de("PROVEEDOR", [])).toEqual([]);
    expect(de("TIENDA", ["PREVENTA"])).toEqual([]);
  });

  it("sus pantallas existen solo con el módulo activo", () => {
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/preventa/cartera", ["PREVENTA"])).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/preventa")).toBe(false);
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/preventa/zonas?x=1")).toBe(false);
    expect(rutaPermitida("TIENDA", "/portal-proveedor/preventa", ["PREVENTA"])).toBe(false);
    expect(rutaPermitida("PROVEEDOR", "/portal-proveedor/pedidos")).toBe(true);
  });
});

describe("pantallas de calle (SPEC-CALLE-002 D1)", () => {
  it("son solo del proveedor, y con el módulo apagado abren igual para mostrar el mensaje", () => {
    expect(rutaPermitida("PROVEEDOR", "/calle/clientes/7", ["PREVENTA"])).toBe(true);
    expect(rutaPermitida("PROVEEDOR", "/calle")).toBe(true);
    expect(rutaPermitida("TIENDA", "/calle", ["PREVENTA"])).toBe(false);
    expect(rutaPermitida("TIENDA", "/calles")).toBe(true);
  });
});

describe("módulos de permisos por tipo", () => {
  it("R8: la tienda obtiene los 17 módulos de siempre más marketplace (51 claves, sin vinculos, publicaciones, pedidos_b2b, entregas, reparto ni comunicados)", () => {
    const soloProveedor = ["vinculos", "publicaciones", "pedidos_b2b", "entregas", "reparto", "comunicados", ...PREVENTA];
    const modulos = modulosDePermisos("TIENDA").map((m) => m.module);
    expect(modulos).toEqual([
      ...PERMISSION_MODULES.filter((m) => !soloProveedor.includes(m)),
    ]);
    expect(modulos).toHaveLength(18);
    expect(modulos).toContain("marketplace");
    expect(modulos).not.toContain("vinculos");
    expect(modulos).not.toContain("publicaciones");
    expect(modulos).not.toContain("pedidos_b2b");
    expect(modulos).not.toContain("entregas");
    expect(modulos).not.toContain("reparto");
    expect(modulos).not.toContain("comunicados");
    expect(clavesDeTipo("TIENDA")).toEqual(
      ALL_PERMISSIONS.filter(
        (c) =>
          !c.startsWith("vinculos:") &&
          !c.startsWith("publicaciones:") &&
          !c.startsWith("pedidos_b2b:") &&
          !c.startsWith("entregas:") &&
          !c.startsWith("reparto:") &&
          !c.startsWith("comunicados:") &&
          !PREVENTA.includes(c.split(":")[0]),
      ),
    );
    expect(clavesDeTipo("TIENDA")).toHaveLength(51);
  });

  it("D10/D11/D12/PD10: el proveedor ve vinculos, publicaciones, pedidos_b2b, entregas, reparto y comunicados, y no marketplace (66 claves)", () => {
    const modulos = modulosDePermisos("PROVEEDOR").map((m) => m.module);
    expect(modulos).toHaveLength(23);
    expect(modulos).toContain("entregas");
    expect(modulos).toContain("reparto");
    expect(modulos).toContain("comunicados");
    expect(modulos).toContain("vinculos");
    expect(modulos).toContain("publicaciones");
    expect(modulos).toContain("pedidos_b2b");
    expect(modulos).not.toContain("marketplace");
    expect(clavesDeTipo("PROVEEDOR")).toEqual(
      ALL_PERMISSIONS.filter(
        (c) => !c.startsWith("marketplace:") && !PREVENTA.includes(c.split(":")[0]),
      ),
    );
    expect(clavesDeTipo("PROVEEDOR")).toHaveLength(66);
  });

  it("un tipo inválido obtiene lo de la tienda", () => {
    expect(clavesDeTipo(undefined)).toEqual(clavesDeTipo("TIENDA"));
    expect(modulosDePermisos("raro")).toEqual(modulosDePermisos("TIENDA"));
  });

  it("un módulo ficticio solo de proveedor aparece solo para proveedor", () => {
    const definiciones: Record<string, DefinicionPermiso> = {
      BASE: { module: "base", label: "Base", page: "base:page", get: "base:get" },
      FICTICIO_PROVEEDOR: {
        module: "ficticio_proveedor",
        label: "Ficticio proveedor",
        page: "ficticio_proveedor:page",
        get: "ficticio_proveedor:get",
        set: "ficticio_proveedor:set",
        tipos: ["PROVEEDOR"],
      },
    };
    expect(modulosDePermisos("PROVEEDOR", definiciones).map((m) => m.module)).toEqual([
      "base",
      "ficticio_proveedor",
    ]);
    expect(modulosDePermisos("TIENDA", definiciones).map((m) => m.module)).toEqual(["base"]);
    expect(clavesDeTipo("PROVEEDOR", definiciones)).toEqual([
      "base:page",
      "base:get",
      "ficticio_proveedor:page",
      "ficticio_proveedor:get",
      "ficticio_proveedor:set",
    ]);
    expect(clavesDeTipo("TIENDA", definiciones)).toEqual(["base:page", "base:get"]);
    // Un tipo desconocido no ve lo exclusivo del proveedor.
    expect(clavesDeTipo("desconocido", definiciones)).toEqual(["base:page", "base:get"]);
  });
});
