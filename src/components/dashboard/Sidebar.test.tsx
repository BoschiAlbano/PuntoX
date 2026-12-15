/**
 * Tests mínimos para Sidebar: render y enlaces de menú.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Sidebar from "./Sidebar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/ventas",
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  // Badge de cobros pendientes (solo activo con cobro diferido)
  useQuery: () => ({ data: undefined }),
}));
vi.mock("@/hooks/useConfiguracion", () => {
  const value = { configuracion: { puestoCajaSeparado: false } };
  return { useConfiguracion: () => value };
});
vi.mock("@/components/auth/sessionProvider", () => ({
  useSupabaseAuthContext: () => ({ session: { user: {} } }),
}));
vi.mock("@/lib/permissions/routePermissions", () => ({
  filtrarRutasPorPermisos: (_: any, items: any[]) => items,
}));
vi.mock("@/components/sucursal", () => ({
  SucursalSelector: () => <div data-testid="sucursal-selector">Sucursal</div>,
}));
// Permisos de página del usuario simulado; `null` = acceso a todas las rutas.
const { estado } = vi.hoisted(() => ({
  estado: {
    permisos: null as string[] | null,
    // Tipo del comercio (`undefined` = comercio sin tipo, como las tiendas de antes)
    tipo: undefined as string | undefined,
    // Fuerza el rol de administrador; `null` = lo deduce de `permisos`
    admin: null as boolean | null,
    superAdmin: false,
  },
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: () => ({
    branches: [{ Id: 1, Nombre: "Central" }],
    roles: [{ Tipo: "EMPLEADO" }],
    permissions: estado.permisos ?? [],
    // Réplica mínima del mapeo real: /caja/* requiere caja:page
    canAccessRoute: (ruta: string) =>
      estado.permisos === null ||
      (ruta.startsWith("/caja")
        ? estado.permisos.includes("caja:page")
        : ruta.startsWith("/portal-proveedor/vinculos")
          ? estado.permisos.includes("vinculos:page")
          : ruta.startsWith("/portal-proveedor/publicaciones")
            ? estado.permisos.includes("publicaciones:page")
            : ruta.startsWith("/compras/marketplace")
              ? estado.permisos.includes("marketplace:page")
              : estado.permisos.includes("ventas:page")),
    tenant: { OnboardingCompleto: true, Tipo: estado.tipo }, // sin esto los links apuntan a "#"
    isSuperAdmin: estado.superAdmin,
    // `permisos = null` simula un ADMINISTRADOR (acceso a todo)
    isAdministrador: estado.admin ?? estado.permisos === null,
  }),
}));
vi.mock("@/hooks/useTheme", () => ({
  useTheme: () => ({ theme: "light" }),
}));
vi.mock("next/image", () => ({
  default: (props: any) => <img {...props} alt={props.alt} />,
}));

describe("Sidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    estado.permisos = null;
    estado.tipo = undefined;
    estado.admin = null;
    estado.superAdmin = false;
  });

  it("renderiza sin crash y muestra enlace Ventas", () => {
    render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: /ventas/i })).toBeInTheDocument();
  });

  it("agrupa la navegación en secciones y muestra Productos al abrir Artículos", async () => {
    render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^clientes$/i })).toBeInTheDocument();
    const articulos = screen.getByRole("button", { name: /^artículos$/i });
    fireEvent.click(articulos);
    expect(
      await screen.findByRole("link", { name: /^productos$/i }),
    ).toHaveAttribute("href", "/productos");
  });
  describe("supervisión de caja (CAJA-001 T14)", () => {
    const abrirVentas = () =>
      fireEvent.click(screen.getByRole("button", { name: /^ventas$/i }));

    it("caja_supervision:page muestra el historial de cajas aunque no tenga caja:page", async () => {
      estado.permisos = ["caja_supervision:page"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      // Sin ventas:page: solo queda la sección con el historial
      const seccion = screen.getByRole("button", { name: /^ventas$/i });
      fireEvent.click(seccion);
      expect(
        await screen.findByRole("link", { name: /historial de cajas/i }),
      ).toHaveAttribute("href", "/caja/historial");
      // No concede la caja ordinaria
      expect(screen.queryByRole("link", { name: /caja actual/i })).toBeNull();
    });

    it("sin caja:page ni caja_supervision:page no aparece el historial", () => {
      estado.permisos = ["ventas:page"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      abrirVentas();
      expect(screen.queryByRole("link", { name: /historial de cajas/i })).toBeNull();
    });

    it("'Supervisión de caja' apunta a /caja/supervision con caja_supervision:page", async () => {
      estado.permisos = ["caja_supervision:page"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^ventas$/i }));
      expect(
        await screen.findByRole("link", { name: /supervisión de caja/i }),
      ).toHaveAttribute("href", "/caja/supervision");
    });

    it("ADMINISTRADOR ve 'Supervisión de caja' sin tener el permiso de página", async () => {
      estado.permisos = null;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      abrirVentas();
      expect(
        await screen.findByRole("link", { name: /supervisión de caja/i }),
      ).toHaveAttribute("href", "/caja/supervision");
    });

    it("caja:page sola no concede 'Supervisión de caja'", async () => {
      estado.permisos = ["ventas:page", "caja:page"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      abrirVentas();
      // La caja ordinaria sí está; la supervisión no
      expect(await screen.findByRole("link", { name: /caja actual/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /supervisión de caja/i })).toBeNull();
    });

    it("caja_supervision:get o :set sin :page tampoco muestran navegación", () => {
      estado.permisos = ["ventas:page", "caja_supervision:get", "caja_supervision:set"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      abrirVentas();
      expect(screen.queryByRole("link", { name: /historial de cajas/i })).toBeNull();
      expect(screen.queryByRole("link", { name: /supervisión de caja/i })).toBeNull();
    });
  });
  describe("tipo de comercio (SPEC-PROV-002)", () => {
    const seccionProveedor = () =>
      screen.queryByRole("button", { name: /^proveedor$/i });

    it("una tienda no ve la sección Proveedor ni 'Perfil comercial' (R8)", () => {
      estado.tipo = "TIENDA";
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccionProveedor()).toBeNull();
      expect(screen.queryByText(/perfil comercial/i)).toBeNull();
    });

    it("un comercio sin tipo se comporta como tienda (R8)", () => {
      estado.tipo = undefined;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccionProveedor()).toBeNull();
    });

    it("una tienda conserva las secciones de siempre, en el mismo orden", () => {
      estado.tipo = "TIENDA";
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      const secciones = screen
        .getAllByRole("button")
        .map((b) => b.textContent?.trim())
        .filter((t) =>
          [
            "Principal",
            "Ventas",
            "Artículos",
            "Clientes",
            "Proveedores",
            "Analíticas",
            "Gestión",
            "Sistema",
          ].includes(t ?? ""),
        );
      expect(secciones).toEqual([
        "Principal",
        "Ventas",
        "Artículos",
        "Clientes",
        "Proveedores",
        "Analíticas",
        "Gestión",
        "Sistema",
      ]);
    });

    it("el administrador de un proveedor ve 'Perfil comercial' y el menú de una tienda", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(
        await screen.findByRole("link", { name: /perfil comercial/i }),
      ).toHaveAttribute("href", "/portal-proveedor/perfil");
      // El resto del menú de una tienda sigue
      expect(screen.getByRole("button", { name: /^clientes$/i })).toBeInTheDocument();
    });

    it("el superadmin de un proveedor también lo ve", () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["ventas:page"];
      estado.admin = false;
      estado.superAdmin = true;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccionProveedor()).not.toBeNull();
    });

    it("un proveedor ve 'Tiendas vinculadas' y no 'Mis proveedores' (PROV-003)", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(
        await screen.findByRole("link", { name: /tiendas vinculadas/i }),
      ).toHaveAttribute("href", "/portal-proveedor/vinculos");
      fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
      expect(await screen.findByRole("link", { name: /^compras$/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /mis proveedores/i })).toBeNull();
    }, 20_000);

    it("una tienda ve 'Mis proveedores' bajo Compras y no 'Tiendas vinculadas' (PROV-003)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
      expect(
        await screen.findByRole("link", { name: /mis proveedores/i }),
      ).toHaveAttribute("href", "/compras/marketplace/proveedores");
      expect(screen.queryByText(/tiendas vinculadas/i)).toBeNull();
    });

    it("un empleado de un proveedor con vinculos:page ve la sección Proveedor sin 'Perfil comercial'", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["vinculos:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(
        await screen.findByRole("link", { name: /tiendas vinculadas/i }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/perfil comercial/i)).toBeNull();
    });

    it("un empleado de una tienda sin marketplace:page no ve 'Mis proveedores'", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = ["ventas:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      // `ventas:page` no abre `/compras/marketplace` en el mapeo (aquí simulado por permiso)
      expect(screen.queryByText(/mis proveedores/i)).toBeNull();
    });

    it("un proveedor ve 'Publicaciones' después de 'Tiendas vinculadas' y no 'Marketplace' (PROV-004)", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      const publicaciones = await screen.findByRole("link", { name: /^publicaciones$/i });
      expect(publicaciones).toHaveAttribute("href", "/portal-proveedor/publicaciones");
      const vinculadas = screen.getByRole("link", { name: /tiendas vinculadas/i });
      expect(
        vinculadas.compareDocumentPosition(publicaciones) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
      expect(await screen.findByRole("link", { name: /^compras$/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^marketplace$/i })).toBeNull();
    }, 20_000);

    it("una tienda ve 'Marketplace' antes de 'Mis proveedores' y no 'Publicaciones' (PROV-004)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
      const marketplace = await screen.findByRole("link", { name: /^marketplace$/i });
      expect(marketplace).toHaveAttribute("href", "/compras/marketplace");
      const misProveedores = screen.getByRole("link", { name: /mis proveedores/i });
      expect(
        marketplace.compareDocumentPosition(misProveedores) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.queryByText(/^publicaciones$/i)).toBeNull();
    });

    it("un empleado de un proveedor con solo publicaciones:page ve 'Publicaciones' y no 'Tiendas vinculadas'", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["publicaciones:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(
        await screen.findByRole("link", { name: /^publicaciones$/i }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/tiendas vinculadas/i)).toBeNull();
    });

    it("un empleado de un proveedor no ve la sección Proveedor", () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["ventas:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccionProveedor()).toBeNull();
      expect(screen.queryByText(/perfil comercial/i)).toBeNull();
    });
  });
});
