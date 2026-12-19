/**
 * Pantalla "Entregas": las tres pestañas (SPEC-PROV-008, T11, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EntregasTabs } from "./EntregasTabs";

const { useGenericApi } = vi.hoisted(() => ({ useGenericApi: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/entregas",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Tipo: "PROVEEDOR" }, roles: [{ Tipo: "ADMINISTRADOR" }], permissions: [] }),
}));

describe("EntregasTabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGenericApi.mockImplementation(() => ({
      data: [],
      paginationMeta: { page: 1, limit: 10, total: 0, totalPages: 1 },
      isLoading: false,
      isFetching: false,
      isError: false,
      saveMutation: { mutateAsync: vi.fn(), isPending: false },
      deleteMutation: { mutateAsync: vi.fn(), isPending: false },
      hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
      refetch: vi.fn(),
      prefetchWithParams: vi.fn(),
    }));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) })));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  function renderPantalla() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <EntregasTabs />
      </QueryClientProvider>,
    );
  }

  it("abre en 'Para entregar' (reparto) y tiene 'Para retirar' y 'Cargas'", async () => {
    const user = userEvent.setup();
    renderPantalla();

    expect(screen.getByRole("tab", { name: /para entregar/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Pedidos para entregar" })).toBeInTheDocument();
    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ extraParams: expect.objectContaining({ formaEntrega: "REPARTO" }) }),
    );

    await user.click(screen.getByRole("tab", { name: /para retirar/i }));
    expect(await screen.findByRole("heading", { name: "Pedidos para retirar" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /cargas/i }));
    expect(await screen.findByRole("heading", { name: "Cargas" })).toBeInTheDocument();
    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "/api/portal-proveedor/entregas/cargas" }),
    );
  });
});
