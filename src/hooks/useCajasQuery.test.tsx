/**
 * Tests para el hook useCajasQuery.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCajasQuery } from "./useCajasQuery";

vi.mock("@/store/useUserStore", () => ({
  useUserStore: vi.fn(),
}));

async function importUserStore() {
  return (await import("@/store/useUserStore")).useUserStore;
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("useCajasQuery", () => {
  beforeEach(() => vi.clearAllMocks());

  it("no ejecuta query cuando no hay sucursal seleccionada", async () => {
    const useUserStore = await importUserStore();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: null } as any);

    const { result } = renderHook(
      () => useCajasQuery({}),
      { wrapper: createWrapper() }
    );

    expect(result.current.isFetching).toBe(false);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data).toBeUndefined();
  });

  it("devuelve cajas cuando fetch resuelve y hay sucursal", async () => {
    const useUserStore = await importUserStore();
    vi.mocked(useUserStore).mockReturnValue({
      currentBranch: { Id: 1 },
    } as any);

    const mockCajas = {
      data: [{ Id: 1, FechaApertura: "2025-01-01", MontoInicial: 1000 }],
      pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockCajas),
      })
    );

    const { result } = renderHook(
      () => useCajasQuery({ page: 1, limit: 10 }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.data).toBeDefined();
    expect(result.current.data?.data).toBeDefined();
    expect(Array.isArray(result.current.data?.data)).toBe(true);
    expect(result.current.data?.pagination).toBeDefined();
  });
  it("expone la paginación estándar de la API (`pagination`) sin perder el total", async () => {
    const useUserStore = await importUserStore();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 } } as any);
    const pagination = { total: 42, page: 2, limit: 10, totalPages: 5, hasNextPage: true, hasPreviousPage: true };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: [], pagination }),
      }),
    );

    const { result } = renderHook(() => useCajasQuery({ page: 2, limit: 10 }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.data?.pagination).toEqual(pagination);
    // El alias `meta` ya no existe: la paginación es sólo `pagination`.
    expect(result.current.data).not.toHaveProperty("meta");
  });

  it("envía los filtros nuevos en la querystring y omite los vacíos", async () => {
    const useUserStore = await importUserStore();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 } } as any);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(
      () =>
        useCajasQuery({
          estado: "cerrada",
          responsableId: 7,
          modalidad: "POR_USUARIO",
          tipoCierre: "EXCEPCIONAL",
          usuarioCierreId: "9",
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const url = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost");
    expect(url.pathname).toBe("/api/cajas");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      sucursalId: "1",
      estado: "cerrada",
      responsableId: "7",
      modalidad: "POR_USUARIO",
      tipoCierre: "EXCEPCIONAL",
      usuarioCierreId: "9",
      page: "1",
      limit: "10",
    });
  });

  it("sin filtros nuevos no manda parámetros de más", async () => {
    const useUserStore = await importUserStore();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 } } as any);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useCajasQuery({ estado: "todas" }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const url = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toEqual({ sucursalId: "1", page: "1", limit: "10" });
  });
});
