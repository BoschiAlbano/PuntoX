/**
 * Edición de artículo: aviso D15 (SPEC-PROV-005). Si el servidor frena el guardado
 * porque el stock queda por debajo de lo reservado, se muestra el modal y
 * "Confirmar" reenvía con `confirmarBajoComprometido: true`.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  back: vi.fn(),
  initialData: vi.fn(),
  addToast: vi.fn(),
  handleError: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mocks.back }),
  useParams: () => ({ id: "42" }),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
vi.mock("@/lib/auth/errorHandler", () => ({ handleError: mocks.handleError }));
// El formulario real es enorme: se simula que el usuario baja el stock de 10 a 5
vi.mock("@/components/productos/ProductoForm", () => ({
  default: ({ onSubmit, initialData }: any) => (
    mocks.initialData(initialData),
    <button type="button" onClick={() => onSubmit({ Stock: 5, StockAnterior: 10 })}>
      guardar-form
    </button>
  ),
}));

import EditarProductoPage from "./page";

const errorComprometido = {
  error: {
    code: "STOCK_BAJO_COMPROMETIDO",
    message: "Hay 8 reservadas para pedidos: el stock quedaría por debajo",
    details: { reservado: 8 },
  },
};

function montar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <EditarProductoPage />
    </QueryClientProvider>,
  );
}

/** El modal aparece con los botones desactivados hasta que termina el guardado anterior. */
async function botonListo(name: string) {
  const boton = await screen.findByRole("button", { name });
  await waitFor(() => expect(boton).toBeEnabled());
  return boton;
}

function cuerpos(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
}

describe("EditarProductoPage: D15 stock por debajo de lo reservado", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("400 STOCK_BAJO_COMPROMETIDO: abre el modal con el mensaje y no avisa error ni vuelve", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => errorComprometido })),
    );
    montar();

    fireEvent.click(screen.getByText("guardar-form"));

    expect(await screen.findByText(errorComprometido.error.message)).toBeInTheDocument();
    expect(mocks.handleError).not.toHaveBeenCalled();
    expect(mocks.back).not.toHaveBeenCalled();
  });

  it("Confirmar reenvía el mismo guardado con confirmarBajoComprometido: true y vuelve", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, json: async () => errorComprometido })
      .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);
    montar();

    fireEvent.click(screen.getByText("guardar-form"));
    fireEvent.click(await botonListo("Confirmar"));

    await waitFor(() => expect(mocks.back).toHaveBeenCalled());
    const [primero, segundo] = cuerpos(fetchMock);
    expect(primero).toEqual({ Stock: 5, StockAnterior: 10, Id: 42 });
    expect(segundo).toEqual({
      Stock: 5,
      StockAnterior: 10,
      Id: 42,
      confirmarBajoComprometido: true,
    });
  });

  it("Cancelar cierra el modal y no reenvía", async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, json: async () => errorComprometido }));
    vi.stubGlobal("fetch", fetchMock);
    montar();

    fireEvent.click(screen.getByText("guardar-form"));
    fireEvent.click(await botonListo("Cancelar"));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("otro error del servidor sigue el camino de siempre (toast de error, sin modal)", async () => {
    const otro = { error: { code: "VALIDATION_ERROR", message: "Datos inválidos" } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => otro })),
    );
    montar();

    fireEvent.click(screen.getByText("guardar-form"));

    await waitFor(() =>
      expect(mocks.handleError).toHaveBeenCalledWith(otro, "Error al actualizar producto"),
    );
    expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
  });

  it("sin reservas el guardado pasa directo, sin modal", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    montar();

    fireEvent.click(screen.getByText("guardar-form"));

    await waitFor(() => expect(mocks.back).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
    expect(cuerpos(fetchMock as any)[0]).not.toHaveProperty("confirmarBajoComprometido");
  });
});

describe("EditarProductoPage: foto", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());
  const responder = (ok: boolean, cuerpo: unknown) =>
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok, json: async () => cuerpo }));

  it("si el guardado falla, el formulario no se reinicia (recibe siempre el mismo objeto)", async () => {
    responder(false, { error: "sin conexión" });
    montar();
    fireEvent.click(screen.getByText("guardar-form"));
    await waitFor(() => expect(mocks.handleError).toHaveBeenCalled());
    expect(mocks.initialData.mock.calls.length).toBeGreaterThan(1);
    expect(new Set(mocks.initialData.mock.calls.map((c) => c[0])).size).toBe(1);
  });

  it("si se guardó sin la foto, lo avisa", async () => {
    responder(true, { producto: { Id: 42 }, avisoFoto: "La foto no se pudo guardar." });
    montar();
    fireEvent.click(screen.getByText("guardar-form"));
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ color: "warning", description: "La foto no se pudo guardar." }),
      ),
    );
  });
});
