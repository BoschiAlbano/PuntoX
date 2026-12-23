/**
 * Modal de zona: nombre, días, localidades con las ocupadas marcadas y errores 409 dentro
 * del modal (SPEC-PROV-007, D1, D9, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ZonaForm from "./ZonaForm";
import type { ZonaRow } from "./tipos";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop }: any) =>
      isOpen ? (
        <div data-testid="modal" data-placement={placement} data-backdrop={backdrop}>
          {children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const LOCALIDADES = [
  { Id: 10, Descripcion: "Quilmes", Departamento: { Descripcion: "Quilmes", Provincia: { Descripcion: "Buenos Aires" } } },
  { Id: 11, Descripcion: "Quilmes Oeste", Departamento: { Descripcion: "Quilmes", Provincia: { Descripcion: "Buenos Aires" } } },
];

const fetchMock = vi.fn();
let ocupadas: { localidadId: number; zonaId: number; zonaNombre: string }[] = [];
let respuestaGuardar: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const onClose = vi.fn();

function renderForm(initialData: ZonaRow | null = null) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ZonaForm isOpen onClose={onClose} initialData={initialData} onSubmit={vi.fn()} isSaving={false} />
    </QueryClientProvider>,
  );
}

const guardados = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "POST" || init?.method === "PATCH");

const zonaCentro: ZonaRow = {
  Id: 5,
  EstaEliminado: false,
  id: 5,
  nombre: "Centro",
  diasReparto: [2, 5],
  cantidadLocalidades: 1,
  estaEliminado: false,
  localidades: [{ id: 20, nombre: "Berazategui", departamento: "Berazategui", provincia: "Buenos Aires" }],
};

describe("ZonaForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ocupadas = [];
    respuestaGuardar = () => respuesta({ id: 9 }, 201);
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "POST" || init?.method === "PATCH") return respuestaGuardar();
      if (url.startsWith("/api/portal-proveedor/reparto/zonas?localidades=ocupadas")) {
        return respuesta({ data: ocupadas });
      }
      if (url.startsWith("/api/localidades")) return respuesta(LOCALIDADES);
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("el modal va centrado y con fondo opaco", () => {
    renderForm();
    expect(screen.getByTestId("modal")).toHaveAttribute("data-placement", "center");
    expect(screen.getByTestId("modal")).toHaveAttribute("data-backdrop", "opaque");
    expect(screen.getByText("Nueva zona")).toBeInTheDocument();
  });

  it("crea una zona con nombre, días y localidades y cierra el modal", { timeout: 20_000 }, async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByRole("textbox", { name: /nombre de la zona/i }), "  Centro ");
    await user.click(screen.getByRole("checkbox", { name: "Viernes" }));
    await user.click(screen.getByRole("checkbox", { name: "Martes" }));
    await user.type(screen.getByRole("textbox", { name: /buscar localidad/i }), "Quil");
    await user.click(await screen.findByRole("button", { name: /Quilmes Oeste/ }, { timeout: 8000 }));
    // La elegida queda como chip
    expect(screen.getByText("Localidades de la zona (1)")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Crear zona" }));

    await waitFor(() => expect(guardados()).toHaveLength(1));
    const [url, init] = guardados()[0];
    expect(url).toBe("/api/portal-proveedor/reparto/zonas");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ nombre: "Centro", diasReparto: [2, 5], localidadIds: [11] });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Zona creada", color: "success" }));
  });

  it("no envía sin nombre ni días y lo avisa", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Crear zona" }));

    expect(await screen.findByText("El nombre de la zona es obligatorio")).toBeInTheDocument();
    expect(screen.getByText("Elegí al menos un día de reparto")).toBeInTheDocument();
    expect(guardados()).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("muestra dentro del modal el 409 de la API y no cierra", async () => {
    respuestaGuardar = () => respuesta({ error: { message: "Quilmes ya está en la zona Centro" } }, 409);
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByRole("textbox", { name: /nombre de la zona/i }), "Sur");
    await user.click(screen.getByRole("checkbox", { name: "Lunes" }));
    await user.click(screen.getByRole("button", { name: "Crear zona" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Quilmes ya está en la zona Centro");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("las localidades que ya están en otra zona salen marcadas y no se pueden elegir", { timeout: 20_000 }, async () => {
    ocupadas = [{ localidadId: 10, zonaId: 3, zonaNombre: "Centro" }];
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByRole("textbox", { name: /buscar localidad/i }), "Quil");
    const ocupada = await screen.findByRole("button", { name: /En la zona Centro/ }, { timeout: 8000 });
    expect(ocupada).toBeDisabled();
    expect(within(ocupada).getByText("Quilmes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Quilmes Oeste/ })).toBeEnabled();
    expect(screen.getByText("Localidades de la zona (0)")).toBeInTheDocument();
  });

  it("al editar arranca con la zona y manda PATCH con el id; pide las ocupadas sin contar la propia", async () => {
    const user = userEvent.setup();
    renderForm(zonaCentro);

    expect(screen.getByText("Editar zona")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /nombre de la zona/i })).toHaveValue("Centro");
    expect(screen.getByRole("checkbox", { name: "Martes" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Viernes" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Lunes" })).not.toBeChecked();
    expect(screen.getByText("Berazategui")).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/portal-proveedor/reparto/zonas?localidades=ocupadas&excluirZonaId=5",
        expect.anything(),
      ),
    );

    await user.click(screen.getByRole("checkbox", { name: "Sábado" }));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(guardados()).toHaveLength(1));
    const [, init] = guardados()[0];
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ id: 5, nombre: "Centro", diasReparto: [2, 5, 6], localidadIds: [20] });
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Zona actualizada" }));
  });
});
