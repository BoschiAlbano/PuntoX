/**
 * SPEC-VENT-002, Etapa B (TB5): peso en vivo en la pantalla de venta, con la balanza
 * simulada y toda la cadena real (puerto, lector, conexión, campo y carrito).
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  configuracion: {} as Record<string, unknown>,
  /** Lo que la cámara "lee". */
  escanear: null as null | ((codigo: string) => void),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/ventas",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
// Objetos estables: el pie los usa como dependencia de efectos
vi.mock("@/hooks/useConfiguracion", () => {
  const resultado = {
    get configuracion() {
      return mocks.configuracion;
    },
    fiscal: null,
  };
  return { useConfiguracion: () => resultado };
});
vi.mock("@/hooks/useCaja", () => {
  const resultado = { cajaActual: { Id: 1 }, abrirCaja: vi.fn(), isLoading: false };
  return { useCaja: () => resultado };
});
vi.mock("react-to-print", () => ({ useReactToPrint: () => () => {} }));
vi.mock("./TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement>(function TicketMock() {
    return null;
  }),
}));
vi.mock("./ClienteSearch", () => ({ default: () => null }));
vi.mock("./ComprobanteSelector", () => ({ default: () => null }));
// El modal de la cámara es el real; solo se simula la librería que lee
vi.mock("html5-qrcode", () => {
  class Html5Qrcode {
    static getCameras = async () => [{ id: "1" }];
    isScanning = false;
    async start(_c: unknown, _o: unknown, alLeer: (texto: string) => void) {
      mocks.escanear = alLeer;
    }
    async stop() {}
    clear() {}
  }
  return { Html5Qrcode, Html5QrcodeSupportedFormats: {} };
});

import VentasScreen from "./VentasScreen";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";

import { perfilDe } from "@/lib/balanza/perfiles";
import { guardarPreferencias, huella } from "@/lib/balanza/preferencias";
import { activarSimulacion, serialSimulado } from "@/lib/balanza/simulador";

const base = {
  DescuentaStock: false,
  PermiteStockNegativo: false,
  ActivarLimiteVenta: false,
  Iva: { Id: 1, Porcentaje: 21, Descripcion: "21%" },
};
const articulo = (
  Id: number,
  Codigo: number,
  Descripcion: string,
  TipoVenta: string,
  precio: number,
  extra = {},
) => ({
  ...base,
  Id,
  Codigo,
  CodigoBarra: `779000000${String(Id).padStart(4, "0")}`,
  Descripcion,
  TipoVenta,
  PrecioCosto: precio,
  PreciosLista: [{ ListaPrecioId: 1, PorcentajeGanancia: 0, PrecioFinal: precio }],
  ...extra,
});
const catalogo = [
  articulo(1, 10, "Gaseosa cola", "UNIDAD", 1000),
  articulo(2, 20, "Queso cremoso", "PESO", 8000),
  articulo(3, 30, "Jamón cocido", "PESO", 10000),
  articulo(4, 40, "Aceitunas", "PESO", 5000, { DescuentaStock: true, Stock: 0.2, Disponible: 0.2 }),
];

const datos = perfilDe("cuora").datos;
const sim = serialSimulado();
let freno: Promise<void> | null = null;

const buscador = () => document.getElementById("product-search-input") as HTMLInputElement;
const campo = () => document.getElementById("product-quantity-input") as HTMLInputElement;
const resumen = () => screen.queryByTestId("articulo-en-espera");
const estado = () => screen.getByTestId("estado-balanza");
const items = () => useVentaStore.getState().items;
const renglones = () => items().map((i) => [i.Descripcion, i.cantidad, i.subtotal]);
const aviso = (parte: string) =>
  waitFor(() =>
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining(parte) }),
    ),
  );
const pesar = (cambios: Parameters<typeof sim.poner>[0]) => act(async () => sim.poner(cambios));
const diceEstado = (texto: string) =>
  waitFor(() => expect(estado()).toHaveTextContent(texto), { timeout: 5000 });
const muestra = (peso: string) =>
  waitFor(() => expect(campo().placeholder).toBe(peso), { timeout: 5000 });

async function buscar(user: ReturnType<typeof userEvent.setup>, codigo: string, nombre: string) {
  await user.click(buscador());
  await user.type(buscador(), `${codigo}{Enter}`);
  await waitFor(() => expect(resumen()).toHaveTextContent(nombre));
  await waitFor(() => expect(document.activeElement).toBe(campo()));
}

