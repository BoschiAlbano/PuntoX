/**
 * Tests mínimos para Sidebar: render y enlaces de menú.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Sidebar from "./Sidebar";

const ruta = vi.hoisted(() => ({ actual: "/ventas" }));
vi.mock("next/navigation", () => ({
  usePathname: () => ruta.actual,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: vi.fn(),
  // Badge de cobros pendientes (solo activo con cobro diferido) y de pedidos en revisión
  useQuery: (opts: { queryKey: readonly unknown[]; enabled?: boolean }) => {
    if (opts.queryKey[0] === "pedidos-proveedor-resumen") {
      consultasPedidos.push(opts.enabled);
      return { data: resumenPedidos.valor };
    }
    // Rendiciones de la calle sin recibir (SPEC-CALLE-003)
    if (opts.queryKey[0] === "rendiciones") {
      consultasRendiciones.push(opts.enabled);
      return { data: rendiciones.valor };
    }
    // Novedades sin leer de la tienda (SPEC-PROV-012, D11)
    if (opts.queryKey[1] === "novedades") {
      consultasNovedades.push(opts.enabled);
      return { data: novedades.valor };
    }
    // Número de pedidos sin confirmar de la tienda (SPEC-PROV-009, D12)
    if (opts.queryKey[0] === "marketplace") {
      consultasSinConfirmar.push(opts.enabled);
      return { data: sinConfirmar.valor };
    }
    return { data: undefined };
  },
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
// Lo que responde el resumen de pedidos y los `enabled` con que el menú lo pidió
const { resumenPedidos, consultasPedidos } = vi.hoisted(() => ({
  resumenPedidos: { valor: undefined as { enRevision: number } | undefined },
  consultasPedidos: [] as Array<boolean | undefined>,
}));
// Lo que responde el número de pedidos sin confirmar y los `enabled` con que el menú lo pidió
const { sinConfirmar, consultasSinConfirmar } = vi.hoisted(() => ({
  sinConfirmar: { valor: undefined as number | undefined },
  consultasSinConfirmar: [] as Array<boolean | undefined>,
}));
// Lo que responde la cantidad de novedades sin leer y los `enabled` con que el menú la pidió
const { novedades, consultasNovedades } = vi.hoisted(() => ({
  novedades: { valor: undefined as number | undefined },
  consultasNovedades: [] as Array<boolean | undefined>,
}));
// Rendiciones sin recibir y los `enabled` con que el menú las pidió
const { rendiciones, consultasRendiciones } = vi.hoisted(() => ({
  rendiciones: { valor: undefined as number | undefined },
  consultasRendiciones: [] as Array<boolean | undefined>,
}));
// Permisos de página del usuario simulado; `null` = acceso a todas las rutas.
const { estado } = vi.hoisted(() => ({
  estado: {
    permisos: null as string[] | null,
    // Tipo del comercio (`undefined` = comercio sin tipo, como las tiendas de antes)
    tipo: undefined as string | undefined,
    preventa: false,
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
          : ruta.startsWith("/portal-proveedor/publicaciones") ||
              ruta.startsWith("/portal-proveedor/categorias")
            ? estado.permisos.includes("publicaciones:page")
            : ruta.startsWith("/portal-proveedor/pedidos")
              ? estado.permisos.includes("pedidos_b2b:page")
              : ruta.startsWith("/portal-proveedor/entregas")
                ? estado.permisos.includes("entregas:page")
                : ruta.startsWith("/portal-proveedor/reparto")
                  ? estado.permisos.includes("reparto:page")
                  : ruta.startsWith("/portal-proveedor/comunicados") ||
                      ruta.startsWith("/portal-proveedor/promociones")
                  ? estado.permisos.includes("comunicados:page")
                  : ruta.startsWith("/compras/marketplace")
                    ? estado.permisos.includes("marketplace:page")
                    : estado.permisos.includes("ventas:page")),
    tenant: {
      OnboardingCompleto: true,
      Tipo: estado.tipo,
      PerfilProveedor: { ModuloPreventaActivo: estado.preventa },
    }, // sin esto los links apuntan a "#"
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
    estado.preventa = false;
    estado.admin = null;
    estado.superAdmin = false;
    resumenPedidos.valor = undefined;
    consultasPedidos.length = 0;
    sinConfirmar.valor = undefined;
    consultasSinConfirmar.length = 0;
    novedades.valor = undefined;
    consultasNovedades.length = 0;
    rendiciones.valor = undefined;
    consultasRendiciones.length = 0;
  });

  it("renderiza sin crash y muestra enlace Ventas", () => {
    render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: /ventas/i })).toBeInTheDocument();
  });

  describe("Rendiciones (SPEC-CALLE-003, D14)", () => {
    const enlace = () => screen.queryByRole("link", { name: /rendiciones/i });

    it("una tienda no la ve ni la consulta", () => {
      estado.preventa = true;
      rendiciones.valor = 3;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(enlace()).toBeNull();
      expect(consultasRendiciones).not.toContain(true);
    });

    it("un proveedor sin la preventa no ve nada nuevo, salvo que quede alguna sin recibir", () => {
      estado.tipo = "PROVEEDOR";
      rendiciones.valor = 0;
      const { unmount } = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(enlace()).toBeNull();
      unmount();
      rendiciones.valor = 1;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(enlace()).toHaveAttribute("href", "/caja/rendiciones");
    });

    it("con la preventa muestra cuántas entregaron y falta recibir", () => {
      estado.tipo = "PROVEEDOR";
      estado.preventa = true;
      rendiciones.valor = 2;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(enlace()).toHaveTextContent("2");
    });

    it("sin permiso de caja no se ofrece ni se consulta", () => {
      estado.tipo = "PROVEEDOR";
      estado.preventa = true;
      estado.permisos = ["ventas:page"];
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(enlace()).toBeNull();
      expect(consultasRendiciones).not.toContain(true);
    });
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

  it("'Cambios de precio' va después de 'Actualizar Precios' (SPEC-PREC-001)", async () => {
    render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
    await screen.findByRole("link", { name: /cambios de precio/i });
    const rutas = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(rutas[rutas.indexOf("/productos/actualizar-precios") + 1]).toBe("/productos/cambios-precio");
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
            "Marketplace",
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
        "Marketplace",
        "Clientes",
        "Proveedores",
        "Analíticas",
        "Gestión",
        "Sistema",
      ]);
    });

    it("Marketplace es una sección propia y Artículos no repite sus ítems (PROV-011 1.4.0)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      // Las secciones plegadas siguen en el DOM: se comprueba que cada ítem está una sola vez y dónde
      const seccion = screen.getByRole("button", { name: /^marketplace$/i });
      const siguiente = screen.getByRole("button", { name: /^clientes$/i });
      const despues = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      for (const name of [/^explorar marketplace$/i, /mis proveedores/i, /^mis pedidos$/i]) {
        const items = screen.getAllByRole("link", { name });
        expect(items).toHaveLength(1);
        expect(despues(seccion, items[0])).toBe(true);
        expect(despues(items[0], siguiente)).toBe(true);
      }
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

    it("una tienda ve 'Mis proveedores' en Marketplace y no 'Tiendas vinculadas' (PROV-003)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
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
      expect(screen.queryByRole("link", { name: /^explorar marketplace$/i })).toBeNull();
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
      expect(screen.queryByRole("link", { name: /^explorar marketplace$/i })).toBeNull();
    }, 20_000);

    it("una tienda ve 'Marketplace' antes de 'Mis proveedores' y no 'Publicaciones' (PROV-004)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
      const marketplace = await screen.findByRole("link", { name: /^explorar marketplace$/i });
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

    it("un proveedor ve 'Pedidos' después de 'Publicaciones' y no 'Mis pedidos' (PROV-005)", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      const pedidos = await screen.findByRole("link", { name: /^pedidos$/i });
      expect(pedidos).toHaveAttribute("href", "/portal-proveedor/pedidos");
      const publicaciones = screen.getByRole("link", { name: /^publicaciones$/i });
      expect(
        publicaciones.compareDocumentPosition(pedidos) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /^artículos$/i }));
      expect(await screen.findByRole("link", { name: /^compras$/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^mis pedidos$/i })).toBeNull();
    }, 20_000);

    it("una tienda ve 'Mis pedidos' después de 'Mis proveedores' y no 'Pedidos' (PROV-005)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
      const misPedidos = await screen.findByRole("link", { name: /^mis pedidos$/i });
      expect(misPedidos).toHaveAttribute("href", "/compras/marketplace/pedidos");
      const misProveedores = screen.getByRole("link", { name: /mis proveedores/i });
      expect(
        misProveedores.compareDocumentPosition(misPedidos) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.queryByText(/^pedidos$/i)).toBeNull();
    });

    it("un empleado de un proveedor con solo pedidos_b2b:page ve 'Pedidos' y no 'Publicaciones'", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["pedidos_b2b:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(await screen.findByRole("link", { name: /^pedidos$/i })).toBeInTheDocument();
      expect(screen.queryByText(/^publicaciones$/i)).toBeNull();
    });

    it("un proveedor ve 'Reparto' después de 'Pedidos' y una tienda no (PROV-007)", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      const reparto = await screen.findByRole("link", { name: /^reparto$/i });
      expect(reparto).toHaveAttribute("href", "/portal-proveedor/reparto");
      const pedidos = screen.getByRole("link", { name: /^pedidos$/i });
      expect(
        pedidos.compareDocumentPosition(reparto) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }, 20_000);

    it("un proveedor ve 'Entregas' entre 'Pedidos' y 'Reparto' y una tienda no (PROV-008)", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      const entregas = await screen.findByRole("link", { name: /^entregas$/i });
      expect(entregas).toHaveAttribute("href", "/portal-proveedor/entregas");
      const pedidos = screen.getByRole("link", { name: /^pedidos$/i });
      const reparto = screen.getByRole("link", { name: /^reparto$/i });
      expect(
        pedidos.compareDocumentPosition(entregas) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        entregas.compareDocumentPosition(reparto) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }, 20_000);

    it("una tienda no ve 'Entregas' (PROV-008)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
      expect(await screen.findByRole("link", { name: /^mis pedidos$/i })).toBeInTheDocument();
      expect(screen.queryByText(/^entregas$/i)).toBeNull();
    });

    it("un empleado de un proveedor con solo entregas:page ve 'Entregas' y no 'Reparto'", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["entregas:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(await screen.findByRole("link", { name: /^entregas$/i })).toBeInTheDocument();
      expect(screen.queryByText(/^reparto$/i)).toBeNull();
    });

    it("una tienda no ve 'Reparto' (PROV-007)", async () => {
      estado.tipo = "TIENDA";
      estado.permisos = null; // administrador
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
      expect(await screen.findByRole("link", { name: /^mis pedidos$/i })).toBeInTheDocument();
      expect(screen.queryByText(/^reparto$/i)).toBeNull();
    });

    it("un empleado de un proveedor con solo reparto:page ve 'Reparto' y no 'Pedidos'", async () => {
      estado.tipo = "PROVEEDOR";
      estado.permisos = ["reparto:page"];
      estado.admin = false;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      fireEvent.click(seccionProveedor()!);
      expect(await screen.findByRole("link", { name: /^reparto$/i })).toBeInTheDocument();
      expect(screen.queryByText(/^pedidos$/i)).toBeNull();
    });

    describe("pedidos en revisión junto a 'Pedidos' (PROV-005, T11)", () => {
      /** El link "Pedidos" del menú (con el número, si lo hay). */
      const linkPedidos = async () => {
        fireEvent.click(seccionProveedor()!);
        return screen.findByRole("link", { name: /^(\d+\+?\s*)?pedidos$/i });
      };

      it("un proveedor con acceso ve cuántos pedidos esperan revisión", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = null; // administrador
        resumenPedidos.valor = { enRevision: 3 };
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        const link = await linkPedidos();
        expect(link).toHaveAttribute("href", "/portal-proveedor/pedidos");
        expect(link).toHaveTextContent("3");
        // Pide el número solo porque es proveedor y tiene acceso
        expect(consultasPedidos).toContain(true);
      });

      it("con 99 o más muestra '99+'", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = null;
        resumenPedidos.valor = { enRevision: 140 };
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect(await linkPedidos()).toHaveTextContent("99+");
      });

      it("sin pedidos en revisión no muestra ningún número", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = null;
        resumenPedidos.valor = { enRevision: 0 };
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect((await linkPedidos()).textContent).toBe("Pedidos");
      });

      it("si todavía no llegó el resumen no muestra ningún número", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = null;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect((await linkPedidos()).textContent).toBe("Pedidos");
      });

      it("sin pedidos_b2b:page no consulta el resumen y no hay 'Pedidos'", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = ["publicaciones:page"];
        estado.admin = false;
        resumenPedidos.valor = { enRevision: 5 };
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        fireEvent.click(seccionProveedor()!);
        expect(await screen.findByRole("link", { name: /^publicaciones$/i })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: /^(\d+\+?\s*)?pedidos$/i })).toBeNull();
        expect(consultasPedidos.every((enabled) => enabled === false)).toBe(true);
      });

      it("una tienda no consulta el resumen ni ve el número en 'Mis pedidos'", async () => {
        estado.tipo = "TIENDA";
        estado.permisos = null;
        resumenPedidos.valor = { enRevision: 5 };
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
        const misPedidos = await screen.findByRole("link", { name: /^mis pedidos$/i });
        expect(misPedidos.textContent).toBe("Mis pedidos");
        expect(consultasPedidos.every((enabled) => enabled === false)).toBe(true);
      });
    });

    describe("pedidos sin confirmar junto a 'Mis pedidos' (PROV-009, D12)", () => {
      /** El link "Mis pedidos" del menú (con el número, si lo hay). */
      const linkMisPedidos = async () => {
        fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
        return screen.findByRole("link", { name: /^(\d+\+?\s*)?mis pedidos$/i });
      };

      it("una tienda ve cuántos pedidos entregados le faltan confirmar", async () => {
        estado.tipo = "TIENDA";
        estado.permisos = null;
        sinConfirmar.valor = 2;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        const link = await linkMisPedidos();
        expect(link).toHaveAttribute("href", "/compras/marketplace/pedidos");
        expect(link).toHaveTextContent("2");
        expect(consultasSinConfirmar).toContain(true);
      });

      it("con 99 o más muestra '99+'", async () => {
        estado.tipo = "TIENDA";
        estado.permisos = null;
        sinConfirmar.valor = 140;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect(await linkMisPedidos()).toHaveTextContent("99+");
      });

      it("sin pedidos sin confirmar, o si todavía no llegó el número, no muestra ninguno", async () => {
        estado.tipo = "TIENDA";
        estado.permisos = null;
        sinConfirmar.valor = 0;
        const { unmount } = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect((await linkMisPedidos()).textContent).toBe("Mis pedidos");
        unmount();

        sinConfirmar.valor = undefined;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect((await linkMisPedidos()).textContent).toBe("Mis pedidos");
      });

      it("sin marketplace:page no pide el número", async () => {
        estado.tipo = "TIENDA";
        estado.permisos = ["ventas:page"];
        estado.admin = false;
        sinConfirmar.valor = 5;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect(screen.queryByRole("link", { name: /mis pedidos$/i })).toBeNull();
        expect(consultasSinConfirmar.every((enabled) => enabled === false)).toBe(true);
      });

      it("un proveedor no pide el número de pedidos sin confirmar", async () => {
        estado.tipo = "PROVEEDOR";
        estado.permisos = null;
        sinConfirmar.valor = 5;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);

        expect(consultasSinConfirmar.every((enabled) => enabled === false)).toBe(true);
      });
    });

    describe("comunicados y novedades (seguir-comunicados T02)", () => {
      const link = (name: string) => screen.queryByRole("link", { name });

      it("un proveedor ve 'Comunicados' y no los ítems de la tienda", async () => {
        estado.tipo = "PROVEEDOR";
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        fireEvent.click(seccionProveedor()!);
        expect(await screen.findByRole("link", { name: "Comunicados" })).toHaveAttribute(
          "href",
          "/portal-proveedor/comunicados",
        );
        // Una sola: la de la tienda no aparece
        expect(link("Promociones")).toHaveAttribute("href", "/portal-proveedor/promociones");
        expect(link("Novedades")).toBeNull();
        expect(link("Proveedores que sigo")).toBeNull();
      }, 20_000);

      it("una tienda ve 'Novedades' y 'Proveedores que sigo' y no 'Comunicados'", async () => {
        estado.tipo = "TIENDA";
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
        expect(await screen.findByRole("link", { name: "Novedades" })).toHaveAttribute(
          "href",
          "/compras/marketplace/novedades",
        );
        expect(link("Proveedores que sigo")).toHaveAttribute("href", "/compras/marketplace/seguidos");
        expect(link("Promociones")).toHaveAttribute("href", "/compras/marketplace/promociones");
        expect(link("Comunicados")).toBeNull();
      }, 20_000);

      it("un empleado del proveedor ve 'Comunicados' solo con comunicados:page", async () => {
        estado.tipo = "PROVEEDOR";
        estado.admin = false;
        estado.permisos = ["reparto:page"];
        const { unmount } = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        fireEvent.click(seccionProveedor()!);
        expect(await screen.findByRole("link", { name: "Reparto" })).toBeInTheDocument();
        expect(link("Comunicados")).toBeNull();
        expect(link("Promociones")).toBeNull();
        unmount();

        estado.permisos = ["comunicados:page"];
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        fireEvent.click(seccionProveedor()!);
        expect(await screen.findByRole("link", { name: "Comunicados" })).toBeInTheDocument();
        expect(link("Promociones")).toBeInTheDocument();
        expect(link("Reparto")).toBeNull();
      }, 20_000);
    });

    describe("novedades sin leer (SPEC-PROV-012, D11)", () => {
      const linkNovedades = async () => {
        fireEvent.click(screen.getByRole("button", { name: /^marketplace$/i }));
        return screen.findByRole("link", { name: /^(\d+\+?\s*)?novedades$/i });
      };

      it.each([
        [3, "3"],
        [140, "99+"],
      ])("con %i sin leer muestra %s", async (cantidad, texto) => {
        estado.tipo = "TIENDA";
        novedades.valor = cantidad;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect(await linkNovedades()).toHaveTextContent(texto);
        expect(consultasNovedades).toContain(true);
      });

      it("sin novedades sin leer no muestra número", async () => {
        estado.tipo = "TIENDA";
        novedades.valor = 0;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect((await linkNovedades()).textContent).toBe("Novedades");
      });

      it("un empleado la pide solo con marketplace:get", async () => {
        estado.tipo = "TIENDA";
        estado.admin = false;
        estado.permisos = ["marketplace:page"];
        novedades.valor = 3;
        const { unmount } = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect((await linkNovedades()).textContent).toBe("Novedades");
        expect(consultasNovedades.every((enabled) => enabled === false)).toBe(true);
        unmount();

        estado.permisos = ["marketplace:page", "marketplace:get"];
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect(await linkNovedades()).toHaveTextContent("3");
      }, 20_000);

      it("un proveedor no la pide", () => {
        estado.tipo = "PROVEEDOR";
        novedades.valor = 3;
        render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
        expect(consultasNovedades.every((enabled) => enabled === false)).toBe(true);
      });
    });

    it("Preventa se ve solo en un proveedor con el módulo prendido (SPEC-CALLE-001 R1)", () => {
      const seccion = () => screen.queryByRole("button", { name: /^preventa$/i });
      estado.tipo = "PROVEEDOR";
      const { unmount } = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccion()).toBeNull();
      unmount();

      estado.preventa = true;
      const prendido = render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccion()).not.toBeNull();
      expect(screen.getByRole("link", { name: /ruta del día/i })).toHaveAttribute(
        "href", "/portal-proveedor/preventa/ruta",
      );
      expect(screen.getByRole("link", { name: "Cargas" })).toHaveAttribute(
        "href", "/portal-proveedor/preventa/cargas",
      );
      expect(screen.getByRole("link", { name: "Calle" })).toHaveAttribute("href", "/calle");
      prendido.unmount();

      estado.tipo = "TIENDA";
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      expect(seccion()).toBeNull();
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

  describe("ítem marcado en las subpantallas del Marketplace (SPEC-PROV-011)", () => {
    it.each([
      ["/compras/marketplace/proveedores/12", "Mis proveedores"],
      ["/compras/marketplace/productos", "Explorar marketplace"],
      ["/compras/marketplace/pedidos/5/recepcion", "Mis pedidos"],
      ["/compras/marketplace/asociaciones", "Mis pedidos"],
      ["/compras/marketplace/novedades", "Novedades"],
      ["/compras/marketplace/promociones", "Promociones"],
      ["/compras/marketplace/seguidos", "Proveedores que sigo"],
    ])("%s marca solo %s", async (pathname, etiqueta) => {
      ruta.actual = pathname;
      estado.tipo = "TIENDA";
      estado.permisos = null;
      render(<Sidebar isCollapsed={false} onToggle={vi.fn()} />);
      await screen.findByRole("link", { name: new RegExp(etiqueta, "i") });
      const marcados = document.querySelectorAll("a[aria-current=\"page\"]");
      expect(marcados).toHaveLength(1);
      expect(marcados[0]).toHaveTextContent(etiqueta);
      ruta.actual = "/ventas";
    }, 20_000);
  });
});
