/**
 * "Mis proveedores": lista de vínculos, estado y motivo, cancelar, cambiar la sucursal
 * y buscar por CUIT (SPEC-PROV-003, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import MisProveedores from "./MisProveedores";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { addToast, permisos } = vi.hoisted(() => ({
  addToast: vi.fn(),
  permisos: { roles: [] as Array<{ Tipo: string }>, permissions: [] as string[] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => permisos }));

// Tabla de prueba: una fila por vínculo y una tarjeta por vínculo
vi.mock("@/components/shared/GenericTable", () => ({
  default: (props: any) => (
    <div data-testid="generic-table">
      <input
        aria-label="buscar"
        value={props.search}
        onChange={(e) => props.onSearchChange(e.target.value)}
      />
      <p>{props.emptyText}</p>
      {props.extraRightContent}
      {props.data.map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
}));

const perfil = (tenantId: number, razonSocial: string, nombreFantasia: string | null) => ({
  tenantId,
  razonSocial,
  nombreFantasia,
  logo: null,
  localidad: "Córdoba",
  descripcion: null,
});

const vinculo = (id: number, estado: string, extra: Record<string, unknown> = {}) => ({
  id,
  estado,
  origen: "SOLICITUD",
  motivoEstado: null,
  mensajeSolicitud: null,
  fechaSolicitud: "2026-12-16T01:30:00.000Z",
  fechaEstado: "2026-12-16T01:30:00.000Z",
  proveedor: perfil(100 + id, `Razón ${id} S.R.L.`, `Proveedor ${id}`),
  sucursalEntrega: { id: 1, nombre: "Casa Central" },
  proveedorLocal: { id: 50 + id, razonSocial: `Local ${id}` },
  ...extra,
});

const LISTA = [
  vinculo(1, "APROBADO"),
  vinculo(2, "SUSPENDIDO", { motivoEstado: "Deuda vencida" }),
  vinculo(3, "PENDIENTE", { proveedorLocal: null }),
  vinculo(4, "BLOQUEADO", { motivoEstado: "Cuenta en revisión" }),
  vinculo(5, "RECHAZADO"),
];

const listar = (data = LISTA) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/vinculos") && !init?.method
    ? respuestaJson({ data, pagination: { total: data.length, page: 1, limit: 100, totalPages: 1 } })
    : undefined;

describe("MisProveedores", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permisos.roles = [{ Tipo: "ADMINISTRADOR" }];
    permisos.permissions = [];
  });

  it("lista los vínculos con proveedor, estado, sucursal, proveedor local y fecha en hora argentina", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);

    expect(await screen.findByText("Proveedor 1")).toBeInTheDocument();
    expect(screen.getByTestId("celda-1-estado")).toHaveTextContent("Vinculado");
    expect(screen.getByTestId("celda-1-sucursal")).toHaveTextContent("Casa Central");
    expect(screen.getByTestId("celda-1-proveedorLocal")).toHaveTextContent("Local 1");
    // 01:30 UTC del 16/12 es 22:30 del 15/12 en Argentina
    expect(screen.getByTestId("celda-1-desde")).toHaveTextContent("15/12/2026");
    expect(screen.getByTestId("celda-1-desde")).toHaveTextContent("22:30");
    // Sin proveedor local asociado, un guion
    expect(screen.getByTestId("celda-3-proveedorLocal")).toHaveTextContent("—");
  });

  it("insignia de verificado solo en los proveedores verificados (PROV-011 1.4.0)", async () => {
    simularApi(listar([vinculo(1, "APROBADO", { verificado: true }), vinculo(2, "APROBADO", { verificado: false })]));
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    expect(within(screen.getByTestId("celda-1-proveedor")).getByText("Proveedor verificado")).toBeInTheDocument();
    expect(within(screen.getByTestId("celda-2-proveedor")).queryByText("Proveedor verificado")).toBeNull();
  });

  it("muestra el motivo junto al estado: 'Suspendido: Deuda vencida'", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    expect(await screen.findByText("Suspendido: Deuda vencida")).toBeInTheDocument();
    expect(screen.getByText("Bloqueado: Cuenta en revisión")).toBeInTheDocument();
    expect(screen.getByTestId("celda-3-estado")).toHaveTextContent("Pendiente");
  });

  it("ofrece cancelar y cambiar sucursal solo donde corresponde (D2)", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");

    const acciones = (id: number) => within(screen.getByTestId(`celda-${id}-acciones`));
    // Aprobado, suspendido y pendiente: las dos
    for (const id of [1, 2, 3]) {
      expect(acciones(id).getByRole("button", { name: /cambiar la sucursal/i })).toBeInTheDocument();
      expect(acciones(id).getByRole("button", { name: /cancelar/i })).toBeInTheDocument();
    }
    // Bloqueado (solo lo levanta el proveedor) y rechazado: ninguna
    for (const id of [4, 5]) {
      expect(acciones(id).queryByRole("button")).toBeNull();
    }
    // La solicitud pendiente se cancela como solicitud
    expect(
      acciones(3).getByRole("button", { name: /cancelar la solicitud a proveedor 3/i }),
    ).toBeInTheDocument();
  });

  it("'Ver catálogo' solo para vínculos aprobados y suspendidos, hacia la página del proveedor", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");

    const acciones = (id: number) => within(screen.getByTestId(`celda-${id}-acciones`));
    // El id de la página es el del comercio proveedor (perfil.tenantId), no el del vínculo
    expect(acciones(1).getByRole("button", { name: /ver el catálogo de proveedor 1/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/101",
    );
    expect(acciones(2).getByRole("button", { name: /ver el catálogo de proveedor 2/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/102",
    );
    // Pendiente, bloqueado y rechazado: nada
    for (const id of [3, 4, 5]) {
      expect(acciones(id).queryByRole("button", { name: /ver el catálogo/i })).toBeNull();
    }
  });

  it("sin permiso de escritura igual puede ver el catálogo", async () => {
    permisos.roles = [{ Tipo: "EMPLEADO" }];
    permisos.permissions = ["marketplace:get", "marketplace:page"];
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    expect(screen.getByRole("button", { name: /ver el catálogo de proveedor 1/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar/i })).toBeNull();
  });

  it("sin permiso de escritura no hay acciones ni búsqueda", async () => {
    permisos.roles = [{ Tipo: "EMPLEADO" }];
    permisos.permissions = ["marketplace:get", "marketplace:page"];
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    expect(screen.queryByRole("button", { name: /cancelar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /buscar proveedor por cuit/i })).toBeNull();
  });

  it("filtra por nombre del proveedor", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    fireEvent.change(screen.getByLabelText("buscar"), { target: { value: "proveedor 2" } });
    expect(screen.getByText("Proveedor 2")).toBeInTheDocument();
    expect(screen.queryByText("Proveedor 1")).toBeNull();
  });

  it("sin vínculos explica cómo empezar", async () => {
    simularApi(listar([]));
    renderConQuery(<MisProveedores />);
    expect(await screen.findByText(/todavía no tenés proveedores vinculados/i)).toBeInTheDocument();
  });

  it("si la lista falla muestra el mensaje de la API", async () => {
    simularApi((url) =>
      url.startsWith("/api/marketplace/vinculos") ? respuestaError(403, "Esta función es solo para tiendas") : undefined,
    );
    renderConQuery(<MisProveedores />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta función es solo para tiendas");
  });

  it("cancela un vínculo con motivo, tras confirmar", async () => {
    const fetchMock = simularApi(
      listar(),
      (url, init) =>
        url === "/api/marketplace/vinculos" && init?.method === "PATCH"
          ? respuestaJson({ vinculo: { id: 1, estado: "CANCELADO", motivoEstado: "Ya no compro" } })
          : undefined,
    );
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");

    fireEvent.click(
      within(screen.getByTestId("celda-1-acciones")).getByRole("button", { name: /cancelar el vínculo con proveedor 1/i }),
    );
    expect(await screen.findByText(/querés dejar de ser cliente de proveedor 1/i)).toBeInTheDocument();
    // Todavía no se mandó nada: hay que confirmar
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: "Ya no compro" } });
    fireEvent.click(screen.getByRole("button", { name: /^cancelar vínculo$/i }));

    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "PATCH")[0][1].body)).toEqual({
      id: 1,
      accion: "CANCELAR",
      motivo: "Ya no compro",
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "success" })),
    );
  });

  it("cancelar sin motivo no manda el campo", async () => {
    const fetchMock = simularApi(
      listar(),
      (url, init) =>
        url === "/api/marketplace/vinculos" && init?.method === "PATCH"
          ? respuestaJson({ vinculo: { id: 3, estado: "CANCELADO", motivoEstado: null } })
          : undefined,
    );
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 3");
    fireEvent.click(
      within(screen.getByTestId("celda-3-acciones")).getByRole("button", { name: /cancelar la solicitud/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar solicitud$/i }));
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "PATCH")[0][1].body)).toEqual({ id: 3, accion: "CANCELAR" });
  });

  it("muestra el error de la API si no se pudo cancelar", async () => {
    simularApi(
      listar(),
      (url, init) =>
        url === "/api/marketplace/vinculos" && init?.method === "PATCH"
          ? respuestaError(409, "El vínculo cambió mientras lo modificabas: recargá y probá de nuevo", undefined, "CONFLICT")
          : undefined,
    );
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    fireEvent.click(
      within(screen.getByTestId("celda-1-acciones")).getByRole("button", { name: /cancelar el vínculo/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar vínculo$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/el vínculo cambió/i);
    expect(addToast).not.toHaveBeenCalled();
  });

  it("cambia la sucursal de entrega entre las activas", async () => {
    const fetchMock = simularApi(
      listar(),
      (url, init) =>
        url === "/api/marketplace/vinculos" && init?.method === "PATCH"
          ? respuestaJson({ vinculo: { id: 1, estado: "APROBADO", sucursalEntregaId: 2 } })
          : undefined,
    );
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    fireEvent.click(
      within(screen.getByTestId("celda-1-acciones")).getByRole("button", { name: /cambiar la sucursal de entrega de proveedor 1/i }),
    );

    const guardar = await screen.findByRole("button", { name: /^guardar$/i });
    // Arranca en la sucursal actual: no hay nada que guardar
    expect(guardar).toBeDisabled();
    const selector = await screen.findByRole("button", { name: /sucursal de entrega/i });
    await waitFor(() => expect(selector).toHaveTextContent("Casa Central"));
    fireEvent.click(selector);
    const lista = await screen.findByRole("listbox");
    expect(within(lista).queryByText("Sucursal Cerrada")).toBeNull();
    fireEvent.click(await within(lista).findByText("Sucursal Norte"));
    await waitFor(() => expect(guardar).toBeEnabled());
    fireEvent.click(guardar);

    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(llamadas(fetchMock, "PATCH")[0][1].body)).toEqual({
      id: 1,
      accion: "CAMBIAR_SUCURSAL",
      sucursalEntregaId: 2,
    });
  });

  it("'Buscar proveedor por CUIT' abre el buscador", async () => {
    simularApi(listar());
    renderConQuery(<MisProveedores />);
    await screen.findByText("Proveedor 1");
    fireEvent.click(screen.getByRole("button", { name: /buscar proveedor por cuit/i }));
    expect(await screen.findByRole("textbox", { name: /cuit del proveedor/i })).toBeInTheDocument();
  });
});
