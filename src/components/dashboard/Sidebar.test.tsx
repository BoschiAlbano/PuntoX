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
  estado: { permisos: null as string[] | null },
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
        : estado.permisos.includes("ventas:page")),
    tenant: { OnboardingCompleto: true }, // sin esto los links apuntan a "#"
    isSuperAdmin: false,
    // `permisos = null` simula un ADMINISTRADOR (acceso a todo)
    isAdministrador: estado.permisos === null,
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
});
