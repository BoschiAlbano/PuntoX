/**
 * Tests para routePermissions: getPermisoForRoute, tienePermisoParaRuta.
 */
import { describe, it, expect } from "vitest";
import {
  getPermisoForRoute,
  getPermisosForRoute,
  tienePermisoParaRuta,
  filtrarRutasPorPermisos,
  PERMISO_KEY_TO_NAME,
  ROUTE_TO_PERMISO_KEY,
} from "./routePermissions";

describe("getPermisoForRoute", () => {
  it("retorna el permiso para rutas exactas", () => {
    expect(getPermisoForRoute("/ventas")).toBe("ventas:page");
    expect(getPermisoForRoute("/caja")).toBe("caja:page");
    expect(getPermisoForRoute("/productos")).toBe("productos:page");
    expect(getPermisoForRoute("/clientes")).toBe("clientes:page");
  });

  it("retorna permiso para rutas anidadas por prefijo", () => {
    expect(getPermisoForRoute("/configuracion/seguridad")).toBe("configuracion:page");
  });

  it("retorna null para rutas sin permiso mapeado", () => {
    expect(getPermisoForRoute("/ruta-inexistente")).toBeNull();
  });

  it("normaliza la ruta (quita query y trailing slash)", () => {
    expect(getPermisoForRoute("/ventas?foo=1")).toBe("ventas:page");
    expect(getPermisoForRoute("/ventas/")).toBe("ventas:page");
  });
});

describe("tienePermisoParaRuta", () => {
  it("retorna true cuando el usuario tiene el permiso", () => {
    expect(tienePermisoParaRuta(["ventas:page", "productos:page"], "/ventas")).toBe(true);
  });

  it("retorna false cuando el usuario no tiene el permiso", () => {
    expect(tienePermisoParaRuta(["productos:page"], "/ventas")).toBe(false);
  });

  it("retorna true para rutas sin permiso requerido", () => {
    expect(tienePermisoParaRuta([], "/ruta-desconocida")).toBe(true);
  });
});

describe("PERMISO_KEY_TO_NAME", () => {
  it("tiene un nombre legible para cada permiso de página de ROUTE_TO_PERMISO_KEY", () => {
    expect(PERMISO_KEY_TO_NAME["ventas:page"]).toBe("Ventas");
    for (const key of Object.values(ROUTE_TO_PERMISO_KEY).flat()) {
      expect(PERMISO_KEY_TO_NAME[key]).toBeTruthy();
    }
  });
});

describe("caja y supervisión de caja (CAJA-002 T13)", () => {
  const supervisor = ["caja_supervision:page"];
  const cajero = ["caja:page"];

  it("la ruta más específica gana: /caja/supervision no cae en /caja", () => {
    expect(getPermisosForRoute("/caja/supervision")).toEqual(["caja_supervision:page"]);
    expect(getPermisosForRoute("/caja/supervision/")).toEqual(["caja_supervision:page"]);
    expect(getPermisosForRoute("/caja")).toEqual(["caja:page"]);
    expect(getPermisosForRoute("/caja/cobros")).toEqual(["caja:page"]);
    expect(getPermisosForRoute("/caja/gastos")).toEqual(["caja:page"]);
    expect(getPermisoForRoute("/caja/supervision")).toBe("caja_supervision:page");
  });

  it("el historial y su detalle aceptan caja:page o caja_supervision:page", () => {
    expect(getPermisosForRoute("/caja/historial")).toEqual([
      "caja:page",
      "caja_supervision:page",
    ]);
    expect(getPermisosForRoute("/caja/historial/5")).toEqual([
      "caja:page",
      "caja_supervision:page",
    ]);
  });

  it("un supervisor solo con caja_supervision:page entra a la supervisión, al historial y al detalle", () => {
    expect(tienePermisoParaRuta(supervisor, "/caja/supervision")).toBe(true);
    expect(tienePermisoParaRuta(supervisor, "/caja/historial")).toBe(true);
    expect(tienePermisoParaRuta(supervisor, "/caja/historial/5")).toBe(true);
  });

  it("un supervisor solo con caja_supervision:page no entra a la caja, cobros ni gastos", () => {
    expect(tienePermisoParaRuta(supervisor, "/caja")).toBe(false);
    expect(tienePermisoParaRuta(supervisor, "/caja/cobros")).toBe(false);
    expect(tienePermisoParaRuta(supervisor, "/caja/gastos")).toBe(false);
  });

  it("un cajero con caja:page no entra a la supervisión pero sí a la caja y al historial", () => {
    expect(tienePermisoParaRuta(cajero, "/caja/supervision")).toBe(false);
    expect(tienePermisoParaRuta(cajero, "/caja")).toBe(true);
    expect(tienePermisoParaRuta(cajero, "/caja/cobros")).toBe(true);
    expect(tienePermisoParaRuta(cajero, "/caja/historial/5")).toBe(true);
  });

  it("caja_supervision:get o :set sin :page no abren ninguna ruta de caja", () => {
    const sinPage = ["caja_supervision:get", "caja_supervision:set"];
    expect(tienePermisoParaRuta(sinPage, "/caja/supervision")).toBe(false);
    expect(tienePermisoParaRuta(sinPage, "/caja/historial")).toBe(false);
  });

  it("filtrarRutasPorPermisos respeta los permisos alternativos", () => {
    const rutas = [
      { href: "/caja" },
      { href: "/caja/historial" },
      { href: "/caja/supervision" },
    ];
    expect(filtrarRutasPorPermisos(rutas, supervisor).map((r) => r.href)).toEqual([
      "/caja/historial",
      "/caja/supervision",
    ]);
    expect(filtrarRutasPorPermisos(rutas, cajero).map((r) => r.href)).toEqual([
      "/caja",
      "/caja/historial",
    ]);
  });
});