function montar(habilitada = true) {
  if (habilitada) guardarPreferencias({ datos, puerto: "simulada", prueba: huella(datos, "simulada") });
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={cliente}>
      <VentasScreen />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  activarSimulacion(true);
  sim.poner({ gramos: 0, estable: true, tara: 0, enchufada: true, ocupada: false, muda: false });
  freno = null;
  mocks.configuracion = { unificarRenglonesIngresarMismoProducto: false };
  useVentaStore.getState().clearVenta();
  useVentaStore.setState({ listaPrecios: 1 });
  useUserStore.setState({ currentBranch: { Id: 1, Nombre: "Central" } as never });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL) => {
      const url = new URL(String(entrada), "http://localhost");
      const q = url.searchParams.get("q") ?? url.searchParams.get("codigo") ?? "";
      const esProductos = url.pathname === "/api/ventas/productos";
      if (esProductos && freno) await freno;
      const data = esProductos
        ? catalogo.filter((p) => p.CodigoBarra === q || String(p.Codigo) === q)
        : [];
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("peso en vivo en la venta", () => {
  it("B1, R15 y R16: sigue a la balanza y Enter agrega el peso estable, con su marca", async () => {
    const user = montar();
    await buscar(user, "20", "Queso");
    await muestra("0,000");
    await pesar({ gramos: 200, estable: false });
    await muestra("0,200");
    await diceEstado("Pesando…");
    await pesar({ gramos: 355, estable: true });
    await muestra("0,355");
    await diceEstado("Estable");
    expect(resumen()).toHaveTextContent("Total $2.840,00");
    expect(campo().value).toBe("");
    await user.keyboard("{Enter}");
    expect(renglones()).toEqual([["Queso cremoso", 0.355, 2840]]);
    expect(items()[0].ingresadoPorBalanza).toBe(true);
    expect(screen.getAllByTitle("Ingresado desde la balanza").length).toBeGreaterThan(0);
    await waitFor(() => expect(document.activeElement).toBe(buscador()));
  });

  it("B2: con el peso en cero o moviéndose, Enter avisa y no agrega", async () => {
    const user = montar();
    await buscar(user, "20", "Queso");
    await muestra("0,000");
    await user.keyboard("{Enter}");
    await aviso("está vacía");
    await pesar({ gramos: 200, estable: false });
    await muestra("0,200");
    await user.keyboard("{Enter}");
    await aviso("moviendo");
    expect(renglones()).toEqual([]);
    expect(resumen()).toHaveTextContent("Queso");
  });

  it("B3: escribir manda sobre la balanza; el botón la retoma", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "20", "Queso");
    await muestra("0,355");
    await user.keyboard("1,5");
    expect(campo().value).toBe("1,5");
    expect(resumen()).toHaveTextContent("Total $12.000,00");
    await user.click(screen.getByRole("button", { name: "Usar la balanza" }));
    expect(campo().value).toBe("");
    await muestra("0,355");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
    await user.keyboard("2{Enter}");
    expect(renglones()).toEqual([["Queso cremoso", 2, 16000]]);
    expect(items()[0].ingresadoPorBalanza).toBeFalsy();
  });

  it("B4: sin conexión se escribe el peso, y vuelve sola", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "20", "Queso");
    await muestra("0,355");
    await pesar({ enchufada: false });
    await diceEstado("Balanza sin conexión");
    expect(screen.getByRole("button", { name: "Conectar balanza" })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await aviso("sin conexión");
    await user.keyboard("0,4{Enter}");
    expect(renglones()).toEqual([["Queso cremoso", 0.4, 3200]]);
    await buscar(user, "30", "Jamón");
    await pesar({ enchufada: true });
    await diceEstado("Estable");
    await user.keyboard("{Enter}");
    expect(renglones()[1]).toEqual(["Jamón cocido", 0.355, 3550]);
  });

  it("B6: sin la balanza habilitada no aparece nada y no se abre el puerto", async () => {
    const antes = sim.enviados.length;
    const user = montar(false);
    await pesar({ gramos: 355 });
    await buscar(user, "20", "Queso");
    expect(screen.queryByTestId("estado-balanza")).toBeNull();
    expect(campo().placeholder).toBe("");
    await user.keyboard("{Enter}");
    await aviso("Escribí el peso.");
    expect(sim.enviados.length).toBe(antes);
  });

  it("B10: no cobra el artículo siguiente con el peso del anterior", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "20", "Queso");
    await diceEstado("Estable");
    await user.keyboard("{Enter}");
    await buscar(user, "30", "Jamón");
    await diceEstado("Vaciá la balanza");
    await user.keyboard("{Enter}");
    await aviso("ya se cargó");
    expect(renglones()).toHaveLength(1);
    await pesar({ gramos: 0 });
    await muestra("0,000");
    await pesar({ gramos: 250 });
    await muestra("0,250");
    await user.keyboard("{Enter}");
    expect(renglones()[1]).toEqual(["Jamón cocido", 0.25, 2500]);
  });

  it("B11: un Enter antes de que aparezca el artículo no toma el peso", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    let soltar!: () => void;
    freno = new Promise<void>((r) => (soltar = r));
    await user.click(buscador());
    await user.type(buscador(), "20{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
    await act(() => new Promise((r) => setTimeout(r, 500)));
    await user.keyboard("{Enter}");
    await act(async () => soltar());
    await aviso("Revisá el peso");
    expect(renglones()).toEqual([]);
    await diceEstado("Estable");
    await user.keyboard("{Enter}");
    expect(renglones()).toEqual([["Queso cremoso", 0.355, 2840]]);
  });

  it("R14: un artículo por unidad no cambia con la balanza", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "10", "Gaseosa");
    expect(campo().value).toBe("1");
    expect(screen.queryByTestId("estado-balanza")).toBeNull();
    await user.keyboard("{Enter}");
    expect(renglones()).toEqual([["Gaseosa cola", 1, 1000]]);
  });

  it("R20: escanear con un peso en espera avisa y vuelve a la balanza", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "20", "Queso");
    await muestra("0,355");
    await user.keyboard("7790000000001{Enter}");
    await aviso("Falta el peso");
    expect(campo().value).toBe("");
    await muestra("0,355");
    expect(renglones()).toEqual([]);
  });

  it("R18: si no hay stock, el peso no cuenta como usado", async () => {
    const user = montar();
    await pesar({ gramos: 355 });
    await buscar(user, "40", "Aceitunas");
    await diceEstado("Estable");
    await user.keyboard("{Enter}");
    await aviso("no tiene suficiente stock");
    await diceEstado("Estable");
    expect(resumen()).toHaveTextContent("Aceitunas");
  });

  it("R21: con tara pide escribir el peso", async () => {
    const user = montar();
    await pesar({ gramos: 355, tara: 100 });
    await buscar(user, "20", "Queso");
    await diceEstado("con tara");
    await user.keyboard("{Enter}");
    await aviso("tara");
    expect(renglones()).toEqual([]);
  });
});
