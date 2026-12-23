/**
 * Listado de cargas: estados, filtros y navegación al detalle (SPEC-PROV-008, T11, D3, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CargasLista } from "./CargasLista";
import type { FilaCarga } from "./tipos";

const { push, useGenericApi } = vi.hoisted(() => ({ push: vi.fn(), useGenericApi: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/entregas",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => cuerpo });

const carga = (id: number, extra: Partial<FilaCarga> = {}): FilaCarga => ({
  id,
  numero: id,
  fecha: "2026-12-15",
  estado: "ARMADO",
  deposito: { id: 1, nombre: "Casa Central" },
  zona: { id: 5, nombre: "Centro" },
  vehiculo: "Fiorino",
  chofer: "Juan Pérez",
  paradas: 8,
  pendientes: 8,
  fechaSalida: null,
  fechaCierre: null,
  ...extra,
});

const datos = [
  carga(15),
  carga(14, { estado: "EN_CURSO", pendientes: 3, fechaSalida: "2026-12-14T11:00:00.000Z" }),
  carga(13, { estado: "CERRADO", pendientes: 0, zona: null, vehiculo: null, chofer: null }),
];

const tabla = () => within(screen.getAllByRole("grid")[0]);

describe("CargasLista", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGenericApi.mockImplementation((opts: { transformer?: (d: unknown) => unknown }) => ({
      data: opts.transformer ? opts.transformer(datos) : datos,
      paginationMeta: { page: 1, limit: 10, total: datos.length, totalPages: 1 },
      isLoading: false,
      isFetching: false,
      isError: false,
      saveMutation: { mutateAsync: vi.fn(), isPending: false },
      deleteMutation: { mutateAsync: vi.fn(), isPending: false },
      hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
      refetch: vi.fn(),
      prefetchWithParams: vi.fn(),
    }));
    fetchMock.mockImplementation(async () => respuesta({ data: [{ id: 5, nombre: "Centro" }, { id: 6, nombre: "Zona sur" }] }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function renderLista() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <CargasLista />
      </QueryClientProvider>,
    );
  }

  it("por defecto trae las cargas abiertas (armadas y en curso)", () => {
    renderLista();
    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/api/portal-proveedor/entregas/cargas",
        extraParams: { estado: "ARMADO,EN_CURSO" },
      }),
    );
  });

  it("cada carga muestra su número con link, estado, zona, vehículo, chofer y paradas sin resultado", () => {
    renderLista();
    const t = tabla();

    expect(t.getByRole("link", { name: "N.º 15" })).toHaveAttribute("href", "/portal-proveedor/entregas/cargas/15");
    expect(t.getByText("Armada")).toBeInTheDocument();
    expect(t.getByText("En curso")).toBeInTheDocument();
    expect(t.getByText("Cerrada")).toBeInTheDocument();
    expect(t.getAllByText("Fiorino")).toHaveLength(2);
    expect(t.getAllByText("Juan Pérez")).toHaveLength(2);
    expect(t.getByText("(3 sin resultado)")).toBeInTheDocument();
    // Una carga cerrada no muestra pendientes
    expect(t.getAllByText(/sin resultado/)).toHaveLength(2);
  });

  it("los filtros de estado cambian lo que se pide", async () => {
    const user = userEvent.setup();
    renderLista();

    await user.click(screen.getByRole("button", { name: "Cerradas" }));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: { estado: "CERRADO" } }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "Todas" }));
    await waitFor(() => expect(useGenericApi).toHaveBeenLastCalledWith(expect.objectContaining({ extraParams: {} })));
  });

  it("filtra por zona y por fecha", async () => {
    const user = userEvent.setup();
    renderLista();

    await user.click(await screen.findByRole("button", { name: /filtrar por zona/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Zona sur"));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: { estado: "ARMADO,EN_CURSO", zonaId: 6 } }),
      ),
    );

    await user.type(screen.getByLabelText("Filtrar por fecha de la carga"), "2026-12-15");
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: { estado: "ARMADO,EN_CURSO", fecha: "2026-12-15", zonaId: 6 } }),
      ),
    );
  });

  it("'Ver' abre el detalle de la carga", async () => {
    const user = userEvent.setup();
    renderLista();

    await user.click(tabla().getByRole("button", { name: "Ver la carga 14" }));

    expect(push).toHaveBeenCalledWith("/portal-proveedor/entregas/cargas/14");
  });
});
