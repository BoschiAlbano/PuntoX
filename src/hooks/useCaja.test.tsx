/**
 * Tests para el hook useCaja.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  CajaApiError,
  esUltimaCajaOperativaError,
  leerErrorCaja,
  pendientesDeError,
  useCaja,
  useCajaByIdQuery,
} from "./useCaja";

vi.mock("@/store/useUserStore", () => ({
  useUserStore: vi.fn(),
}));
vi.mock("@heroui/react", () => ({ addToast: vi.fn() }));

import { useUserStore } from "@/store/useUserStore";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("useCaja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useUserStore).mockReturnValue({
      currentBranch: { Id: 1 },
      user: { Id: 1 },
    } as any);
  });

  it("devuelve cajaActual cuando fetch resuelve y enableCaja", async () => {
    const mockCaja = { Id: 1, MontoInicial: 1000, FechaApertura: "2025-01-01" };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ caja: mockCaja }),
      }),
    );

    const { result } = renderHook(
      () => useCaja({ enableCaja: true }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false), {
      timeout: 2000,
    });

    expect(result.current.cajaActual).toEqual(mockCaja);
  });

  it("expone abrirCaja y cerrarCaja", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ caja: null }) }),
    );

    const { result } = renderHook(
      () => useCaja({ enableCaja: true }),
      { wrapper: createWrapper() },
    );

    expect(result.current.abrirCaja).toBeDefined();
    expect(result.current.cerrarCaja).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-001 T16: errores de la API, cierre y consulta por ID
// ---------------------------------------------------------------------------

function respuesta(status: number, cuerpo: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(cuerpo),
  };
}

function wrapperConCliente() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, Wrapper };
}

describe("leerErrorCaja", () => {
  it("lee { error: { code, message, details } } del backend", async () => {
    const error = await leerErrorCaja(
      respuesta(409, {
        error: {
          code: "CONFLICT",
          message: "Hay cobros pendientes",
          details: { codigo: "COBROS_PENDIENTES", pendientesCount: 3 },
        },
      }),
      "Error al cerrar la caja",
    );
    expect(error).toBeInstanceOf(CajaApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Hay cobros pendientes");
    expect(error.status).toBe(409);
    expect(error.code).toBe("CONFLICT");
    expect(error.details).toEqual({ codigo: "COBROS_PENDIENTES", pendientesCount: 3 });
    expect(error.name).toBe("CajaApiError");
  });

  it("acepta el error como texto plano ({ error: 'texto' })", async () => {
    const error = await leerErrorCaja(respuesta(400, { error: "Monto inválido" }), "defecto");
    expect(error.message).toBe("Monto inválido");
    expect(error.status).toBe(400);
    expect(error.code).toBeUndefined();
    expect(error.details).toBeUndefined();
  });

  it("acepta { message } suelto", async () => {
    const error = await leerErrorCaja(respuesta(500, { message: "Falló el servidor" }), "defecto");
    expect(error.message).toBe("Falló el servidor");
  });

  it("si el cuerpo no es JSON usa el mensaje por defecto", async () => {
    const error = await leerErrorCaja(
      { status: 502, json: () => Promise.reject(new SyntaxError("Unexpected token <")) },
      "Error al cerrar la caja",
    );
    expect(error.message).toBe("Error al cerrar la caja");
    expect(error.status).toBe(502);
  });

  it("cuerpo vacío o sin mensaje: mensaje por defecto, nunca '[object Object]'", async () => {
    for (const cuerpo of [null, {}, { error: {} }, { error: { code: "X" } }, { error: { foo: 1 } }, { error: { message: "  " } }]) {
      const error = await leerErrorCaja(respuesta(500, cuerpo), "Error al abrir la caja");
      expect(error.message).toBe("Error al abrir la caja");
      expect(error.message).not.toContain("[object Object]");
    }
  });

  it("un error con objeto anidado en message no se convierte en '[object Object]'", async () => {
    const error = await leerErrorCaja(
      respuesta(400, { error: { message: { campo: "x" } } }),
      "Datos inválidos",
    );
    expect(error.message).not.toContain("[object Object]");
  });

  it("toma el primer problema de validación si no hay mensaje", async () => {
    const error = await leerErrorCaja(
      respuesta(400, {
        error: { code: "VALIDATION_ERROR", details: { issues: [{ field: "montoCierre", message: "Debe ser positivo" }] } },
      }),
      "Datos inválidos",
    );
    expect(error.message).toBe("Debe ser positivo");
    expect(error.code).toBe("VALIDATION_ERROR");
  });

  it("ignora details que no sean un objeto", async () => {
    const error = await leerErrorCaja(
      respuesta(409, { error: { code: "CONFLICT", message: "x", details: "texto" } }),
      "defecto",
    );
    expect(error.details).toBeUndefined();
  });
});

describe("pendientesDeError", () => {
  const conflicto = (details?: Record<string, unknown>) =>
    new CajaApiError("x", 409, "CONFLICT", details);

  it("devuelve la cantidad del 409 COBROS_PENDIENTES", () => {
    expect(pendientesDeError(conflicto({ codigo: "COBROS_PENDIENTES", pendientesCount: 3 }))).toBe(3);
    expect(pendientesDeError(conflicto({ codigo: "COBROS_PENDIENTES", pendientesCount: "5" }))).toBe(5);
  });

  it("sin cantidad legible devuelve 0 (sigue siendo el error de pendientes)", () => {
    expect(pendientesDeError(conflicto({ codigo: "COBROS_PENDIENTES" }))).toBe(0);
    expect(pendientesDeError(conflicto({ codigo: "COBROS_PENDIENTES", pendientesCount: "muchos" }))).toBe(0);
  });

  it("devuelve null si es otro error o no es un CajaApiError", () => {
    expect(pendientesDeError(conflicto({ codigo: "OTRO", pendientesCount: 3 }))).toBeNull();
    expect(pendientesDeError(conflicto({ motivo: "SESION_SUSPENDIDA" }))).toBeNull();
    expect(pendientesDeError(conflicto())).toBeNull();
    expect(pendientesDeError(new Error("COBROS_PENDIENTES"))).toBeNull();
    expect(pendientesDeError(null)).toBeNull();
    expect(pendientesDeError(undefined)).toBeNull();
    expect(pendientesDeError({ details: { codigo: "COBROS_PENDIENTES", pendientesCount: 2 } })).toBeNull();
  });
});

describe("esUltimaCajaOperativaError", () => {
  const conflicto = (details?: Record<string, unknown>) =>
    new CajaApiError("x", 409, "CONFLICT", details);

  it("es true sólo con el 409 COBROS_PENDIENTES marcado como última caja operativa", () => {
    expect(
      esUltimaCajaOperativaError(
        conflicto({ codigo: "COBROS_PENDIENTES", pendientesCount: 2, ultimaCajaOperativa: true }),
      ),
    ).toBe(true);
    expect(
      esUltimaCajaOperativaError(conflicto({ codigo: "COBROS_PENDIENTES", pendientesCount: 2 })),
    ).toBe(false);
    expect(esUltimaCajaOperativaError(conflicto({ ultimaCajaOperativa: true }))).toBe(false);
    expect(esUltimaCajaOperativaError(new Error("x"))).toBe(false);
    expect(esUltimaCajaOperativaError(null)).toBe(false);
  });
});

describe("useCaja: cerrarCaja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 }, user: { Id: 1 } } as any);
  });

  function pedido(fetchMock: ReturnType<typeof vi.fn>) {
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === "PATCH")!;
    return { url: url as string, init, body: JSON.parse(init.body as string) };
  }

  async function cerrar(params: Parameters<ReturnType<typeof useCaja>["cerrarCaja"]>[0], fetchMock: ReturnType<typeof vi.fn>) {
    vi.stubGlobal("fetch", fetchMock);
    const { Wrapper, queryClient } = wrapperConCliente();
    const { result } = renderHook(() => useCaja({ enableCaja: false }), { wrapper: Wrapper });
    return { result, queryClient, promesa: () => result.current.cerrarCaja(params) };
  }

  const ok = {
    caja: {},
    arqueo: { efectivoEsperado: "6000.00", montoContado: "6000.00", diferencia: "0.00" },
    resumenFinanciero: {},
    desfases: [],
    pendientesNoAsignados: 0,
  };

  it("cierre ordinario: PATCH ?accion=cerrar con sólo montoCierre (sin cajaId)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta(200, ok));
    const { promesa } = await cerrar({ montoCierre: 6000 }, fetchMock);
    const resultado = await promesa();

    const { url, init, body } = pedido(fetchMock);
    expect(url).toBe("/api/caja?accion=cerrar&sucursalId=1");
    expect(init.method).toBe("PATCH");
    expect(body).toEqual({ montoCierre: 6000 });
    expect(resultado.arqueo.efectivoEsperado).toBe("6000.00");
  });

  it("manda el motivo de la diferencia recortado y omite uno en blanco", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta(200, ok));
    const a = await cerrar({ montoCierre: 5900, motivoDiferencia: "  Faltante  " }, fetchMock);
    await a.promesa();
    expect(pedido(fetchMock).body).toEqual({ montoCierre: 5900, motivoDiferencia: "Faltante" });

    const fetchMock2 = vi.fn().mockResolvedValue(respuesta(200, ok));
    const b = await cerrar({ montoCierre: 5900, motivoDiferencia: "   " }, fetchMock2);
    await b.promesa();
    expect(pedido(fetchMock2).body).toEqual({ montoCierre: 5900 });
  });

  it("cierre excepcional: manda cajaId y motivoCierreExcepcional recortado", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta(200, ok));
    const { promesa } = await cerrar(
      { montoCierre: 6000, cajaId: 7, motivoCierreExcepcional: "  Responsable ausente " },
      fetchMock,
    );
    await promesa();
    expect(pedido(fetchMock).body).toEqual({
      montoCierre: 6000,
      cajaId: 7,
      motivoCierreExcepcional: "Responsable ausente",
    });
  });

  it("al cerrar invalida las consultas de caja y de cajas", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respuesta(200, ok));
    const { promesa, queryClient } = await cerrar({ montoCierre: 6000 }, fetchMock);
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    await promesa();
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ["caja"] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ["cajas"] });
    });
  });

  it("409 COBROS_PENDIENTES: rechaza con CajaApiError y pendientesDeError da la cantidad", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      respuesta(409, {
        error: {
          code: "CONFLICT",
          message: "No se puede cerrar la caja: hay 3 comprobantes pendientes de cobro.",
          details: { codigo: "COBROS_PENDIENTES", pendientesCount: 3 },
        },
      }),
    );
    const { promesa, queryClient } = await cerrar({ montoCierre: 6000 }, fetchMock);
    const spy = vi.spyOn(queryClient, "invalidateQueries");

    const error = await promesa().catch((e) => e);
    expect(error).toBeInstanceOf(CajaApiError);
    expect(error.message).toContain("3 comprobantes pendientes");
    expect(error.status).toBe(409);
    expect(pendientesDeError(error)).toBe(3);
    // Falló: no hay nada que refrescar
    expect(spy).not.toHaveBeenCalled();
  });

  it("error con texto plano o sin cuerpo JSON: mensaje legible", async () => {
    const plano = vi.fn().mockResolvedValue(respuesta(400, { error: "Monto de cierre inválido" }));
    const a = await cerrar({ montoCierre: -1 }, plano);
    await expect(a.promesa()).rejects.toThrow("Monto de cierre inválido");

    const roto = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.reject(new Error("no json")),
    });
    const b = await cerrar({ montoCierre: 1 }, roto);
    await expect(b.promesa()).rejects.toThrow("Error al cerrar la caja");
  });

  it("sin sucursal seleccionada no llama a la API", async () => {
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: null, user: { Id: 1 } } as any);
    const fetchMock = vi.fn();
    const { promesa } = await cerrar({ montoCierre: 1 }, fetchMock);
    await expect(promesa()).rejects.toThrow("No hay sucursal seleccionada");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("useCaja: estado de la sesión y errores de lectura", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 }, user: { Id: 1 } } as any);
  });

  it("expone la sesión con las capacidades del backend y el resumen financiero", async () => {
    const sesion = {
      modalidad: "COMPARTIDA",
      responsable: { id: 1, nombre: "Juan" },
      esResponsable: false,
      suspendida: false,
      capacidades: { consultar: true, operar: true, cerrarOrdinariamente: false, cerrarExcepcionalmente: true },
    };
    const resumenFinanciero = { origen: "LEDGER", filas: [], efectivoEsperado: "10.00" };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(respuesta(200, { caja: { Id: 1 }, sesion, resumenFinanciero })),
    );
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCaja({ enableCaja: true }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.sesion).toEqual(sesion);
    expect(result.current.resumenFinanciero).toEqual(resumenFinanciero);
    expect(result.current.isCajaAbierta).toBe(true);
  });

  it("si el error de la lectura viene como { error: { message } } lo expone como texto", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(500, { error: { code: "INTERNAL", message: "Falló la base" } }),
      ),
    );
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCaja({ enableCaja: true }), { wrapper: Wrapper });
    // Las queries reintentan una vez (retry: 1 de queryDefaults): hay que esperar el backoff
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 });
    expect(result.current.error?.message).toBe("Falló la base");
  });

  it("abrirCaja: un error del backend llega como CajaApiError legible", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(409, { error: { code: "CONFLICT", message: "Ya hay una caja abierta" } }),
      ),
    );
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCaja({ enableCaja: false }), { wrapper: Wrapper });
    const error = await result.current.abrirCaja(1000).catch((e) => e);
    expect(error).toBeInstanceOf(CajaApiError);
    expect(error.message).toBe("Ya hay una caja abierta");
  });
});

describe("useCajaByIdQuery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useUserStore).mockReturnValue({ currentBranch: { Id: 1 }, user: { Id: 1 } } as any);
  });

  it("consulta la caja por id en modo historial, con la sucursal actual", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      respuesta(200, {
        caja: { Id: 5, FechaCierre: "2026-12-10T23:00:00.000Z" },
        resumenFinanciero: { origen: "SNAPSHOT" },
        listaMovimientos: { total: 60, mostrados: 50, truncada: true },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCajaByIdQuery(5), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(fetchMock).toHaveBeenCalledWith("/api/caja?id=5&historial=true&sucursalId=1");
    expect(result.current.data?.caja.Id).toBe(5);
    expect(result.current.data?.resumenFinanciero).toEqual({ origen: "SNAPSHOT" });
    expect(result.current.data?.listaMovimientos?.truncada).toBe(true);
    expect(result.current.data?.desfases).toEqual([]);
    expect(result.current.data?.inconsistencias).toEqual([]);
  });

  it("no consulta sin id o sin sucursal", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { Wrapper } = wrapperConCliente();
    renderHook(() => useCajaByIdQuery(undefined), { wrapper: Wrapper });

    vi.mocked(useUserStore).mockReturnValue({ currentBranch: null, user: { Id: 1 } } as any);
    renderHook(() => useCajaByIdQuery(5), { wrapper: Wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("la caja de otra sucursal (403/404) llega como error legible, no como objeto", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        respuesta(404, { error: { code: "NOT_FOUND", message: "Caja no encontrada" } }),
      ),
    );
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCajaByIdQuery(99), { wrapper: Wrapper });
    // Las queries reintentan una vez (retry: 1 de queryDefaults): hay que esperar el backoff
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 });
    expect(result.current.error?.message).toBe("Caja no encontrada");
    expect(result.current.error).toBeInstanceOf(CajaApiError);
  });

  it("respuesta sin caja: data null", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respuesta(200, { caja: null })));
    const { Wrapper } = wrapperConCliente();
    const { result } = renderHook(() => useCajaByIdQuery(5), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
  });
});
