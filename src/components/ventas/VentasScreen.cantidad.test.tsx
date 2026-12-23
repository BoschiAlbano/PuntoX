/**
 * SPEC-VENT-002 (T06): el flujo del campo Cantidad / Peso en la pantalla de venta.
 * Buscador, campo, grilla, pie y store reales; la API y la cámara, simuladas.
 * Un test por criterio de aceptación (A1 a A16).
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

function producto(
  Id: number,
  Codigo: number,
  Descripcion: string,
  precio: number,
  datos: Record<string, unknown> = {},
) {
  return {
    Id,
    Codigo,
    CodigoBarra: `779000000${String(Id).padStart(4, "0")}`,
    Descripcion,
    TipoVenta: "UNIDAD",
    DescuentaStock: false,
    PermiteStockNegativo: false,
    ActivarLimiteVenta: false,
    PrecioCosto: precio,
    Iva: { Id: 1, Porcentaje: 21, Descripcion: "21%" },
    PreciosLista: [{ ListaPrecioId: 1, PorcentajeGanancia: 0, PrecioFinal: precio }],
    ...datos,
  };
}

const gaseosa = producto(1, 2, "Gaseosa cola", 1000);
const galletas = producto(2, 20, "Galletas dulces", 500);
const alfajor = producto(3, 30, "Alfajor triple", 300);
const queso = producto(4, 123, "Queso cremoso", 8500, { TipoVenta: "PESO" });
const yerba = producto(5, 50, "Yerba suave", 2000, {
  DescuentaStock: true,
  Stock: 2,
  Disponible: 2,
});
const catalogo = [gaseosa, galletas, alfajor, queso, yerba];

/** Por código de barras, código interno, PLU o parte del nombre. */
const encontrar = (q: string) =>
  catalogo.filter(
    (p) =>
      p.CodigoBarra === q ||
      (/^\d+$/.test(q) && p.Codigo === Number(q)) ||
      (!/^\d+$/.test(q) && p.Descripcion.toLowerCase().includes(q.toLowerCase())),
  );

/** Respuestas demoradas: término → promesa que la frena. */
let frenos: Record<string, Promise<void>> = {};
function demorar(termino: string) {
  let soltar!: () => void;
  frenos[termino] = new Promise<void>((r) => (soltar = r));
  return () => act(async () => soltar());
}

/** EAN-13 de balanza: prefijo 20, PLU, valor y verificador. */
function etiqueta(plu: number, valor: number): string {
  const base = `20${String(plu).padStart(5, "0")}${String(valor).padStart(5, "0")}`;
  const suma = base.split("").reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return `${base}${(10 - (suma % 10)) % 10}`;
}

const buscador = () => document.getElementById("product-search-input") as HTMLInputElement;
const campo = () => document.getElementById("product-quantity-input") as HTMLInputElement;
const renglones = () =>
  useVentaStore
    .getState()
    .items.map((i) => [i.Descripcion, i.cantidad, i.subtotal] as const);
const resumen = () => screen.queryByTestId("articulo-en-espera");
const conFoco = (el: () => HTMLElement) =>
  waitFor(() => expect(document.activeElement).toBe(el()));
const enEspera = async (nombre: string) => {
  await waitFor(() => expect(resumen()).toHaveTextContent(nombre));
  await conFoco(campo);
};
const aviso = (parte: string) =>
  waitFor(() =>
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining(parte) }),
    ),
  );
const pedidosDeVenta = () =>
  vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/comprobantes");

async function montar() {
  const user = userEvent.setup();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <VentasScreen />
    </QueryClientProvider>,
  );
  await conFoco(buscador);
  /** Escribe donde esté el foco. */
  const teclear = (texto: string) => user.keyboard(texto);
  return { user, teclear };
}

