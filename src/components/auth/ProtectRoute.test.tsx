/**
 * ProtectRoute: acceso por permisos y por tipo de comercio (SPEC-PROV-002, D5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ProtectRoute from "./ProtectRoute";

const { push, replace, estado } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  estado: {
    pathname: "/ventas",
    tipo: undefined as string | undefined,
    admin: false,
    superAdmin: false,
    // Ruta permitida por permisos (réplica mínima de `canAccessRoute`)
    permitida: true,
    permisos: ["ventas:page"],
    moduloActivo: true,
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => estado.pathname,
}));
vi.mock("@/hooks/useConfiguracion", () => {
  const seguridad = { dobleFactor: false };
  return {
    useConfiguracion: () => ({ seguridad, isLoadingSeguridad: false }),
  };
});
vi.mock("@/lib/supabase/browserClient", () => ({
  getSupabaseBrowserClient: () => ({}),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({
    canAccessRoute: () => estado.permitida,
    isLoading: false,
    isInitialized: true,
    tenant: { Tipo: estado.tipo, PerfilProveedor: { ModuloPreventaActivo: estado.moduloActivo } },
    permissions: estado.permisos,
    isSuperAdmin: estado.superAdmin,
    isAdministrador: estado.admin,
  }),
}));

const renderizar = () =>
  render(
    <ProtectRoute>
      <div>contenido protegido</div>
    </ProtectRoute>,
  );

describe("ProtectRoute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    estado.pathname = "/ventas";
    estado.tipo = undefined;
    estado.admin = false;
    estado.superAdmin = false;
    estado.permitida = true;
    estado.permisos = ["ventas:page"];
    estado.moduloActivo = true;
  });

  describe("calle (SPEC-CALLE-002 D1)", () => {
    beforeEach(() => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["calle_preventa:page", "calle_preventa:get", "calle_preventa:set"];
    });

    it("con solo permisos de calle, el inicio lleva a /calle", () => {
      estado.pathname = "/dashboard";
      renderizar();
      expect(replace).toHaveBeenCalledWith("/calle");
      expect(screen.queryByText("contenido protegido")).toBeNull();
    });

    it("con otros permisos, o siendo administrador, el inicio es el de siempre", async () => {
      estado.pathname = "/dashboard";
      estado.permisos = [...estado.permisos, "ventas:page"];
      const { unmount } = renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      unmount();
      estado.permisos = ["calle_preventa:page"];
      estado.admin = true;
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
    });

    it("con el módulo apagado /calle abre y no redirige a ningún lado", async () => {
      estado.pathname = "/calle";
      estado.moduloActivo = false;
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
    });

    it("sin el permiso, o en una tienda, /calle vuelve al inicio", () => {
      estado.pathname = "/calle";
      estado.permitida = false;
      const { unmount } = renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
      unmount();
      push.mockClear();
      estado.permitida = true;
      estado.tipo = "TIENDA";
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
    });

    it("el perfil sigue abierto: ahí se configura el doble factor obligatorio", async () => {
      estado.pathname = "/perfil";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
    });
  });

  describe("tienda (R8: igual que antes)", () => {
    it("deja pasar una pantalla permitida", async () => {
      estado.tipo = "TIENDA";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    });

    it("sin tipo en el comercio también deja pasar", async () => {
      estado.tipo = undefined;
      estado.pathname = "/productos/marcas";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    });

    it("vuelve a /dashboard si le falta el permiso de la pantalla", () => {
      estado.tipo = "TIENDA";
      estado.permitida = false;
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
      expect(screen.queryByText("contenido protegido")).toBeNull();
    });

    it("vuelve a /dashboard si entra a una pantalla del proveedor, aunque sea administrador", () => {
      estado.tipo = "TIENDA";
      estado.admin = true;
      estado.pathname = "/portal-proveedor/perfil";
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
      expect(screen.queryByText("contenido protegido")).toBeNull();
    });

    it("tampoco deja pasar al superadmin de una tienda a /portal-proveedor/perfil", () => {
      estado.tipo = "TIENDA";
      estado.superAdmin = true;
      estado.pathname = "/portal-proveedor/perfil";
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
    });
  });

  describe("proveedor", () => {
    beforeEach(() => {
      estado.tipo = "PROVEEDOR";
    });

    it("el administrador entra a /portal-proveedor/perfil", async () => {
      estado.admin = true;
      estado.pathname = "/portal-proveedor/perfil";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    });

    it("el superadmin entra a /portal-proveedor/perfil", async () => {
      estado.superAdmin = true;
      estado.pathname = "/portal-proveedor/perfil";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
    });

    it("un empleado vuelve a /dashboard (la API igual responde 403)", () => {
      estado.admin = false;
      estado.pathname = "/portal-proveedor/perfil";
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
      expect(screen.queryByText("contenido protegido")).toBeNull();
    });

    it("vuelve a /dashboard en una pantalla exclusiva de tiendas", () => {
      estado.admin = true;
      estado.pathname = "/compras/marketplace";
      renderizar();
      expect(push).toHaveBeenCalledWith("/dashboard");
    });

    it("abre el link de una invitación: no redirige, la pantalla muestra el 403 de la API (PROV-003, R4)", async () => {
      estado.admin = true;
      estado.pathname = "/compras/marketplace/vincular/abc123";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    });

    it("las pantallas comunes siguen como en una tienda", async () => {
      estado.pathname = "/ventas";
      renderizar();
      expect(await screen.findByText("contenido protegido")).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    });
  });
});
