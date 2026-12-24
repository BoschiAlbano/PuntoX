/**
 * Pantalla de categorías por rubro del proveedor (SPEC-PROV-011, T14).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CategoriasRubros } from "./CategoriasRubros";

const { addToast, usuario } = vi.hoisted(() => ({
  addToast: vi.fn(),
  usuario: { puedeEscribir: true },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));

const datos = {
  rubros: [
    {
      rubroId: 1,
      nombre: "Almacén",
      categoria: { id: 10, nombre: "Almacén y despensa" },
      estado: "VALIDA",
      publicacionesPublicas: 3,
    },
    { rubroId: 2, nombre: "Limpieza", categoria: null, estado: "SIN_CATEGORIA", publicacionesPublicas: 0 },
  ],
  categorias: [
    { id: 10, nombre: "Almacén y despensa" },
    { id: 11, nombre: "Limpieza del hogar" },
  ],
};

function json(body: unknown, status = 200) {
  return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
}

function montar(put?: (init: RequestInit) => Promise<unknown>) {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? (put?.(init) ?? json({ asignados: 1, quitados: 0 })) : json(datos),
  );
  vi.stubGlobal("fetch", fetchMock);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CategoriasRubros />
    </QueryClientProvider>,
  );
  return fetchMock;
}

const puts = (m: ReturnType<typeof vi.fn>) => m.mock.calls.filter(([, i]) => i?.method === "PUT");
const botonGuardar = () => screen.getByRole("button", { name: /^guardar$/i });

/** Abre el selector del rubro y elige una opción por su texto. */
async function elegir(rubro: string, opcion: string) {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`categoría del rubro ${rubro}`, "i") }));
  const lista = await screen.findByRole("listbox");
  fireEvent.click(within(lista).getByRole("option", { name: opcion }));
}

describe("CategoriasRubros", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
  });

  it("lista los rubros con su estado y las publicaciones públicas", async () => {
    montar();
    expect(await screen.findByText("Almacén")).toBeInTheDocument();
    expect(screen.getByText("Válida")).toBeInTheDocument();
    expect(screen.getAllByText("Sin categoría").length).toBeGreaterThan(0);
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("'Guardar' está deshabilitado sin cambios", async () => {
    montar();
    await screen.findByText("Almacén");
    expect(botonGuardar()).toBeDisabled();
  });

  it("guarda en lote solo los rubros que cambiaron", async () => {
    const fetchMock = montar();
    await elegir("Limpieza", "Limpieza del hogar");
    fireEvent.click(botonGuardar());

    await waitFor(() => expect(puts(fetchMock)).toHaveLength(1));
    const [url, init] = puts(fetchMock)[0];
    expect(url).toBe("/api/portal-proveedor/categorias");
    expect(JSON.parse(init.body)).toEqual({ asignaciones: [{ rubroId: 2, categoriaId: 11 }] });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "success" })),
    );
  });

  it("avisa antes de guardar si se quita la categoría de un rubro con públicas", async () => {
    montar();
    await elegir("Almacén", "Sin categoría");
    expect(screen.getByText(/tiene 3 publicaciones públicas/i)).toBeInTheDocument();
  });

  it("ante un 409 muestra el aviso por rubro", async () => {
    montar(() =>
      json(
        {
          error: {
            message: "El rubro «Almacén» tiene 3 publicaciones públicas.",
            details: { rubros: [{ rubroId: 1, rubro: "Almacén", publicacionesPublicas: 3 }] },
          },
        },
        409,
      ),
    );
    await elegir("Almacén", "Sin categoría");
    fireEvent.click(botonGuardar());

    const aviso = await screen.findByRole("alert");
    expect(aviso).toHaveTextContent("Almacén: 3 publicaciones públicas");
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: "danger" }));
  });

  it("sin permiso de escritura no ofrece guardar", async () => {
    usuario.puedeEscribir = false;
    montar();
    await screen.findByText("Almacén");
    expect(screen.queryByRole("button", { name: /^guardar$/i })).toBeNull();
  });

  it("si falla la carga ofrece reintentar", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ error: { message: "Falló" } }, 500)));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CategoriasRubros />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Falló");
    expect(screen.getByRole("button", { name: /reintentar/i })).toBeInTheDocument();
  });
});
