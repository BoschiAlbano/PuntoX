/**
 * Tests para el hook useCtaCte.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCtaCte } from "./useCtaCte";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe("useCtaCte", () => {
  beforeEach(() => vi.clearAllMocks());

  it("expone useMovimientosCliente, useBuscarClientes, registrarPago", () => {
    const { result } = renderHook(() => useCtaCte(), {
      wrapper: createWrapper(),
    });

    expect(result.current.useMovimientosCliente).toBeDefined();
    expect(result.current.useBuscarClientes).toBeDefined();
    expect(result.current.registrarPago).toBeDefined();
    expect(typeof result.current.registrarPago).toBe("function");
    expect(result.current.isRegistrandoPago).toBe(false);
  });

  it("useMovimientosCliente devuelve movimientos cuando hay clienteId", async () => {
    const mockItems = [
      { id: 1, fecha: "2025-01-01", tipo: "Venta", debe: 100, haber: 0, saldo: 100 },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ items: mockItems, saldoTotal: 100 }),
      })
    );

    const useMovimientosWithCliente = () => {
      const { useMovimientosCliente } = useCtaCte();
      return useMovimientosCliente(1);
    };

    const { result } = renderHook(useMovimientosWithCliente, {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.data).toEqual(mockItems);
  });

  it("useEstadoCliente expone el resumen y las facturas pendientes, y useMovimientosCliente sigue devolviendo solo los movimientos", async () => {
    const respuesta = {
      items: [{ id: 5, fecha: "2026-12-01", tipo: "Factura B", debe: 100, haber: 0, saldo: 100 }],
      saldoTotal: 100,
      resumen: { saldo: 100, vencido: 60, diasAtraso: 4, enEspera: 20 },
      facturasPendientes: [
        { id: 5, tipo: "Factura B", numero: 12, fecha: "2026-12-01", pendiente: 100, vencimiento: "2026-12-10", vencida: true },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(respuesta),
    });
    vi.stubGlobal("fetch", fetchMock);

    const useAmbos = () => {
      const { useMovimientosCliente, useEstadoCliente } = useCtaCte();
      return { movimientos: useMovimientosCliente(1), estado: useEstadoCliente(1) };
    };
    const { result } = renderHook(useAmbos, { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.estado.data).toBeDefined());

    expect(result.current.estado.data?.resumen).toEqual(respuesta.resumen);
    expect(result.current.estado.data?.facturasPendientes).toEqual(respuesta.facturasPendientes);
    expect(result.current.movimientos.data).toEqual(respuesta.items);
    // Comparten la consulta: una sola llamada a la API
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("useEstadoCliente sin resumen en la respuesta devuelve null y sin facturas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      }),
    );
    const { result } = renderHook(
      () => useCtaCte().useEstadoCliente(1),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.data).toBeDefined());

    expect(result.current.data).toEqual({ resumen: null, facturasPendientes: [] });
  });

  describe("registrarPago", () => {
    const pago = {
      clienteId: 1,
      monto: 100,
      formasPago: [{ tipoPago: 1, monto: 100 }],
    };

    it("manda facturaImputadaId solo cuando se pasa", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
      vi.stubGlobal("fetch", fetchMock);
      const { result } = renderHook(() => useCtaCte(), { wrapper: createWrapper() });

      await result.current.registrarPago({ ...pago, facturaImputadaId: 9 });
      await result.current.registrarPago(pago);

      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ facturaImputadaId: 9 });
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty("facturaImputadaId");
    });

    it("muestra el mensaje real cuando el error viene como objeto { code, message }", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: false,
          json: () =>
            Promise.resolve({
              error: { code: "VALIDATION_ERROR", message: "La factura elegida ya está pagada" },
            }),
        }),
      );
      const { result } = renderHook(() => useCtaCte(), { wrapper: createWrapper() });

      await expect(result.current.registrarPago(pago)).rejects.toThrow(
        "La factura elegida ya está pagada",
      );
    });

    it("muestra el mensaje cuando el error viene como texto", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: false,
          json: () => Promise.resolve({ error: "No se puede cobrar una deuda con cuenta corriente" }),
        }),
      );
      const { result } = renderHook(() => useCtaCte(), { wrapper: createWrapper() });

      await expect(result.current.registrarPago(pago)).rejects.toThrow(
        "No se puede cobrar una deuda con cuenta corriente",
      );
    });

    it("usa el mensaje genérico si la respuesta de error no se puede leer", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: false,
          json: () => Promise.reject(new Error("no es JSON")),
        }),
      );
      const { result } = renderHook(() => useCtaCte(), { wrapper: createWrapper() });

      await expect(result.current.registrarPago(pago)).rejects.toThrow(
        "Error al registrar el pago",
      );
    });
  });
});
