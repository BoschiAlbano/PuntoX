import { describe, expect, it } from "vitest";
import { tienePermisoParaRuta } from "@/lib/permissions/routePermissions";
import { rutaPermitida } from "@/lib/tenant/modulos";
import { RUTA_CALLE, soloDeCalle } from "./acceso";

const usuario = (permissions: string[], extra = {}) => ({
  tenant: { Tipo: "PROVEEDOR" },
  permissions,
  isAdministrador: false,
  isSuperAdmin: false,
  ...extra,
});
const CALLE = ["calle_preventa:page", "calle_preventa:get", "calle_preventa:set"];

describe("soloDeCalle (SPEC-CALLE-002 D1, PD10)", () => {
  it("sí: el rol Preventista, el rol Repartidor (SPEC-CALLE-003) y los dos juntos", () => {
    expect(soloDeCalle(usuario(["calle_reparto:page", "calle_reparto:set"]))).toBe(true);
    expect(soloDeCalle(usuario(["calle_autoventa:page", "calle_autoventa:set"]))).toBe(true);
    expect(soloDeCalle(usuario(CALLE))).toBe(true);
    expect(soloDeCalle(usuario([...CALLE, "calle_reparto:page"]))).toBe(true);
  });

  it.each([
    ["con otra pantalla", usuario([...CALLE, "ventas:page"])],
    ["sin permisos", usuario([])],
    ["administrador", usuario(CALLE, { isAdministrador: true })],
    ["superadmin", usuario(CALLE, { isSuperAdmin: true })],
    ["una tienda", usuario(CALLE, { tenant: { Tipo: "TIENDA" } })],
    ["sin comercio cargado", usuario(CALLE, { tenant: null })],
  ])("no: %s", (_, u) => {
    expect(soloDeCalle(u)).toBe(false);
  });

  it("no puede haber vueltas: a quien se manda a /calle, /calle lo deja entrar", () => {
    for (const permisos of [CALLE, ["calle_preventa:page"], ["calle_reparto:page"], ["calle_autoventa:page"], [...CALLE, "calle_reparto:page"]]) {
      const u = usuario(permisos);
      expect(soloDeCalle(u)).toBe(true);
      expect(tienePermisoParaRuta(permisos, RUTA_CALLE)).toBe(true);
      expect(rutaPermitida(u.tenant.Tipo, RUTA_CALLE, [])).toBe(true);
    }
  });
});
