/**
 * Tests mínimos para RolesCRUD: render sin crash y muestra botón de crear rol.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithQueryClient } from "@/test/render";
import RolesCRUD from "./RolesCRUD";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    addToast: vi.fn(),
    useDisclosure: () => ({ isOpen: false, onOpen: vi.fn(), onClose: vi.fn() }),
    Modal: ({ children, isOpen }: any) => isOpen ? <div data-testid="modal">{typeof children === 'function' ? children(() => {}) : children}</div> : null,
    ModalContent: ({ children }: any) => <div>{typeof children === 'function' ? children(() => {}) : children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

vi.mock("@/hooks/useRoles", () => ({
  useRoles: vi.fn(() => ({
    rolesData: { roles: [] },
    isLoading: false,
    isError: false,
    createRol: { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false },
    updateRol: { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false },
    deleteRol: { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false },
    refetch: vi.fn(),
  })),
}));

vi.mock("../loading/loading", () => ({
  LoadingComponent: () => <div>Loading...</div>,
}));

vi.mock("@/lib/constants/comprobantes", () => ({
  PERMISSIONS: {
    VENTAS: "VENTAS",
    CAJA: "CAJA",
  },
  TIPO_PERFIL: {
    ADMINISTRADOR: "ADMINISTRADOR",
    EMPLEADO: "EMPLEADO",
  },
}));

vi.mock("@/lib/auth/errorHandler", () => ({ handleError: vi.fn() }));

describe("RolesCRUD", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("marca los roles que creó un módulo (SPEC-CALLE-001)", async () => {
    const rol = (Id: number, nombre: string, predefinido: boolean) => ({
      Id, nombre, predefinido, tipo: "EMPLEADO", descripcion: null, usuarios: 0, permisos: [],
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [rol(1, "Preventista", true), rol(2, "Mostrador", false)],
        pagination: { total: 2, page: 1, limit: 10, totalPages: 1 },
      }),
    })));
    renderWithQueryClient(<RolesCRUD />);
    expect(await screen.findAllByText("Mostrador")).not.toHaveLength(0);
    // La copia para imprimir repite cada fila: se mira la tabla
    expect(within(screen.getByRole("grid")).getAllByText("Predefinido")).toHaveLength(1);
  });

  it("renderiza sin crash y muestra botón de crear rol", () => {
    renderWithQueryClient(<RolesCRUD />);
    // GenericCrud muestra el botón genérico "Nuevo"; navega a /empleados/roles/nuevo
    expect(screen.getByLabelText("Nuevo")).toBeInTheDocument();
  });
});
