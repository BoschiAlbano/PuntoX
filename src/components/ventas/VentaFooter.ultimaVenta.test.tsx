/**
 * Barra de "Última venta" de VentaFooter (SPEC-COMP-002, §5.5, R4 y R9):
 * aparece al registrar la venta con la etiqueta del comprobante, "Reimprimir"
 * y "Compartir"; no aparece en modo diferido; se va con la cruz o al cargar el
 * primer artículo de la venta siguiente; con ARCA rechazado no hay "Compartir".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const { imprimir } = vi.hoisted(() => ({ imprimir: vi.fn() }));

vi.mock("./TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock() {
    return null;
  }),
}));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("@/hooks/useCaja", () => ({ useCaja: vi.fn() }));
vi.mock("@/store/ventaStore", () => ({ useVentaStore: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => imprimir }));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useCaja } from "@/hooks/useCaja";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";
import VentaFooter from "./VentaFooter";

const TIPO_FACTURA_B = 2;
const TIPO_PRESUPUESTO = 4;
const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

const item = {
  ArticuloId: 1,
  Codigo: "A1",
  Descripcion: "Coca Cola",
  cantidad: 1,
  precio: 100,
  subtotal: 100,
};

const propsBase = {
  subtotal: 100,
  descuento: 0,
  setDescuento: vi.fn(),
  total: 100,
  items: [item],
  cliente: null as any,
  tipoComprobante: TIPO_FACTURA_B,
  handleLimpiar: vi.fn(),
};

/** fetch simulado: la venta devuelve `comprobante`; el link vigente es null. */
function simularApi(comprobante: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("/api/comprobantes/enlace")) {
      if (init?.method === "POST") {
        return { ok: true, json: async () => ({ token: TOKEN, ruta: `/c/${TOKEN}` }) };
      }
      return { ok: true, json: async () => ({ enlace: null }) };
    }
    return { ok: true, json: async () => ({ comprobante }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const ventaAutorizada = {
  id: 99,
  numero: 25,
  tipoComprobante: TIPO_FACTURA_B,
  fecha: "2026-12-01T12:00:00.000Z",
  esDiferido: false,
  arcaStatus: "AUTORIZADO",
  cae: "12345678901234",
  cbteNumero: 456,
};

function montar(props: Partial<typeof propsBase> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const ui = (p: Partial<typeof propsBase>) => (
    <QueryClientProvider client={queryClient}>
      <VentaFooter {...propsBase} {...props} {...p} />
    </QueryClientProvider>
  );
  const resultado = render(ui({}));
  return { ...resultado, repintar: (p: Partial<typeof propsBase>) => resultado.rerender(ui(p)) };
}

async function confirmarVenta() {
  fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));
  // El ticket se imprime solo a los 500 ms: es la señal de que la venta terminó
  await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1));
}

const barra = () => screen.queryByRole("status", { name: "Última venta" });

