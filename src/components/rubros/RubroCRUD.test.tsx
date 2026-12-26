/**
 * Baja de rubros: individual (abre el diálogo ante el 409) y masiva (consulta previa del impacto).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import RubroCRUD from "./RubroCRUD";

const { addToast, props } = vi.hoisted(() => ({
  addToast: vi.fn(),
  props: { current: null as any },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

// La tabla se prueba aparte: acá solo se exponen la acción de fila y la masiva
vi.mock("@/components/shared/GenericCrud", () => ({
  default: (p: any) => {
    props.current = p;
    return (
      <div>
        {p.renderCell(RUBROS[0], "acciones", { onEdit: () => {} })}
        {p.renderCell(RUBRO_BAJA, "acciones", { onEdit: () => {} })}
        <button
          onClick={() =>
            p.bulkActionsDropdown[0].onAction({ items: RUBROS, ids: RUBROS.map((r) => r.Id), clearSelection: () => {} })
          }
        >
          masiva
        </button>
      </div>
    );
  },
}));

const RUBROS = [
  { Id: 5, Descripcion: "Bebidas", EstaEliminado: false },
  { Id: 6, Descripcion: "Almacén", EstaEliminado: false },
];

/** Rubro ya dado de baja con productos (heredados). */
const RUBRO_BAJA = { Id: 9, Descripcion: "Viejo", EstaEliminado: true, CantidadProductos: 3 };

const fetchMock = vi.fn();
const ok = (cuerpo: unknown = {}) => ({ ok: true, status: 200, json: async () => cuerpo }) as Response;
const conflicto = () =>
  ({
    ok: false,
    status: 409,
    json: async () => ({ error: { message: "Tiene productos", details: { codigo: "RUBRO_CON_PRODUCTOS", cantidad: 2 } } }),
  }) as Response;

const escrituras = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH" || init?.method === "POST");

function renderizar() {
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <RubroCRUD />
    </QueryClientProvider>,
  );
}

describe("RubroCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("ante el 409 RUBRO_CON_PRODUCTOS abre el diálogo de baja", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return conflicto();
      if (String(url).startsWith("/api/portal-proveedor/categorias")) return ok({ rubros: [] });
      return ok({ rubro: { id: 5 }, articulos: [{ id: 1, descripcion: "Gaseosa", visibilidad: "PUBLICA", reservado: 0 }], huella: "1:1" });
    });
    renderizar();
    await userEvent.setup().click(screen.getByRole("button", { name: /desactivar bebidas/i }));
    expect(await screen.findByText("Gaseosa")).toBeTruthy();
    expect(addToast).not.toHaveBeenCalled();
  });

  it("sin productos (o tienda) la baja individual sigue como siempre", async () => {
    fetchMock.mockResolvedValue(ok({}));
    renderizar();
    await userEvent.setup().click(screen.getByRole("button", { name: /desactivar bebidas/i }));
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Estado actualizado" })));
    expect(screen.queryByTestId("modal")).toBeNull();
  });

  it("rubro ya dado de baja con activos: 'Resolver productos' abre el diálogo en modo heredados", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith("/api/portal-proveedor/categorias")) return ok({ rubros: [] });
      return ok({
        rubro: { id: 9, descripcion: "Viejo", estaEliminado: true },
        articulos: [{ id: 1, descripcion: "Gaseosa", visibilidad: "PUBLICA", reservado: 0 }],
        huella: "1:1",
      });
    });
    renderizar();
    await userEvent.setup().click(screen.getByRole("button", { name: /resolver productos de viejo/i }));
    expect(await screen.findByText("Gaseosa")).toBeTruthy();
    expect(screen.getByText(/Resolver productos del rubro/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeTruthy();
  });

  it("rubro ya dado de baja sin activos: avisa y no abre el diálogo", async () => {
    fetchMock.mockResolvedValue(ok({ rubro: { id: 9, estaEliminado: true }, articulos: [], huella: "0:" }));
    renderizar();
    await userEvent.setup().click(screen.getByRole("button", { name: /resolver productos de viejo/i }));
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Sin productos activos" })));
    expect(screen.queryByTestId("modal")).toBeNull();
  });

  it("la baja masiva no arranca si algún rubro tiene activos y lista cuáles resolver", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("rubroId=5")) return ok({ articulos: [{ id: 1 }, { id: 2 }] });
      return ok({ articulos: [] });
    });
    renderizar();
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole("button", { name: "masiva" }));
    await usuario.click(screen.getByRole("button", { name: /aplicar/i }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ color: "danger", description: expect.stringContaining("Bebidas (2)") }),
      ),
    );
    expect(escrituras()).toHaveLength(0);
  });

  it("la baja masiva sin activos (o en una tienda: la ruta responde 403) procede con los PATCH", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "PATCH" ? ok({}) : ({ ok: false, status: 403, json: async () => ({}) }) as Response,
    );
    renderizar();
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole("button", { name: "masiva" }));
    await usuario.click(screen.getByRole("button", { name: /aplicar/i }));
    await waitFor(() => expect(escrituras()).toHaveLength(2));
  });
});