describe("VentasScreen: campo Cantidad / Peso", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frenos = {};
    mocks.escanear = null;
    mocks.configuracion = {
      tipoFormaPagoPorDefectoVenta: 1,
      activarBascula: true,
      codigoBascula: "20",
      etiquetaPorPeso: true,
      precioDecimales: 0,
    };
    localStorage.clear();
    useVentaStore.getState().clearVenta();
    useVentaStore.setState({ listaPrecios: 1 });
    useUserStore.setState({
      currentBranch: { Id: "3", Nombre: "Centro", EsPrincipal: true, esDefault: true },
    });
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        let body: unknown = {};
        if (url.startsWith("/api/ventas/productos")) {
          const q = new URL(url, "http://x").searchParams.get("q") ?? "";
          await frenos[q];
          body = { data: encontrar(q), meta: {} };
        } else if (url === "/api/listas-precios") {
          body = { data: [{ Id: 1, Nombre: "General", PorDefecto: true }] };
        }
        return { ok: true, status: 200, json: async () => body };
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("A1: un UNIDAD con Enter, Enter entra 1, limpia y vuelve al buscador", async () => {
    const { teclear } = await montar();
    await teclear(`${gaseosa.CodigoBarra}{Enter}`);
    await enEspera("Gaseosa cola");
    expect(renglones()).toEqual([]);
    expect(campo().value).toBe("1");

    await teclear("{Enter}");
    expect(renglones()).toEqual([["Gaseosa cola", 1, 1000]]);
    await conFoco(buscador);
    expect(buscador().value).toBe("");
    expect(campo().value).toBe("");
    expect(resumen()).toBeNull();
  });

  it("A2: escribir 3 reemplaza el 1 y entran 3 unidades", async () => {
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear("3{Enter}");
    expect(renglones()).toEqual([["Gaseosa cola", 3, 3000]]);
    await conFoco(buscador);
  });

  it.each(["0,355", "0.355"])(
    "A3: %s kg entran con el subtotal en centavos, también en la grilla",
    async (peso) => {
      const { teclear } = await montar();
      await teclear("123{Enter}");
      await enEspera("Queso cremoso");
      expect(campo().value).toBe("");
      await teclear(`${peso}{Enter}`);
      expect(renglones()).toEqual([["Queso cremoso", 0.355, 3017.5]]);
      expect(screen.getAllByText("$3.017,50").length).toBeGreaterThan(0);
    },
  );

  it("A4: 1,5 en un UNIDAD no se agrega y dice por qué", async () => {
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear("1,5{Enter}");
    await aviso("número entero");
    expect(renglones()).toEqual([]);
    expect(resumen()).toHaveTextContent("Gaseosa cola");
  });

  it.each([
    ["0", "mayor a 0"],
    ["", "Escribí el peso"],
    ["0,3555", "hasta 3 decimales"],
  ])("A4: '%s' en un PESO no se agrega y dice por qué", async (texto, motivo) => {
    const { teclear } = await montar();
    await teclear("123{Enter}");
    await enEspera("Queso cremoso");
    await teclear(`${texto}{Enter}`);
    await aviso(motivo);
    expect(renglones()).toEqual([]);
    expect(resumen()).toHaveTextContent("Queso cremoso");
  });

  it("A5: un resultado elegido con flechas pasa por el campo", async () => {
    const { teclear } = await montar();
    await teclear("ga{Enter}"); // Gaseosa y Galletas
    await screen.findByText("Volver al carrito");
    await conFoco(buscador);
    await teclear("{ArrowDown}{Enter}");
    await enEspera("Galletas dulces");
    expect(screen.queryByText("Volver al carrito")).toBeNull();
    expect(renglones()).toEqual([]);
    await teclear("{Enter}");
    expect(renglones()).toEqual([["Galletas dulces", 1, 500]]);
  });

  it("A5: un resultado elegido con clic pasa por el campo", async () => {
    const { user, teclear } = await montar();
    await teclear("ga{Enter}");
    await screen.findByText("Volver al carrito");
    await user.click(screen.getByRole("button", { name: /Gaseosa cola/ }));
    await enEspera("Gaseosa cola");
    expect(screen.queryByText("Volver al carrito")).toBeNull();
    expect(renglones()).toEqual([]);
    await teclear("2{Enter}");
    expect(renglones()).toEqual([["Gaseosa cola", 2, 2000]]);
  });

  it("A6: código*precio conserva el precio especial", async () => {
    const { teclear } = await montar();
    await teclear("2*350{Enter}");
    await enEspera("Gaseosa cola");
    expect(resumen()).toHaveTextContent("$350,00");
    await teclear("4{Enter}");
    expect(renglones()).toEqual([["Gaseosa cola", 4, 1400]]);
  });

  it("A7: tres códigos escaneados sin esperar las respuestas quedan los tres", async () => {
    const soltar = demorar(gaseosa.CodigoBarra);
    const { teclear } = await montar();
    await teclear(`${gaseosa.CodigoBarra}{Enter}`);
    await conFoco(campo);
    await teclear(`${galletas.CodigoBarra}{Enter}${alfajor.CodigoBarra}{Enter}`);
    expect(renglones()).toEqual([]);

    await soltar();
    await enEspera("Alfajor triple");
    await teclear("{Enter}");
    expect(renglones().map(([n, c]) => [n, c])).toEqual([
      ["Gaseosa cola", 1],
      ["Galletas dulces", 1],
      ["Alfajor triple", 1],
    ]);
    await conFoco(buscador);
  });

  it("A8: escanear con un PESO en espera avisa que falta el peso", async () => {
    const { teclear } = await montar();
    await teclear("123{Enter}");
    await enEspera("Queso cremoso");
    await teclear(`${gaseosa.CodigoBarra}{Enter}`);
    await aviso('Falta el peso de "Queso cremoso"');
    expect(renglones()).toEqual([]);
    expect(resumen()).toHaveTextContent("Queso cremoso");
    expect(campo().value).toBe("");
  });

  it("A9: una etiqueta con peso entra directo con ese peso", async () => {
    const { teclear } = await montar();
    await teclear(`${etiqueta(123, 355)}{Enter}`);
    await waitFor(() => expect(renglones()).toEqual([["Queso cremoso", 0.355, 3017.5]]));
    expect(useVentaStore.getState().items[0].ingresadoPorBalanza).toBe(true);
    expect(resumen()).toBeNull();
    await conFoco(buscador);
  });

  it("A10: sin stock suficiente sigue en espera y se puede corregir", async () => {
    const { teclear } = await montar();
    await teclear("50{Enter}");
    await enEspera("Yerba suave");
    await teclear("5{Enter}");
    await aviso("no tiene suficiente stock");
    expect(renglones()).toEqual([]);
    expect(resumen()).toHaveTextContent("Yerba suave");
    await conFoco(campo);

    // La cantidad quedó seleccionada: se pisa al escribir
    await teclear("2{Enter}");
    expect(renglones()).toEqual([["Yerba suave", 2, 4000]]);
  });

  it("A11: Esc descarta sin abrir 'Cancelar venta' y F10 no cobra", async () => {
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear("{Enter}");
    await teclear("20{Enter}");
    await enEspera("Galletas dulces");
    act(() => useVentaStore.getState().setPagos([{ tipoPago: 1, monto: 1000 }]));

    await teclear("{F10}");
    await aviso("antes de cobrar");

    await teclear("{Escape}");
    expect(resumen()).toBeNull();
    expect(screen.queryByText("Cancelar Venta")).toBeNull();
    await conFoco(buscador);
    expect(pedidosDeVenta()).toHaveLength(0);
    expect(renglones()).toHaveLength(1);
  });

  it("A11: con un artículo en espera, F10 desde el buscador y el botón tampoco cobran", async () => {
    const { user, teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear("{Enter}");
    await teclear("20{Enter}");
    await enEspera("Galletas dulces");
    act(() => useVentaStore.getState().setPagos([{ tipoPago: 1, monto: 1000 }]));

    await user.click(buscador());
    await teclear("{F10}");
    await aviso("antes de cobrar");

    mocks.addToast.mockClear();
    await user.click(screen.getByRole("button", { name: /Confirmar venta/i }));
    await aviso("antes de cobrar");
    expect(pedidosDeVenta()).toHaveLength(0);
  });

  it("A12: con la búsqueda demorada, código Enter 3 Enter agrega 3", async () => {
    const soltar = demorar("2");
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await conFoco(campo);
    await teclear("3{Enter}");
    expect(renglones()).toEqual([]);

    await soltar();
    await waitFor(() => expect(renglones()).toEqual([["Gaseosa cola", 3, 3000]]));
    await conFoco(buscador);
  });

  it("A13: 0,1 kg más 0,2 kg del mismo artículo da 0,3 kg", async () => {
    const { teclear } = await montar();
    for (const peso of ["0,1", "0,2"]) {
      await teclear("123{Enter}");
      await enEspera("Queso cremoso");
      await teclear(`${peso}{Enter}`);
      await conFoco(buscador);
    }
    expect(renglones()).toEqual([["Queso cremoso", 0.3, 2550]]);
  });

  it("A14: una etiqueta con precio entra directo con la misma cantidad", async () => {
    mocks.configuracion.etiquetaPorPeso = false;
    const { teclear } = await montar();
    await teclear(`${etiqueta(123, 3017)}{Enter}`);
    await waitFor(() => expect(renglones()).toEqual([["Queso cremoso", 0.355, 3017.5]]));
    expect(resumen()).toBeNull();
  });

  it("A14: en un UNIDAD la etiqueta sigue dando las unidades", async () => {
    const { teclear } = await montar();
    await teclear(`${etiqueta(2, 3)}{Enter}`);
    await waitFor(() => expect(renglones()).toEqual([["Gaseosa cola", 3, 3000]]));
    expect(resumen()).toBeNull();
    await conFoco(buscador);
  });

  it("A15: con la báscula desactivada avisa y no agrega", async () => {
    mocks.configuracion.activarBascula = false;
    const { teclear } = await montar();
    await teclear(`${etiqueta(123, 355)}{Enter}`);
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Báscula desactivada" }),
      ),
    );
    expect(renglones()).toEqual([]);
    expect(resumen()).toBeNull();
    await conFoco(buscador);
  });

  it("A16: una etiqueta con un UNIDAD en espera agrega los dos", async () => {
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear(`${etiqueta(123, 355)}{Enter}`);
    await waitFor(() =>
      expect(renglones()).toEqual([
        ["Gaseosa cola", 1, 1000],
        ["Queso cremoso", 0.355, 3017.5],
      ]),
    );
    expect(resumen()).toBeNull();
    await conFoco(buscador);
  });

  it("R11: buscar otro desde el buscador reemplaza al que esperaba y avisa", async () => {
    const { user, teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await user.click(buscador());
    await teclear("20{Enter}");
    await enEspera("Galletas dulces");
    await aviso('Se descartó "Gaseosa cola"');
    expect(renglones()).toEqual([]);
  });

  it("R8: cambiar de sucursal descarta el artículo en espera", async () => {
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    act(() =>
      useUserStore.setState({
        currentBranch: { Id: "4", Nombre: "Norte", EsPrincipal: false, esDefault: false },
      }),
    );
    await waitFor(() => expect(resumen()).toBeNull());
    await conFoco(buscador);
  });

  it("R8: cancelar la venta descarta el artículo en espera", async () => {
    const { user, teclear } = await montar();
    await teclear("2{Enter}");
    await enEspera("Gaseosa cola");
    await teclear("{Enter}");
    await teclear("20{Enter}");
    await enEspera("Galletas dulces");
    // Esc fuera del campo abre "Cancelar venta"
    await user.click(buscador());
    await teclear("{Escape}");
    await user.click(await screen.findByRole("button", { name: /Sí, Cancelar/i }));
    await waitFor(() => expect(resumen()).toBeNull());
    expect(renglones()).toEqual([]);
  });

  it("descartado con la búsqueda en curso, la respuesta no se usa", async () => {
    const soltar = demorar("2");
    const { teclear } = await montar();
    await teclear("2{Enter}");
    await conFoco(campo);
    await teclear("{Escape}");
    await soltar();
    expect(resumen()).toBeNull();
    expect(renglones()).toEqual([]);
    // El siguiente artículo entra como siempre
    await teclear("20{Enter}");
    await enEspera("Galletas dulces");
  });

  it("una etiqueta descartada con la búsqueda en curso no entra", async () => {
    const soltar = demorar("00123");
    const { teclear } = await montar();
    await teclear(`${etiqueta(123, 355)}{Enter}`);
    await conFoco(campo);
    await teclear("{Escape}");
    await soltar();
    expect(renglones()).toEqual([]);
    // La misma etiqueta, sin descartarla, entra
    await conFoco(buscador);
    await teclear(`${etiqueta(123, 355)}{Enter}`);
    await waitFor(() => expect(renglones()).toEqual([["Queso cremoso", 0.355, 3017.5]]));
  });

  describe("cámara", () => {
    async function abrirCamara() {
      const pantalla = await montar();
      await pantalla.user.click(screen.getByTitle("Escanear con cámara"));
      await waitFor(() => expect(mocks.escanear).not.toBeNull());
      return pantalla;
    }

    it("un UNIDAD entra directo con 1 y la cámara sigue abierta", async () => {
      await abrirCamara();
      await act(async () => mocks.escanear!(gaseosa.CodigoBarra));
      await waitFor(() => expect(renglones()).toEqual([["Gaseosa cola", 1, 1000]]));
      expect(resumen()).toBeNull();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(document.activeElement).not.toBe(campo());
    });

    it("un PESO cierra la cámara y el foco queda en el campo de peso", async () => {
      const { teclear } = await abrirCamara();
      await act(async () => mocks.escanear!(queso.CodigoBarra));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), {
        timeout: 3000,
      });
      // Después de que el modal terminó de cerrarse y de mover el foco
      await act(async () => new Promise((r) => setTimeout(r, 600)));
      expect(resumen()).toHaveTextContent("Queso cremoso");
      expect(document.activeElement).toBe(campo());
      await teclear("0,5{Enter}");
      expect(renglones()).toEqual([["Queso cremoso", 0.5, 4250]]);
    });
  });
});
