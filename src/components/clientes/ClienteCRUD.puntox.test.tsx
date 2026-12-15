/**
 * Indicador "En PuntoX" del listado de clientes: solo proveedores (SPEC-PROV-003, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ClienteCRUD from "./ClienteCRUD";
import { useUserStore } from "@/store/useUserStore";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

const filas = vi.hoisted(() => ({ clientes: [] as unknown[] }));

vi.mock("@/hooks/useGenericApi", () => ({
  useGenericApi: vi.fn((opts: { transformer?: (d: unknown) => unknown }) => ({
    // Como la real: lo que devuelve la API pasa por el transformer del CRUD
    data: opts.transformer ? opts.transformer(filas.clientes) : filas.clientes,
    paginationMeta: { page: 1, limit: 10, total: 0, totalPages: 0 },
    isLoading: false,
    isFetching: false,
    isError: false,
    saveMutation: { mutateAsync: vi.fn(), isPending: false },
    deleteMutation: { mutateAsync: vi.fn(), isPending: false },
    hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
    refetch: vi.fn(),
    prefetchWithParams: vi.fn(),
  })),
}));

const base = {
  Id: 1,
  Nombre: "Ana",
  Apellido: "Gómez",
  Dni: "20123456786",
  Direccion: "Calle 1",
  Telefono: null,
  Mail: "ana@ejemplo.com",
  LocalidadId: 1,
  Localidad: { Descripcion: "Centro" },
  Persona_Cliente: { CondicionIva: { Id: 5, Descripcion: "Consumidor Final" } },
  EstaEliminado: false,
};

const tabla = () => within(screen.getAllByRole("grid")[0]);

function renderCrud() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ClienteCRUD />
    </QueryClientProvider>,
  );
}

describe("ClienteCRUD: indicador En PuntoX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    filas.clientes = [];
  });
  afterEach(() => useUserStore.setState({ tenant: null }));

  it("un proveedor ve 'En PuntoX' en el cliente con vínculo aprobado", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    filas.clientes = [{ ...base, VinculoPuntoX: { id: 4, estado: "APROBADO" } }];
    renderCrud();
    expect(tabla().getByText("En PuntoX")).toBeInTheDocument();
  });

  it("muestra el estado si el vínculo está suspendido o bloqueado", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    filas.clientes = [
      { ...base, VinculoPuntoX: { id: 4, estado: "SUSPENDIDO" } },
      { ...base, Id: 2, Nombre: "Beto", VinculoPuntoX: { id: 5, estado: "BLOQUEADO" } },
    ];
    renderCrud();
    expect(tabla().getByText("En PuntoX · Suspendida")).toBeInTheDocument();
    expect(tabla().getByText("En PuntoX · Bloqueada")).toBeInTheDocument();
  });

  it("no marca a los clientes sin vínculo", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" } });
    filas.clientes = [{ ...base, VinculoPuntoX: null }];
    renderCrud();
    expect(tabla().queryByText(/en puntox/i)).not.toBeInTheDocument();
  });

  it("una tienda no ve el indicador", () => {
    useUserStore.setState({ tenant: { Tipo: "TIENDA" } });
    filas.clientes = [{ ...base, VinculoPuntoX: { id: 4, estado: "APROBADO" } }];
    renderCrud();
    expect(tabla().queryByText(/en puntox/i)).not.toBeInTheDocument();
  });
});
