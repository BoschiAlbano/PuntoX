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
