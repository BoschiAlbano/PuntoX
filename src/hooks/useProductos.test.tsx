/**
 * Tests para el hook useProductos.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useProductos } from "./useProductos";

vi.mock("@/lib/adapters/producto.adapter", () => ({
  productoListAdapter: (data: unknown[]) => data,
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("useProductos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("devuelve productos cuando fetch resuelve", async () => {
    const mockData = {
      data: [{ Id: 1, Descripcion: "Producto 1", CodigoBarra: "123" }],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockData),
      }),
    );

    const { result } = renderHook(() => useProductos(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoadingProductos).toBe(false));

    expect(result.current.isErrorProductos).toBe(false);
    expect(result.current.productos).toBeDefined();
    expect(result.current.paginationMeta).toBeDefined();
    expect(Array.isArray(result.current.productos)).toBe(true);
  });

  it("expone saveMutation y deleteMutation", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } }),
      }),
    );

    const { result } = renderHook(() => useProductos(), {
      wrapper: createWrapper(),
    });

    expect(result.current.saveMutation).toBeDefined();
    expect(result.current.deleteMutation).toBeDefined();
  });
  describe("addStockMutation (A22: manda StockAnterior)", () => {
    function stubFetch(ok = true, body: unknown = { producto: { Id: 5 } }) {
      const fetchMock = vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: url === "/api/productos" ? ok : true,
          json: () =>
            Promise.resolve(
              url === "/api/productos"
                ? body
                : { data: [], pagination: { total: 0, page: 1, limit: 10, totalPages: 0 } },
            ),
        }),
      );
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    function patchCall(fetchMock: ReturnType<typeof vi.fn>) {
      return fetchMock.mock.calls.find(
        ([url, init]) => url === "/api/productos" && init?.method === "PATCH",
      );
    }

    it("hace PATCH con { Id, Stock, StockAnterior }", async () => {
      const fetchMock = stubFetch();
      const { result } = renderHook(() => useProductos(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.isLoadingProductos).toBe(false));

      await act(async () => {
        await result.current.addStockMutation.mutateAsync({
          productoId: 5,
          cantidad: 15,
          stockAnterior: 10,
        });
      });

      const call = patchCall(fetchMock);
      expect(call).toBeDefined();
      expect(JSON.parse(call![1].body)).toEqual({ Id: 5, Stock: 15, StockAnterior: 10 });
    });

    it("con stock decimal manda el valor tal cual (el redondeo lo hace el servidor)", async () => {
      const fetchMock = stubFetch();
      const { result } = renderHook(() => useProductos(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.isLoadingProductos).toBe(false));

      await act(async () => {
        await result.current.addStockMutation.mutateAsync({
          productoId: 8,
          cantidad: 2.75,
          stockAnterior: 1.5,
        });
      });

      expect(JSON.parse(patchCall(fetchMock)![1].body)).toEqual({
        Id: 8,
        Stock: 2.75,
        StockAnterior: 1.5,
      });
    });

    it("con stock anterior 0 igual manda StockAnterior: 0 (no lo omite)", async () => {
      const fetchMock = stubFetch();
      const { result } = renderHook(() => useProductos(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.isLoadingProductos).toBe(false));

      await act(async () => {
        await result.current.addStockMutation.mutateAsync({
          productoId: 5,
          cantidad: 4,
          stockAnterior: 0,
        });
      });

      const body = JSON.parse(patchCall(fetchMock)![1].body);
      expect(body).toHaveProperty("StockAnterior", 0);
      expect(body.Stock).toBe(4);
    });

    it("si el servidor responde error, la mutación rechaza con el cuerpo del error", async () => {
      stubFetch(false, { error: "Datos inválidos" });
      const { result } = renderHook(() => useProductos(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.isLoadingProductos).toBe(false));

      await expect(
        result.current.addStockMutation.mutateAsync({
          productoId: 5,
          cantidad: 15,
          stockAnterior: 10,
        }),
      ).rejects.toEqual({ error: "Datos inválidos" });
    });
  });
});
