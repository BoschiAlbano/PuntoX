import { describe, it, expect } from "vitest";
import { rutaSoloAdministrador } from "./rutasSoloAdministrador";

describe("rutaSoloAdministrador", () => {
  it("marca el perfil comercial del proveedor", () => {
    expect(rutaSoloAdministrador("/portal-proveedor/perfil")).toBe(true);
    expect(rutaSoloAdministrador("/portal-proveedor/perfil/")).toBe(true);
    expect(rutaSoloAdministrador("/portal-proveedor/perfil?x=1")).toBe(true);
  });

  it("no marca ninguna pantalla de una tienda (R8)", () => {
    for (const ruta of [
      "/",
      "/dashboard",
      "/ventas",
      "/caja/supervision",
      "/configuracion/seguridad",
      "/empleados/roles",
      "/portal-proveedor-x/perfil",
    ]) {
      expect(rutaSoloAdministrador(ruta)).toBe(false);
    }
  });
});