describe("VentaFooter: barra de última venta", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { tipoFormaPagoPorDefectoVenta: 1, nombreFantasia: "Almacén Don Pepe" },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
    vi.mocked(useCaja).mockReturnValue({
      cajaActual: { Id: 1 },
      abrirCaja: vi.fn(),
      isLoading: false,
    } as any);
    vi.mocked(useVentaStore).mockReturnValue({
      pagos: [{ tipoPago: 1, monto: 100 }],
      addPago: vi.fn(),
      removePago: vi.fn(),
      setPagos: vi.fn(),
    } as any);
    useUserStore.setState({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:set"],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("antes de vender no hay barra", () => {
    simularApi(ventaAutorizada);
    montar();
    expect(barra()).not.toBeInTheDocument();
  });

  it("al registrar una factura con CAE: la barra muestra la etiqueta con el número de ARCA, Reimprimir y Compartir", async () => {
    simularApi(ventaAutorizada);
    montar();

    await confirmarVenta();

    const b = await screen.findByRole("status", { name: "Última venta" });
    // Punto de venta por defecto 1 y el número con el que ARCA autorizó (no el interno, 25)
    expect(within(b).getByText("Factura B 0001-00000456")).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: /Reimprimir/ })).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: "Compartir" })).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: "Cerrar última venta" })).toBeInTheDocument();
  });

  it("sin ARCA (presupuesto): la etiqueta lleva el número interno sin punto de venta y hay Compartir", async () => {
    simularApi({
      id: 100,
      numero: 25,
      tipoComprobante: TIPO_PRESUPUESTO,
      fecha: "2026-12-01T12:00:00.000Z",
      esDiferido: false,
    });
    montar({ tipoComprobante: TIPO_PRESUPUESTO });

    await confirmarVenta();

    const b = await screen.findByRole("status", { name: "Última venta" });
    expect(within(b).getByText("Presupuesto 00000025")).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: "Compartir" })).toBeInTheDocument();
  });

  it("'Reimprimir' vuelve a imprimir el ticket", async () => {
    simularApi(ventaAutorizada);
    montar();
    await confirmarVenta();

    const b = await screen.findByRole("status", { name: "Última venta" });
    fireEvent.click(within(b).getByRole("button", { name: /Reimprimir/ }));

    // Una por la impresión automática y otra por la reimpresión
    expect(imprimir).toHaveBeenCalledTimes(2);
  });

  it("modo diferido (caja separada + factura): no aparece la barra", async () => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { tipoFormaPagoPorDefectoVenta: 1, puestoCajaSeparado: true },
      fiscal: { cuit: "30-99999999-9" },
    } as any);
    const fetchMock = simularApi({
      id: 101,
      numero: 26,
      tipoComprobante: TIPO_FACTURA_B,
      fecha: "2026-12-01T12:00:00.000Z",
      esDiferido: true,
    });
    const handleLimpiar = vi.fn();
    montar({ handleLimpiar });

    fireEvent.click(screen.getByRole("button", { name: /Registrar factura/i }));

    await waitFor(() => expect(handleLimpiar).toHaveBeenCalled());
    // La venta se registró (POST) pero no se imprime ni se muestra la barra
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true);
    expect(imprimir).not.toHaveBeenCalled();
    expect(barra()).not.toBeInTheDocument();
  });

  it("una venta en modo diferido borra la barra de la anterior, que no reaparece al salir del modo", async () => {
    const configNormal = {
      configuracion: { tipoFormaPagoPorDefectoVenta: 1 },
      fiscal: { cuit: "30-99999999-9" },
    } as any;
    const configDiferida = {
      configuracion: { tipoFormaPagoPorDefectoVenta: 1, puestoCajaSeparado: true },
      fiscal: { cuit: "30-99999999-9" },
    } as any;
    // Venta normal: deja la barra
    simularApi(ventaAutorizada);
    const handleLimpiar = vi.fn();
    const { repintar } = montar({ handleLimpiar });
    await confirmarVenta();
    await screen.findByRole("status", { name: "Última venta" });

    // Pasa a modo diferido: la barra no se muestra
    vi.mocked(useConfiguracion).mockReturnValue(configDiferida);
    repintar({});
    expect(barra()).not.toBeInTheDocument();

    // Se registra una factura diferida
    simularApi({
      id: 103,
      numero: 28,
      tipoComprobante: TIPO_FACTURA_B,
      fecha: "2026-12-01T12:00:00.000Z",
      esDiferido: true,
    });
    handleLimpiar.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Registrar factura/i }));
    await waitFor(() => expect(handleLimpiar).toHaveBeenCalled());

    // Vuelve al modo normal: la barra de la venta anterior no reaparece
    vi.mocked(useConfiguracion).mockReturnValue(configNormal);
    repintar({});
    expect(barra()).not.toBeInTheDocument();
  });

  it("con ARCA RECHAZADO: aparece la barra con la etiqueta y Reimprimir, pero sin Compartir (R4)", async () => {
    simularApi({
      id: 102,
      numero: 27,
      tipoComprobante: TIPO_FACTURA_B,
      fecha: "2026-12-01T12:00:00.000Z",
      esDiferido: false,
      arcaStatus: "RECHAZADO",
      arcaErrores: "CUIT inválido",
    });
    montar();

    await confirmarVenta();

    const b = await screen.findByRole("status", { name: "Última venta" });
    expect(within(b).getByText("Factura B 00000027")).toBeInTheDocument();
    expect(within(b).getByRole("button", { name: /Reimprimir/ })).toBeInTheDocument();
    expect(within(b).queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("sin 'ventas:set' la barra aparece pero sin Compartir (D10)", async () => {
    useUserStore.setState({ permissions: ["ventas:get"] });
    simularApi(ventaAutorizada);
    montar();

    await confirmarVenta();

    const b = await screen.findByRole("status", { name: "Última venta" });
    expect(within(b).getByRole("button", { name: /Reimprimir/ })).toBeInTheDocument();
    expect(within(b).queryByRole("button", { name: "Compartir" })).not.toBeInTheDocument();
  });

  it("la cruz cierra la barra", async () => {
    simularApi(ventaAutorizada);
    montar();
    await confirmarVenta();

    await screen.findByRole("status", { name: "Última venta" });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar última venta" }));

    expect(barra()).not.toBeInTheDocument();
  });

  it("la barra sigue al limpiar la pantalla y se va al cargar el primer artículo de la venta siguiente", async () => {
    simularApi(ventaAutorizada);
    const { repintar } = montar();
    await confirmarVenta();
    await screen.findByRole("status", { name: "Última venta" });

    // handleLimpiar vacía el carrito: la barra queda a la vista
    repintar({ items: [], subtotal: 0, total: 0 });
    expect(barra()).toBeInTheDocument();

    // Primer artículo de la venta siguiente: la barra se va
    repintar({ items: [item] });
    await waitFor(() => expect(barra()).not.toBeInTheDocument());
  });

  it("'Compartir' desde la barra: abre WhatsApp con el teléfono del cliente, su nombre y la etiqueta", async () => {
    const fetchMock = simularApi(ventaAutorizada);
    const ventana = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(ventana as any);
    montar({
      cliente: { Id: 5, Nombre: "María", Apellido: "López", Telefono: "11 5555-1234" },
    });
    await confirmarVenta();

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Compartir" }));
    await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

    await waitFor(() => expect(ventana.location.href).not.toBe(""));
    const url = ventana.location.href;
    expect(url.startsWith("https://wa.me/5491155551234?text=")).toBe(true);
    const mensaje = decodeURIComponent(url.split("?text=")[1]);
    expect(mensaje).toBe(
      `Hola María López, te compartimos tu Factura B 0001-00000456 de Almacén Don Pepe: ${window.location.origin}/c/${TOKEN}`,
    );
    // Pide el link del comprobante que acaba de registrar la venta
    const post = fetchMock.mock.calls.find(
      ([u, init]) => String(u).startsWith("/api/comprobantes/enlace") && init?.method === "POST",
    );
    expect(JSON.parse(post![1]!.body as string)).toEqual({ comprobanteId: 99 });
  });

  it("cliente sin teléfono (o Consumidor Final): wa.me/?text= y saludo sin nombre", async () => {
    simularApi(ventaAutorizada);
    const ventana = { location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(ventana as any);
    montar({ cliente: { Id: 0, Nombre: "Consumidor Final" } });
    await confirmarVenta();

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Compartir" }));
    await user.click(await screen.findByRole("menuitem", { name: "WhatsApp" }));

    await waitFor(() => expect(ventana.location.href).not.toBe(""));
    expect(ventana.location.href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(ventana.location.href.split("?text=")[1])).toMatch(
      /^Hola, te compartimos tu Factura B 0001-00000456/,
    );
  });
});
