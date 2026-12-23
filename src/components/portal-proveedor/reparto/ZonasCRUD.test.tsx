/**
 * Tabla de zonas de reparto: columnas, chips de días, alta y baja (SPEC-PROV-007, D1, D9, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZonasCRUD } from "./ZonasCRUD";

const { addToast, useGenericApi, datos, usuario } = vi.hoisted(() => ({
  addToast: vi.fn(),
  useGenericApi: vi.fn(),
  datos: { zonas: [] as unknown[] },
  usuario: { puedeEscribir: true },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/reparto",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));

const zona = (id: number, extra = {}) => ({
  id,
  nombre: `Zona ${id}`,
  diasReparto: [2, 5],
  localidades: [
    { id: 1, nombre: "Quilmes", departamento: "Quilmes", provincia: "Buenos Aires" },
    { id: 2, nombre: "Bernal", departamento: "Quilmes", provincia: "Buenos Aires" },
  ],
  cantidadLocalidades: 2,
  estaEliminado: false,
  ...extra,
});

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderPantalla() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ZonasCRUD />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

describe("ZonasCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    datos.zonas = [
      zona(1, { nombre: "Centro" }),
      zona(2, { nombre: "Sur", diasReparto: [1, 3, 5], cantidadLocalidades: 0, localidades: [] }),
      zona(3, { nombre: "Norte", estaEliminado: true, cantidadLocalidades: 0, localidades: [] }),
    ];
    useGenericApi.mockImplementation((opts: { transformer?: (d: unknown) => unknown }) => ({
      data: opts.transformer ? opts.transformer(datos.zonas) : datos.zonas,
      paginationMeta: { page: 1, limit: 10, total: datos.zonas.length, totalPages: 1 },
      isLoading: false,
      isFetching: false,
      isError: false,
      saveMutation: { mutateAsync: vi.fn(), isPending: false },
      deleteMutation: { mutateAsync: vi.fn(), isPending: false },
      hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
      refetch: vi.fn(),
      prefetchWithParams: vi.fn(),
    }));
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return respuesta({ success: true, id: 1, estaEliminado: true, localidadesLiberadas: 2 });
      }
      return respuesta({ data: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pide las zonas a la API de reparto", () => {
    renderPantalla();
    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "/api/portal-proveedor/reparto/zonas" }),
    );
  });

  it("muestra nombre, días como chips y la cantidad de localidades", () => {
    renderPantalla();
    const t = tabla();
    expect(t.getByText("NOMBRE")).toBeInTheDocument();
    expect(t.getByText("DÍAS")).toBeInTheDocument();
    expect(t.getByText("LOCALIDADES")).toBeInTheDocument();

    const centro = t.getByText("Centro").closest("tr") as HTMLElement;
    expect(within(centro).getByText("Mar")).toBeInTheDocument();
    expect(within(centro).getByText("Vie")).toBeInTheDocument();
    expect(within(centro).queryByText("Lun")).not.toBeInTheDocument();
    expect(within(centro).getByText("2 localidades")).toBeInTheDocument();
    expect(within(centro).getByText("Quilmes, Bernal")).toBeInTheDocument();

    const sur = t.getByText("Sur").closest("tr") as HTMLElement;
    ["Lun", "Mié", "Vie"].forEach((d) => expect(within(sur).getByText(d)).toBeInTheDocument());
    expect(within(sur).getByText("Sin localidades")).toBeInTheDocument();
  });

  it("una zona desactivada se marca inactiva y no ofrece editar", () => {
    renderPantalla();
    const norte = tabla().getByText("Norte").closest("tr") as HTMLElement;
    expect(within(norte).getByText("Inactivo")).toBeInTheDocument();
    expect(within(norte).queryByRole("button", { name: "Editar Norte" })).not.toBeInTheDocument();
    expect(within(norte).getByRole("button", { name: "Reactivar Norte" })).toBeInTheDocument();
  });

  it("desactivar pide confirmación, llama a DELETE y avisa cuántas localidades se liberaron", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getAllByRole("button", { name: "Desactivar Centro" })[0]);
    expect(await screen.findByText(/se liberan sus 2 localidades/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Desactivar" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/portal-proveedor/reparto/zonas?Id=1",
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Zona desactivada", description: "Centro: se liberaron 2 localidades." }),
      ),
    );
  });

  it("reactivar no pide confirmación y avisa 'cargá sus localidades'", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? respuesta({ success: true, id: 3, estaEliminado: false, sinLocalidades: true })
        : respuesta({ data: [] }),
    );
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getAllByRole("button", { name: "Reactivar Norte" })[0]);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Zona reactivada",
          color: "warning",
          description: expect.stringMatching(/cargá sus localidades/i),
        }),
      ),
    );
  });

  it("un error de la API al cambiar el estado se muestra", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? respuesta({ error: { message: "Ya hay una zona con ese nombre" } }, 409)
        : respuesta({ data: [] }),
    );
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getAllByRole("button", { name: "Reactivar Norte" })[0]);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Ya hay una zona con ese nombre", color: "danger" }),
      ),
    );
  });

  it("ofrece 'Nueva zona' a quien puede escribir", () => {
    renderPantalla();
    expect(screen.getAllByRole("button", { name: /nueva zona/i }).length).toBeGreaterThan(0);
  });

  it("sin permiso de escritura no ofrece 'Nueva zona' ni acciones", () => {
    usuario.puedeEscribir = false;
    renderPantalla();
    expect(screen.queryByRole("button", { name: /nueva zona/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desactivar Centro" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar Centro" })).not.toBeInTheDocument();
  });
});
