/**
 * VentasScreen en modo pedido (SPEC-PROV-006, PD6 y D19): carga del pedido, franja,
 * "pedido: N" y "Agregado", cliente fijo, sucursal distinta, forma de pago, envío
 * de `pedidoB2BId` y vuelta. Usa el store real y la grilla y el pie reales.
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  addToast: vi.fn(),
  producto: {} as any,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace, prefetch: vi.fn() }),
  usePathname: () => "/ventas",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast: mocks.addToast };
});
// Objetos estables: el pie los usa como dependencia de efectos
vi.mock("@/hooks/useConfiguracion", () => {
  const resultado = { configuracion: { tipoFormaPagoPorDefectoVenta: 1 }, fiscal: null };
  return { useConfiguracion: () => resultado };
});
vi.mock("@/hooks/useCaja", () => {
  const resultado = { cajaActual: { Id: 1 }, abrirCaja: vi.fn(), isLoading: false };
  return { useCaja: () => resultado };
});
// Imprimir "termina" enseguida: el pie vuelve al terminar de imprimir
vi.mock("react-to-print", () => ({
  useReactToPrint: (opciones: any) => () => opciones.onAfterPrint?.(),
}));
vi.mock("./TicketImpresion", () => ({
  TicketImpresion: React.forwardRef<HTMLDivElement, any>(function TicketMock() {
    return null;
  }),
}));
vi.mock("./ProductSearch", () => ({
  default: ({ onProductSelect }: any) => (
    <button type="button" onClick={() =>
        onProductSelect(mocks.producto, 1, undefined, undefined, undefined, "busqueda")
      }>
      elegir-producto
    </button>
  ),
}));
vi.mock("./ClienteSearch", () => ({
  default: () => <div data-testid="cliente-search" />,
}));
vi.mock("./ComprobanteSelector", () => ({ default: () => null }));

import VentasScreen from "./VentasScreen";
import { useVentaStore } from "@/store/ventaStore";
import { useUserStore } from "@/store/useUserStore";

const cocaApi = {
  Id: 11,
  Codigo: 101,
  CodigoBarra: "1",
  Descripcion: "Coca-Cola 2,25L",
  DescuentaStock: true,
  PermiteStockNegativo: false,
  Stock: 10,
  CantidadReservada: 5,
  Disponible: 5,
  Iva: { Id: 1, Porcentaje: 21, Descripcion: "21%" },
  PreciosLista: [],
};
const spriteApi = { ...cocaApi, Id: 12, Codigo: 102, Descripcion: "Sprite 2,25L", Disponible: 8, CantidadReservada: 0 };

function datosPedido(extra: Record<string, any> = {}) {
  return {
    pedido: {
      id: 7,
      numero: 7,
      numeroTexto: "PED-000007",
      estado: "PENDIENTE",
      facturable: true,
      condicionPago: "CTA_CTE",
      formaEntrega: "RETIRO",
      origen: "MARKETPLACE",
      total: 6600,
      ...extra.pedido,
    },
    cliente: {
      id: 40,
      nombre: "Almacén Don Pepe",
      listaPrecio: { id: 2, nombre: "Mayorista" },
      activarCtaCte: true,
      diasPlazoPago: 30,
      ...extra.cliente,
    },
    deposito: { id: 3, nombre: "Depósito Central" },
    tienda: { tenantId: 9, nombre: "Almacén Don Pepe" },
    renglones: [
      { articuloId: 11, codigo: 101, descripcion: "Coca-Cola 2,25L", unidad: "Caja", cantidadPedida: 5, cantidadReservada: 5, precioUnitario: 1000, subtotal: 5000, descuentaStock: true },
      { articuloId: 12, codigo: 102, descripcion: "Sprite 2,25L", unidad: "Caja", cantidadPedida: 2, cantidadReservada: 2, precioUnitario: 800, subtotal: 1600, descuentaStock: true },
    ],
  };
}

interface Opciones {
  datos?: any;
  datosStatus?: number;
  venta?: { ok: boolean; json: any };
}

let llamadas: Array<{ url: string; init?: RequestInit }> = [];

function stubFetch({ datos = datosPedido(), datosStatus = 200, venta }: Opciones = {}) {
  llamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      llamadas.push({ url, init });
      const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });
      if (url.includes("paraVenta=true")) {
        return { ok: datosStatus === 200, status: datosStatus, json: async () => datos };
      }
      if (url.startsWith("/api/ventas/productos")) {
        return json({ data: url.includes("q=102") ? [spriteApi] : [cocaApi], meta: {} });
      }
      if (url.startsWith("/api/ventas/clientes")) {
        return json([{ id: 40, nombre: "Almacén Don Pepe", activarCtaCte: true, condicionIvaId: 1, ListaPrecioId: 2, saldoActual: 0 }]);
      }
      if (url === "/api/listas-precios") return json({ data: [] });
      if (url === "/api/comprobantes") {
        return venta
          ? { ok: venta.ok, status: venta.ok ? 200 : 409, json: async () => venta.json }
          : json({ comprobante: { id: 1, numero: 5, fecha: "2026-12-16T12:00:00Z", esDiferido: false, tipoComprobante: 2 }, pedidoB2B: { id: 7, numeroTexto: "PED-000007" } });
      }
      return json({});
    }),
  );
}

function montar(props: { pedidoId?: number | null; desde?: "caja" | "pedido" } = { pedidoId: 7 }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <VentasScreen {...props} />
    </QueryClientProvider>,
  );
}

/** Elige el artículo y confirma la cantidad en el campo (SPEC-VENT-002, R1). */
function agregarProducto() {
  fireEvent.click(screen.getByText("elegir-producto"));
  fireEvent.keyDown(document.getElementById("product-quantity-input")!, { key: "Enter" });
}