describe("vínculos comerciales (PROV-003 T03)", () => {
  it("/compras/marketplace pide marketplace:page y no compras:page", () => {
    expect(getPermisosForRoute("/compras/marketplace/proveedores")).toEqual(["marketplace:page"]);
    expect(getPermisosForRoute("/compras/marketplace/vincular/abc")).toEqual(["marketplace:page"]);
    expect(getPermisosForRoute("/compras")).toEqual(["compras:page"]);
    expect(tienePermisoParaRuta(["compras:page"], "/compras/marketplace/proveedores")).toBe(false);
    expect(tienePermisoParaRuta(["marketplace:page"], "/compras/marketplace/proveedores")).toBe(true);
  });

  it("/portal-proveedor/vinculos pide vinculos:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/vinculos")).toEqual(["vinculos:page"]);
    expect(tienePermisoParaRuta(["ventas:page"], "/portal-proveedor/vinculos")).toBe(false);
    expect(tienePermisoParaRuta(["vinculos:page"], "/portal-proveedor/vinculos")).toBe(true);
    // El perfil comercial sigue sin permiso de módulo (lo ve solo el administrador)
    expect(getPermisosForRoute("/portal-proveedor/perfil")).toBeNull();
  });

  it("PROV-004: /portal-proveedor/publicaciones pide publicaciones:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/publicaciones")).toEqual(["publicaciones:page"]);
    expect(tienePermisoParaRuta(["vinculos:page"], "/portal-proveedor/publicaciones")).toBe(false);
    expect(tienePermisoParaRuta(["publicaciones:page"], "/portal-proveedor/publicaciones")).toBe(true);
    expect(tienePermisoParaRuta(["marketplace:page"], "/compras/marketplace")).toBe(true);
  });

  it("PROV-005: /portal-proveedor/pedidos pide pedidos_b2b:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/pedidos")).toEqual(["pedidos_b2b:page"]);
    expect(getPermisosForRoute("/portal-proveedor/pedidos/new")).toEqual(["pedidos_b2b:page"]);
    expect(tienePermisoParaRuta(["publicaciones:page"], "/portal-proveedor/pedidos")).toBe(false);
    expect(tienePermisoParaRuta(["pedidos_b2b:page"], "/portal-proveedor/pedidos")).toBe(true);
  });

  it("PROV-008: /portal-proveedor/entregas pide entregas:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/entregas")).toEqual(["entregas:page"]);
    expect(getPermisosForRoute("/portal-proveedor/entregas/hoja")).toEqual(["entregas:page"]);
    expect(tienePermisoParaRuta(["reparto:page"], "/portal-proveedor/entregas")).toBe(false);
    expect(tienePermisoParaRuta(["entregas:page"], "/portal-proveedor/entregas")).toBe(true);
  });

  it("PROV-007: /portal-proveedor/reparto pide reparto:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/reparto")).toEqual(["reparto:page"]);
    expect(getPermisosForRoute("/portal-proveedor/reparto/zonas")).toEqual(["reparto:page"]);
    expect(tienePermisoParaRuta(["pedidos_b2b:page"], "/portal-proveedor/reparto")).toBe(false);
    expect(tienePermisoParaRuta(["reparto:page"], "/portal-proveedor/reparto")).toBe(true);
  });

  it("seguir-comunicados: /portal-proveedor/comunicados pide comunicados:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/comunicados")).toEqual(["comunicados:page"]);
    expect(getPermisosForRoute("/portal-proveedor/comunicados/new")).toEqual(["comunicados:page"]);
    expect(tienePermisoParaRuta(["publicaciones:page"], "/portal-proveedor/comunicados")).toBe(false);
    expect(tienePermisoParaRuta(["comunicados:get", "comunicados:set"], "/portal-proveedor/comunicados")).toBe(false);
    expect(tienePermisoParaRuta(["comunicados:page"], "/portal-proveedor/comunicados")).toBe(true);
  });

  it("PROV-013: /portal-proveedor/promociones pide comunicados:page", () => {
    expect(getPermisosForRoute("/portal-proveedor/promociones")).toEqual(["comunicados:page"]);
    expect(tienePermisoParaRuta(["publicaciones:page"], "/portal-proveedor/promociones")).toBe(false);
    expect(tienePermisoParaRuta(["comunicados:page"], "/portal-proveedor/promociones")).toBe(true);
  });

  it.each([
    "/compras/marketplace/novedades",
    "/compras/marketplace/seguidos",
    "/compras/marketplace/promociones",
  ])(
    "%s pide marketplace:page",
    (ruta) => {
      expect(getPermisosForRoute(ruta)).toEqual(["marketplace:page"]);
      expect(tienePermisoParaRuta(["compras:page"], ruta)).toBe(false);
      expect(tienePermisoParaRuta(["marketplace:page"], ruta)).toBe(true);
    },
  );

  it("PROV-009: la recepción y los artículos asociados de la tienda piden marketplace:page", () => {
    expect(getPermisosForRoute("/compras/marketplace/asociaciones")).toEqual(["marketplace:page"]);
    expect(getPermisosForRoute("/compras/marketplace/pedidos/5/recepcion")).toEqual(["marketplace:page"]);
    expect(tienePermisoParaRuta(["compras:page"], "/compras/marketplace/asociaciones")).toBe(false);
    expect(tienePermisoParaRuta(["marketplace:page"], "/compras/marketplace/asociaciones")).toBe(true);
  });

  it("PROV-005: el carrito y los pedidos de la tienda piden marketplace:page", () => {
    expect(getPermisosForRoute("/compras/marketplace/pedidos")).toEqual(["marketplace:page"]);
    expect(getPermisosForRoute("/compras/marketplace/carrito")).toEqual(["marketplace:page"]);
    expect(tienePermisoParaRuta(["compras:page"], "/compras/marketplace/pedidos")).toBe(false);
    expect(tienePermisoParaRuta(["marketplace:page"], "/compras/marketplace/carrito")).toBe(true);
  });

  it("STOCK-001: las transferencias piden transferencias:page y no dan acceso a Sucursales", () => {
    expect(getPermisosForRoute("/sucursales/transferencias")).toEqual(["transferencias:page"]);
    expect(getPermisosForRoute("/sucursales/transferencias/12")).toEqual(["transferencias:page"]);
    expect(tienePermisoParaRuta(["transferencias:page"], "/sucursales")).toBe(false);
    expect(tienePermisoParaRuta(["sucursales:page"], "/sucursales/transferencias")).toBe(false);
  });
});

describe("Comprobantes (SPEC-FISC-004)", () => {
  it("el listado pide comprobantes:page; el detalle sigue abierto para quien llega de otra pantalla", () => {
    expect(tienePermisoParaRuta(["ventas:page", "comprobantes:get"], "/comprobantes")).toBe(false);
    expect(tienePermisoParaRuta(["comprobantes:page"], "/comprobantes")).toBe(true);
    expect(tienePermisoParaRuta(["comprobantes:page"], "/comprobantes?estado=no")).toBe(true);
    expect(tienePermisoParaRuta([], "/comprobantes/125")).toBe(true);
  });
});
