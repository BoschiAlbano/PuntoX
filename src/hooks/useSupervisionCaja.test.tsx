/**
 * Tests de useSupervisionCaja (SPEC-CAJA-002 T13): monitor, consolidado y cierre excepcional.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  useCajasAbiertas,
  useCierreExcepcionalCaja,
  useConsolidadoCajas,
  useDetalleCajaParaCierre,
} from "./useSupervisionCaja";

function crear() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, wrapper };
}

const respuesta = (status: number, cuerpo: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(cuerpo),
});

describe("useSupervisionCaja", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  describe("useCajasAbiertas", () => {
    it("pide /api/cajas/abiertas sin filtros y expone el permiso de cierre excepcional", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        respuesta(200, {
          data: [{ id: 1 }],
          total: 1,
          permisos: { cierreExcepcional: true },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useCajasAbiertas(), { wrapper: crear().wrapper });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(fetchMock).toHaveBeenCalledWith("/api/cajas/abiertas");
      expect(result.current.data?.total).toBe(1);
      expect(result.current.data?.permisos.cierreExcepcional).toBe(true);
    });

    it("manda la sucursal elegida y sin permiso informado asume que no puede cerrar", async () => {
      const fetchMock = vi.fn().mockResolvedValue(respuesta(200, { data: [], total: 0 }));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useCajasAbiertas({ sucursalId: "7" }), {
        wrapper: crear().wrapper,
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(fetchMock).toHaveBeenCalledWith("/api/cajas/abiertas?sucursalId=7");
      expect(result.current.data?.permisos.cierreExcepcional).toBe(false);
    });

    it("un 403 llega como error con el mensaje del servidor", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            respuesta(403, { error: { message: "No tenés permiso para supervisar las cajas" } }),
          ),
      );

      const { result } = renderHook(() => useCajasAbiertas(), { wrapper: crear().wrapper });
      await waitFor(() => expect(result.current.isError).toBe(true));

      expect((result.current.error as Error).message).toBe(
        "No tenés permiso para supervisar las cajas",
      );
    });
  });

  describe("useConsolidadoCajas", () => {
    it("manda sucursal y período y devuelve el consolidado", async () => {
      const consolidado = { periodo: { desde: "a", hasta: "b" } };
      const fetchMock = vi.fn().mockResolvedValue(respuesta(200, { data: consolidado }));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(
        () => useConsolidadoCajas({ sucursalId: "3", desde: "2026-12-01", hasta: "2026-12-10" }),
        { wrapper: crear().wrapper },
      );
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      const url = String(fetchMock.mock.calls[0][0]);
      expect(url).toContain("/api/cajas/consolidado?");
      expect(url).toContain("sucursalId=3");
      expect(url).toContain("desde=2026-12-01");
      expect(url).toContain("hasta=2026-12-10");
      expect(result.current.data).toEqual(consolidado);
    });

    it("sin filtros no manda querystring (el servidor toma hoy y todas las sucursales)", async () => {
      const fetchMock = vi.fn().mockResolvedValue(respuesta(200, { data: {} }));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useConsolidadoCajas({ desde: "", hasta: "" }), {
        wrapper: crear().wrapper,
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(fetchMock).toHaveBeenCalledWith("/api/cajas/consolidado");
    });

    it("deshabilitado no consulta", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useConsolidadoCajas({}, { enabled: false }), {
        wrapper: crear().wrapper,
      });

      expect(result.current.fetchStatus).toBe("idle");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("un 400 (período inválido) llega como error con su mensaje", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            respuesta(400, { error: { message: "El período no puede superar los 366 días" } }),
          ),
      );

      const { result } = renderHook(() => useConsolidadoCajas({ desde: "2020-01-01" }), {
        wrapper: crear().wrapper,
      });
      await waitFor(() => expect(result.current.isError).toBe(true));

      expect((result.current.error as Error).message).toBe(
        "El período no puede superar los 366 días",
      );
    });
  });

  describe("useDetalleCajaParaCierre", () => {
    it("lee la caja por id (la sucursal sale de la caja, no del selector)", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(respuesta(200, { caja: { Id: 9 }, resumenFinanciero: null }));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useDetalleCajaParaCierre(9, 4), {
        wrapper: crear().wrapper,
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(String(fetchMock.mock.calls[0][0])).toContain("/api/caja?id=9");
      expect(result.current.data?.caja).toEqual({ Id: 9 });
    });
  });

  describe("useCierreExcepcionalCaja", () => {
    it("cierra con cajaId, motivo recortado y la sucursal de ESA caja", async () => {
      const fetchMock = vi.fn().mockResolvedValue(respuesta(200, { caja: { Id: 9 } }));
      vi.stubGlobal("fetch", fetchMock);
      const { queryClient, wrapper } = crear();
      const invalidar = vi.spyOn(queryClient, "invalidateQueries");

      const { result } = renderHook(() => useCierreExcepcionalCaja(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({
          cajaId: 9,
          sucursalId: 4,
          montoCierre: 1500,
          motivoDiferencia: "  faltó un vuelto  ",
          motivoCierreExcepcional: "  el cajero se fue  ",
        });
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/caja?accion=cerrar&sucursalId=4");
      expect(init.method).toBe("PATCH");
      expect(JSON.parse(init.body)).toEqual({
        montoCierre: 1500,
        cajaId: 9,
        motivoCierreExcepcional: "el cajero se fue",
        motivoDiferencia: "faltó un vuelto",
      });
      expect(invalidar).toHaveBeenCalledWith({ queryKey: ["caja"] });
      expect(invalidar).toHaveBeenCalledWith({ queryKey: ["cajas"] });
    });

    it("sin diferencia no manda motivoDiferencia", async () => {
      const fetchMock = vi.fn().mockResolvedValue(respuesta(200, {}));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = renderHook(() => useCierreExcepcionalCaja(), {
        wrapper: crear().wrapper,
      });
      await act(async () => {
        await result.current.mutateAsync({
          cajaId: 1,
          sucursalId: 2,
          montoCierre: 0,
          motivoCierreExcepcional: "cierre de turno",
        });
      });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty("motivoDiferencia");
    });

    it("un 409 de cobros pendientes conserva los detalles del error", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          respuesta(409, {
            error: {
              message: "Hay cobros pendientes",
              details: { codigo: "COBROS_PENDIENTES", pendientesCount: 2 },
            },
          }),
        ),
      );

      const { result } = renderHook(() => useCierreExcepcionalCaja(), {
        wrapper: crear().wrapper,
      });
      let error: unknown;
      await act(async () => {
        try {
          await result.current.mutateAsync({
            cajaId: 1,
            sucursalId: 2,
            montoCierre: 0,
            motivoCierreExcepcional: "x",
          });
        } catch (e) {
          error = e;
        }
      });

      expect((error as Error).message).toBe("Hay cobros pendientes");
      expect((error as { details?: Record<string, unknown> }).details?.pendientesCount).toBe(2);
    });
  });
});