const sucursal = (id: string) =>
  useUserStore.setState({
    currentBranch: { Id: id, Nombre: "Sucursal", EsPrincipal: true, esDefault: true },
  });

describe("VentasScreen en modo pedido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useVentaStore.getState().clearVenta();
    sucursal("3");
    stubFetch();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("carga el pedido: franja, cliente fijo, 'pedido: N' y forma de pago en cuenta corriente", async () => {
    montar();

    const franja = await screen.findByTestId("franja-pedido");
    expect(franja).toHaveTextContent(
      "Facturando el pedido PED-000007 de Almacén Don Pepe · Cuenta corriente",
    );
    expect(screen.getByRole("button", { name: /Salir del pedido/i })).toBeInTheDocument();
    expect(screen.getAllByText("pedido: 5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("pedido: 2").length).toBeGreaterThan(0);
    expect(screen.queryByText("Agregado")).not.toBeInTheDocument();

    // Cliente fijo: sin buscador, con el nombre del pedido
    expect(screen.queryByTestId("cliente-search")).not.toBeInTheDocument();
    expect(screen.getByTestId("cliente-del-pedido")).toHaveTextContent("Almacén Don Pepe");

    const estado = useVentaStore.getState();
    expect(estado.items).toHaveLength(2);
    expect(estado.items[0]).toMatchObject({ cantidad: 5, precio: 1000, ArticuloId: 11 });
    expect(estado.cliente).toMatchObject({ Id: 40, CondicionIvaId: 1, ListaPrecioId: 2 });
    expect(estado.listaPrecios).toBe(2);
    // El disponible suma lo que el propio pedido tiene reservado
    expect((estado.items[0] as any).Disponible).toBe(10);
    await waitFor(() =>
      expect(useVentaStore.getState().pagos).toEqual([{ tipoPago: 4, monto: 6600 }]),
    );
    expect(screen.queryByTestId("aviso-condicion-pedido")).not.toBeInTheDocument();
  });

  it("desde la caja pide los datos a caja/pedidos-para-facturar", async () => {
    montar({ pedidoId: 7, desde: "caja" });
    await screen.findByTestId("franja-pedido");

    expect(llamadas.some((l) => l.url === "/api/caja/pedidos-para-facturar?Id=7&paraVenta=true")).toBe(true);
    expect(useVentaStore.getState().pedido?.desde).toBe("caja");
  });

  it("desde el detalle pide los datos al portal del proveedor", async () => {
    montar();
    await screen.findByTestId("franja-pedido");

    expect(llamadas.some((l) => l.url === "/api/portal-proveedor/pedidos?Id=7&paraVenta=true")).toBe(true);
  });

  it("un artículo que no estaba en el pedido queda marcado 'Agregado'", async () => {
    montar();
    await screen.findByTestId("franja-pedido");

    mocks.producto = { ...cocaApi, Id: 13, Codigo: 103, Descripcion: "Fanta 2,25L", DescuentaStock: false, Disponible: 20, Stock: 20, CantidadReservada: 0 };
    agregarProducto();

    await waitFor(() => expect(screen.getAllByText("Agregado").length).toBeGreaterThan(0));
    expect(useVentaStore.getState().items).toHaveLength(3);
  });

  it("subir un artículo del pedido usa lo reservado: 8 con 5 disponibles y 5 reservadas", async () => {
    montar();
    await screen.findByTestId("franja-pedido");

    mocks.producto = cocaApi;
    agregarProducto();

    // 5 pedidas + 1 = 6, entra porque el disponible es 5 + 5 reservadas
    await waitFor(() => expect(useVentaStore.getState().items[0].cantidad).toBe(6));
    expect(mocks.addToast).not.toHaveBeenCalled();
  });

  it("'Salir del pedido' vacía el carrito y vuelve a /ventas", async () => {
    montar();
    fireEvent.click(await screen.findByRole("button", { name: /Salir del pedido/i }));

    const estado = useVentaStore.getState();
    expect(estado.pedido).toBeNull();
    expect(estado.items).toHaveLength(0);
    expect(mocks.replace).toHaveBeenCalledWith("/ventas");
  });

  it("con otra sucursal muestra el aviso y no deja cobrar", async () => {
    sucursal("9");
    montar();

    expect(
      await screen.findByText(/Este pedido se factura desde Depósito Central\. Cambiá de sucursal/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar venta/i })).toBeDisabled();
  });

  it("en la sucursal del depósito deja cobrar", async () => {
    montar();
    await screen.findByTestId("franja-pedido");

    expect(screen.queryByText(/Cambiá de sucursal/)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Confirmar venta/i })).toBeEnabled(),
    );
  });

  it("si se cambia la forma de pago avisa la condición del pedido y deja seguir", async () => {
    montar();
    await screen.findByTestId("franja-pedido");
    await waitFor(() => expect(useVentaStore.getState().pagos).toHaveLength(1));

    act(() => useVentaStore.getState().setPagos([{ tipoPago: 1, monto: 6600 }]));

    expect(await screen.findByTestId("aviso-condicion-pedido")).toHaveTextContent(
      "La condición del pedido es Cuenta corriente",
    );
    expect(screen.getByRole("button", { name: /Confirmar venta/i })).toBeEnabled();
  });

  it("contra entrega precarga cuenta corriente aunque el cliente no la tenga activa", async () => {
    stubFetch({
      datos: datosPedido({ pedido: { condicionPago: "CONTRA_ENTREGA" }, cliente: { activarCtaCte: false } }),
    });
    montar();

    expect(await screen.findByTestId("franja-pedido")).toHaveTextContent("Contra entrega");
    await waitFor(() =>
      expect(useVentaStore.getState().pagos).toEqual([{ tipoPago: 4, monto: 6600 }]),
    );
    expect(screen.getByText("Cta. Cte.")).toBeInTheDocument();
  });

  it("pago anticipado no precarga nada y avisa si se elige cuenta corriente", async () => {
    stubFetch({ datos: datosPedido({ pedido: { condicionPago: "ANTICIPADO" } }) });
    montar();

    expect(await screen.findByTestId("franja-pedido")).toHaveTextContent("Pago anticipado");
    expect(useVentaStore.getState().pagos).toEqual([]);

    act(() => useVentaStore.getState().setPagos([{ tipoPago: 4, monto: 6600 }]));
    expect(await screen.findByTestId("aviso-condicion-pedido")).toHaveTextContent(
      "La condición del pedido es Pago anticipado",
    );
  });

  it("al confirmar manda pedidoB2BId, limpia el pedido y vuelve al detalle", async () => {
    montar();
    await waitFor(() => expect(useVentaStore.getState().pagos).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/portal-proveedor/pedidos/7"));

    const venta = llamadas.find((l) => l.url === "/api/comprobantes");
    const cuerpo = JSON.parse(String(venta?.init?.body));
    expect(cuerpo.pedidoB2BId).toBe(7);
    expect(cuerpo.clienteId).toBe(40);
    expect(cuerpo.formasPago).toEqual([{ tipoPago: 4, monto: 6600 }]);
    expect(cuerpo.detalles).toHaveLength(2);
    expect(useVentaStore.getState().pedido).toBeNull();
    expect(useVentaStore.getState().items).toHaveLength(0);
  });

  it("dos renglones del mismo artículo: cada uno con su cantidad y su precio, y el id real a la API (SPEC-PROV-013)", async () => {
    const datos = datosPedido({ pedido: { total: 10_000 } });
    const [coca] = datos.renglones;
    stubFetch({
      datos: {
        ...datos,
        renglones: [
          { ...coca, cantidadPedida: 3, cantidadReservada: 3, precioUnitario: 800, subtotal: 2400, promocion: { nombre: "Verano" } },
          { ...coca, cantidadPedida: 2, cantidadReservada: 2, precioUnitario: 1000, subtotal: 2000 },
        ],
      },
    });
    montar();
    await waitFor(() => expect(useVentaStore.getState().pagos).toHaveLength(1));

    // Bajar el de la promoción no toca el otro
    fireEvent.click(screen.getAllByLabelText("Reducir cantidad")[0]);
    await waitFor(() => expect(useVentaStore.getState().items.map((i) => i.cantidad)).toEqual([2, 2]));

    await waitFor(() => expect(screen.getByRole("button", { name: /Confirmar venta/i })).toBeEnabled());
    act(() => useVentaStore.getState().setPagos([{ tipoPago: 4, monto: 3600 }]));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());

    const venta = llamadas.find((l) => l.url === "/api/comprobantes");
    expect(JSON.parse(String(venta?.init?.body)).detalles).toMatchObject([
      { articuloId: 11, cantidad: 2, precio: 800, subtotal: 1600 },
      { articuloId: 11, cantidad: 2, precio: 1000, subtotal: 2000 },
    ]);
  });

  describe("un pedido ya entregado en el momento (SPEC-CALLE-002 PQ3)", () => {
    const entregado = (cobrado = 2000) => {
      const datos: any = datosPedido({
        pedido: { condicionPago: "ANTICIPADO", entregado: { fecha: "2026-12-29T13:00:00.000Z", cobrado } },
        cliente: { activarCtaCte: false },
      });
      datos.renglones[0].cantidadEntregada = 3;
      datos.renglones[1].cantidadEntregada = 2;
      return datos;
    };

    it("se ve bloqueado, con lo entregado, y explica por qué", async () => {
      stubFetch({ datos: entregado() });
      montar();
      const franja = await screen.findByTestId("franja-pedido");
      expect(franja).toHaveTextContent(/Ya está entregado:.*sin cambiar artículos, cantidades ni precios/);

      expect(useVentaStore.getState().items.map((i) => i.cantidad)).toEqual([3, 2]);
      for (const nombre of [/Aumentar cantidad/, /Reducir cantidad/, /Agregar pago/]) {
        expect(screen.queryByRole("button", { name: nombre })).toBeNull();
      }
      expect(screen.queryByText("elegir-producto")).toBeNull();
      for (const boton of screen.queryAllByRole("button", { name: /^Eliminar/ })) expect(boton).toBeDisabled();
      for (const campo of screen.queryAllByRole("spinbutton")) expect(campo).toBeDisabled();
      for (const casilla of screen.queryAllByRole("checkbox")) expect(casilla).toBeDisabled();
    });

    it("va entero a cuenta corriente aunque sea anticipado y el cliente no la tenga activa", async () => {
      stubFetch({ datos: entregado() });
      montar({ pedidoId: 7, desde: "caja" });
      const pago = await screen.findByTestId("pago-pedido-entregado");
      expect(pago).toHaveTextContent(/ya cobró \$2\.000,00: se descuenta solo/);
      await waitFor(() =>
        expect(useVentaStore.getState().pagos).toEqual([{ tipoPago: 4, monto: 4600 }]),
      );
      expect(screen.queryByTestId("aviso-condicion-pedido")).toBeNull();

      const confirmar = screen.getByRole("button", { name: "Confirmar venta" });
      await waitFor(() => expect(confirmar).toBeEnabled());
      fireEvent.click(confirmar);
      await waitFor(() => expect(llamadas.some((l) => l.url === "/api/comprobantes")).toBe(true));
      const cuerpo = JSON.parse(String(llamadas.find((l) => l.url === "/api/comprobantes")!.init!.body));
      expect(cuerpo.pedidoB2BId).toBe(7);
      expect(cuerpo.detalles.map((d: any) => [d.articuloId, d.cantidad, d.precio, d.subtotal])).toEqual([
        [11, 3, 1000, 3000],
        [12, 2, 800, 1600],
      ]);
      await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    });

    it("si no cobró nada, dice que queda como deuda", async () => {
      stubFetch({ datos: entregado(0) });
      montar();
      expect(await screen.findByTestId("pago-pedido-entregado")).toHaveTextContent("queda como deuda");
    });
  });

  it("si vino de la caja vuelve a Caja › Cobros", async () => {
    montar({ pedidoId: 7, desde: "caja" });
    await waitFor(() => expect(useVentaStore.getState().pagos).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/caja/cobros?tab=pedidos"));
  });

  it("muestra el error del servidor (409 ya facturado) y se queda en el pedido", async () => {
    stubFetch({ venta: { ok: false, json: { message: "Este pedido ya fue facturado" } } });
    montar();
    await waitFor(() => expect(useVentaStore.getState().pagos).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar venta/i }));

    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Este pedido ya fue facturado", color: "danger" }),
      ),
    );
    expect(mocks.push).not.toHaveBeenCalled();
    expect(useVentaStore.getState().pedido?.id).toBe(7);
  });

  it("si el pedido no se puede cargar muestra el error y 'Ir al POS'", async () => {
    stubFetch({ datosStatus: 404, datos: { message: "Pedido no encontrado" } });
    montar();

    expect(await screen.findByText("Pedido no encontrado")).toBeInTheDocument();
    expect(useVentaStore.getState().pedido).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ir al POS/i }));
    expect(mocks.replace).toHaveBeenCalledWith("/ventas");
  });

  it("un pedido ya facturado no se carga", async () => {
    stubFetch({ datos: datosPedido({ pedido: { facturable: false, estado: "FACTURADO" } }) });
    montar();

    expect(await screen.findByText("Este pedido ya fue facturado")).toBeInTheDocument();
    expect(useVentaStore.getState().pedido).toBeNull();
  });

  it("con un carrito en curso pide confirmar antes de pisarlo", async () => {
    useVentaStore.setState({
      items: [{ Id: 99, ArticuloId: 99, Codigo: 99, Descripcion: "Algo", cantidad: 1, precio: 10, subtotal: 10 } as any],
    });
    montar();

    expect(await screen.findByText("Ya hay una venta en curso")).toBeInTheDocument();
    // Todavía no se pisó nada
    expect(useVentaStore.getState().items[0].Id).toBe(99);

    fireEvent.click(screen.getByRole("button", { name: /Reemplazar el carrito/i }));

    await screen.findByTestId("franja-pedido");
    expect(useVentaStore.getState().items.map((i) => i.Id)).toEqual([11, 12]);
  });

  it("si no se confirma el reemplazo, queda el carrito y vuelve a /ventas", async () => {
    useVentaStore.setState({
      items: [{ Id: 99, ArticuloId: 99, Codigo: 99, Descripcion: "Algo", cantidad: 1, precio: 10, subtotal: 10 } as any],
    });
    montar();

    await screen.findByText("Ya hay una venta en curso");
    fireEvent.click(screen.getByRole("button", { name: /^Cancelar$/ }));

    expect(mocks.replace).toHaveBeenCalledWith("/ventas");
    expect(useVentaStore.getState().items[0].Id).toBe(99);
    expect(useVentaStore.getState().pedido).toBeNull();
  });

  it("sin ?pedido no pide nada del pedido y limpia uno que haya quedado en el store", async () => {
    const datos = datosPedido();
    useVentaStore.getState().cargarPedido({
      pedido: {
        id: 7, numeroTexto: "PED-000007", tiendaNombre: "X", condicionPago: "CTA_CTE",
        depositoId: 3, depositoNombre: "Depósito Central", desde: "pedido",
        cantidadesPedidas: {}, cantidadesReservadas: {},
      },
      cliente: { Id: 40, Nombre: datos.cliente.nombre } as any,
      items: [{ Id: 11, ArticuloId: 11, Codigo: 11, Descripcion: "Coca", cantidad: 1, precio: 10, subtotal: 10 } as any],
    });

    montar({ pedidoId: null });

    await waitFor(() => expect(useVentaStore.getState().pedido).toBeNull());
    expect(useVentaStore.getState().items).toHaveLength(0);
    expect(screen.queryByTestId("franja-pedido")).not.toBeInTheDocument();
    expect(screen.getByTestId("cliente-search")).toBeInTheDocument();
    expect(llamadas.some((l) => l.url.includes("paraVenta"))).toBe(false);
  });
});
