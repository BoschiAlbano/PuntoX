/**
 * Pantalla de categorías del Marketplace del superadmin (SPEC-PROV-011, T16).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Pagina from "./page";

const LISTA = [
  { Id: 1, Nombre: "Bebidas", Orden: 1, EstaEliminado: false, relaciones: 3 },
  { Id: 2, Nombre: "Limpieza", Orden: 2, EstaEliminado: false, relaciones: 0 },
  { Id: 3, Nombre: "Viejas", Orden: 3, EstaEliminado: true, relaciones: 0 },
];

const fetchMock = vi.fn();
const respuesta = (data: unknown, ok = true) => ({ ok, json: async () => data });

const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Pagina />
    </QueryClientProvider>,
  );

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes("impacto=true")) {
      return respuesta({ deshabilitada: false, rubros: 4, comercios: 3, publicacionesPublicas: 12 });
    }
    if (init?.method === "DELETE") {
      return respuesta({
        ok: true,
        accion: "DESHABILITAR",
        comerciosConAvisoNuevo: 2,
        comerciosConAvisoPendiente: 3,
        comerciosConFalloDeAviso: 1,
        comerciosConAvisoNuevoIds: [5, 6],
        comerciosConAvisoPendienteIds: [7, 8, 10],
        comerciosConFalloDeAvisoIds: [9],
        reasignadas: false,
      });
    }
    return respuesta({ data: LISTA });
  });
  vi.stubGlobal("fetch", fetchMock);
});

describe("Categorías del Marketplace (superadmin)", () => {
  it("lista las categorías con su estado", async () => {
    montar();
    expect(await screen.findByText("Bebidas")).toBeInTheDocument();
    expect(screen.getByText("Viejas")).toBeInTheDocument();
    expect(screen.getByText("Deshabilitada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /rehabilitar/i })).toBeInTheDocument();
  });

  it("crea una categoría con POST", async () => {
    montar();
    await screen.findByText("Bebidas");
    fireEvent.click(screen.getByRole("button", { name: /nueva categoría/i }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Lácteos" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true),
    );
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(JSON.parse(post[1].body)).toEqual({ Nombre: "Lácteos" });
  });

  it("deshabilitar muestra el impacto y, sin reemplazo, informa avisos nuevos, pendientes y fallidos", async () => {
    montar();
    await screen.findByText("Bebidas");
    fireEvent.click(screen.getAllByRole("button", { name: /^deshabilitar$/i })[0]);
    expect(await screen.findByText("4 rubros")).toBeInTheDocument();
    expect(screen.getByText("3 comercios")).toBeInTheDocument();
    expect(screen.getByText("12 publicaciones públicas")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /^deshabilitar$/i }).pop()!);
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(true),
    );
    const del = fetchMock.mock.calls.find(([, i]) => i?.method === "DELETE")!;
    expect(del[0]).toBe("/api/admin/categorias-marketplace?Id=1");

    expect(await screen.findByText("Avisos nuevos: 2 comercios.")).toBeInTheDocument();
    expect(screen.getByText("Ya tenían un aviso pendiente: 3 comercios.")).toBeInTheDocument();
    expect(screen.getByText(/No se pudo avisar: 1 comercio \(ids 9\)/)).toBeInTheDocument();
  });

  it("rehabilitar llama a DELETE sin reemplazo", async () => {
    montar();
    await screen.findByText("Viejas");
    fireEvent.click(screen.getByRole("button", { name: /rehabilitar/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(true),
    );
    expect(fetchMock.mock.calls.find(([, i]) => i?.method === "DELETE")![0]).toBe(
      "/api/admin/categorias-marketplace?Id=3",
    );
  });
});
