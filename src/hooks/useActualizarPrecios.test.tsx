/**
 * Tests de la vista previa de useActualizarPrecios (SPEC-COR-001, A25, A26, D2).
 * La vista previa debe dar lo mismo que el servidor: ajuste sobre el % de
 * ganancia, redondeo compartido y artículos sin costo omitidos.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { addToast } from "@heroui/react";
import {
  useActualizarPrecios,
  type ReglaActualizacion,
} from "./useActualizarPrecios";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function pl(ListaPrecioId: number, PorcentajeGanancia: number, PrecioFinal: number) {
  return { ListaPrecioId, PorcentajeGanancia, PrecioFinal };
}

const ARTICULOS = [
  { Id: 1, Descripcion: "Con costo", PrecioCosto: 1000, PreciosLista: [pl(1, 30, 1300), pl(2, 50, 1500)] },
  { Id: 2, Descripcion: "Sin costo", PrecioCosto: 0, PreciosLista: [pl(1, 30, 500)] },
];

async function montar() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          data: ARTICULOS,
          pagination: { total: 2, page: 1, limit: 9999, totalPages: 1 },
        }),
    }),
  );
  const hook = renderHook(() => useActualizarPrecios(), { wrapper: createWrapper() });
  await waitFor(() => expect(hook.result.current.articulos).toHaveLength(2));
  return hook;
}

function generarPreview(
  hook: Awaited<ReturnType<typeof montar>>,
  regla: Partial<ReglaActualizacion>,
) {
  act(() => {
    hook.result.current.setRegla({
      objetivo: "todas_las_listas",
      listaPrecioId: null,
      tipo: "incremento_porcentaje",
      valor: 0,
      redondear: false,
      redondeoTipo: "none",
      ...regla,
    });
  });
  act(() => {
    hook.result.current.generarVistaPrevia();
  });
  return hook.result.current;
}

describe("useActualizarPrecios - vista previa", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sobre listas ajusta el % de ganancia: costo 1000, 30%, +10% -> 33% y 1330 (D2)", async () => {
    const hook = await montar();
    const r = generarPreview(hook, { tipo: "incremento_porcentaje", valor: 10 });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.EsSimulacion).toBe(true);
    expect(art.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 33, PrecioFinal: 1330 });
    // Segunda lista: 50% + 10% sobre la ganancia = 55% -> 1550
    expect(art.PreciosLista[1]).toMatchObject({ PorcentajeGanancia: 55, PrecioFinal: 1550 });
    // El costo no cambia
    expect(art.PrecioCosto).toBe(1000);
  });

  it("incremento_fijo 5 son puntos de ganancia: 30% -> 35% y 1350", async () => {
    const hook = await montar();
    const r = generarPreview(hook, { tipo: "incremento_fijo", valor: 5 });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 35, PrecioFinal: 1350 });
  });

  it("A26: un artículo con costo 0 no se simula y sus precios quedan igual", async () => {
    const hook = await montar();
    const r = generarPreview(hook, { tipo: "incremento_porcentaje", valor: 10 });
    const sinCosto = r.articulosPreview.find((a) => a.Id === 2)!;
    expect(sinCosto.EsSimulacion).toBe(false);
    expect(sinCosto.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 30, PrecioFinal: 500 });
  });

  it("A26: el resumen no cuenta al artículo sin costo", async () => {
    const hook = await montar();
    const r = generarPreview(hook, { tipo: "incremento_porcentaje", valor: 10 });
    expect(r.previewResumen).toEqual({ articulos: 1, precios: 2, preciosConCambio: 2 });
  });

  it("A25: la vista previa redondea con ceil_99 igual que el servidor", async () => {
    const hook = await montar();
    // 1330 -> 1399
    const r = generarPreview(hook, {
      tipo: "incremento_porcentaje",
      valor: 10,
      redondear: true,
      redondeoTipo: "ceil_99",
    });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.PreciosLista[0].PrecioFinal).toBe(1399);
  });

  it("A25: ceil_99 sobre un precio que ya termina en 99 no lo sube", async () => {
    const hook = await montar();
    // 30% + 0 puntos = 1300 -> 1399 (1300 no termina en 99). Con 29.9% sería 1299.
    // Usamos costo 1000 y ganancia 30 con decremento_fijo 0,1 -> 29.9% -> 1299 -> 1299
    const r = generarPreview(hook, {
      tipo: "decremento_fijo",
      valor: 0.1,
      redondear: true,
      redondeoTipo: "ceil_99",
    });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 29.9, PrecioFinal: 1299 });
  });

  it("lista específica: solo cambia la lista elegida", async () => {
    const hook = await montar();
    const r = generarPreview(hook, {
      objetivo: "lista_especifica",
      listaPrecioId: 2,
      tipo: "incremento_porcentaje",
      valor: 10,
    });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 30, PrecioFinal: 1300 });
    expect(art.PreciosLista[1]).toMatchObject({ PorcentajeGanancia: 55, PrecioFinal: 1550 });
  });

  it("objetivo costo: sin cambios de comportamiento (cambia el costo y recalcula con el markup)", async () => {
    const hook = await montar();
    const r = generarPreview(hook, {
      objetivo: "costo",
      tipo: "incremento_porcentaje",
      valor: 10,
    });
    const art = r.articulosPreview.find((a) => a.Id === 1)!;
    expect(art.PrecioCosto).toBe(1100);
    expect(art.PrecioCostoOriginal).toBe(1000);
    expect(art.PreciosLista[0]).toMatchObject({ PorcentajeGanancia: 30, PrecioFinal: 1430 });
  });

  it("objetivo costo: el costo 0 con porcentaje no se simula (queda en 0 -> inválido)", async () => {
    const hook = await montar();
    const r = generarPreview(hook, {
      objetivo: "costo",
      tipo: "incremento_porcentaje",
      valor: 10,
    });
    const sinCosto = r.articulosPreview.find((a) => a.Id === 2)!;
    expect(sinCosto.EsSimulacion).toBe(false);
    expect(sinCosto.PrecioCosto).toBe(0);
  });

  it("sin vista previa generada, los artículos no se simulan", async () => {
    const hook = await montar();
    expect(hook.result.current.articulosPreview.every((a) => !a.EsSimulacion)).toBe(true);
  });
});

describe("useActualizarPrecios - confirmar (SPEC-PREC-001, T08)", () => {
  beforeEach(() => vi.clearAllMocks());

  const respuesta = (cuerpo: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => cuerpo }) as Response;

  /** Con el artículo 1 elegido y la vista previa al día. */
  async function listo(responder: () => Response | Promise<Response>) {
    const hook = await montar();
    generarPreview(hook, { tipo: "incremento_porcentaje", valor: 10 });
    act(() => hook.result.current.toggleSeleccion("1"));
    const anterior = globalThis.fetch;
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      init?.method === "PATCH" ? Promise.resolve().then(responder) : anterior(url, init),
    );
    vi.stubGlobal("fetch", fetchMock);
    const cuerpos = () =>
      fetchMock.mock.calls
        .filter(([, init]) => init?.method === "PATCH")
        .map(([, init]) => JSON.parse(String(init!.body)));
    return { hook, cuerpos };
  }

  const AHORA = { success: true, articulosActualizados: 1, preciosActualizados: 2, cambioId: 9 };
  const PROGRAMADO = { success: true, cambioId: 9, vigenteDesde: "2026-12-07", articulos: 40, aviso: null };

  it("aplicar ahora no manda fecha ni aviso, avisa y limpia la selección", async () => {
    const { hook, cuerpos } = await listo(() => respuesta(AHORA));
    await act(() => hook.result.current.aplicarASeleccionados());
    expect(cuerpos()).toHaveLength(1);
    expect(cuerpos()[0]).toMatchObject({ articuloIds: [1], objetivo: "todas_las_listas", valor: 10 });
    expect(cuerpos()[0]).not.toHaveProperty("vigenteDesde");
    expect(cuerpos()[0]).not.toHaveProperty("aviso");
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Se actualizaron 1 artículo y 2 precios. Lo ves en Cambios de precio.",
      }),
    );
    expect(hook.result.current.seleccionados.size).toBe(0);
  });

  it("programar manda las opciones y dice qué día se aplica", async () => {
    const { hook, cuerpos } = await listo(() => respuesta(PROGRAMADO));
    const opciones = {
      vigenteDesde: "2026-12-07",
      descripcion: "Lácteos",
      aviso: { audiencia: "CLIENTES" as const, audienciaRefIds: [] },
    };
    await act(() => hook.result.current.aplicarASeleccionados(opciones));
    expect(cuerpos()[0]).toMatchObject(opciones);
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Cambio programado",
        description:
          "El lunes 07/12 se actualizan los precios de 40 artículos. Lo ves en Cambios de precio.",
      }),
    );
  });

  it("si el aviso no salió, lo dice aparte", async () => {
    const { hook } = await listo(() =>
      respuesta({
        ...PROGRAMADO,
        aviso: { comunicadoId: 3, estado: "BORRADOR", fecha: null, problema: "Quedó en borrador" },
      }),
    );
    await act(() => hook.result.current.aplicarASeleccionados({ vigenteDesde: "2026-12-07" }));
    expect(addToast).toHaveBeenLastCalledWith(
      expect.objectContaining({ description: "Quedó en borrador", color: "warning" }),
    );
  });

  it.each([
    [{ error: { message: "Sin cupo hoy" } }, "Sin cupo hoy", []],
    [
      { error: { message: "Datos inválidos", details: { issues: [{ message: "Fecha inválida" }] } } },
      "Fecha inválida",
      [],
    ],
    [{ error: "No hay precios", detalles: ["Artículo Id=1: sin costo"] }, "No hay precios", ["Artículo Id=1: sin costo"]],
  ])("un error lanza su mensaje y conserva la selección: %j", async (cuerpo, message, detalles) => {
    const { hook } = await listo(() => respuesta(cuerpo, 422));
    await act(() =>
      expect(hook.result.current.aplicarASeleccionados()).rejects.toMatchObject({ message, detalles }),
    );
    expect(hook.result.current.seleccionados.size).toBe(1);
    expect(addToast).not.toHaveBeenCalled();
  });

  it("si se corta la conexión, manda a revisar antes de repetir", async () => {
    const { hook } = await listo(() => Promise.reject(new TypeError("Failed to fetch")));
    await act(() =>
      expect(hook.result.current.aplicarASeleccionados()).rejects.toThrow(/Revisalo en Cambios de precio/),
    );
  });
});
