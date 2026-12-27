/**
 * Detalle de un pedido de la tienda: estado, reservado, a reponer, línea de tiempo,
 * cancelar y entrega (SPEC-PROV-005, §5.4, D9, D17, D19).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import DetallePedido from "./DetallePedido";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";
import { pedidoDetalle } from "../fixtures-pedidos";

const { addToast, push, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  push: vi.fn(),
  sesion: {
    user: { Id: 7 },
    tenant: { Id: 1 },
    roles: [] as Array<{ Tipo: string }>,
    permissions: ["marketplace:set"] as string[],
  },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const rutaDetalle = (cuerpo: unknown, status = 200) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/pedidos?Id=") && !init?.method
    ? respuestaJson(cuerpo, status)
    : undefined;

describe("DetallePedido", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("muestra el número, el proveedor, el estado y el total", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByRole("heading", { name: "PED-000005" })).toBeInTheDocument();
    expect(screen.getByText(/Distribuidora Norte ·/)).toBeInTheDocument();
    expect(screen.getByText("Pendiente", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByTestId("total-pedido")).toHaveTextContent("$112.400");
    expect(screen.getByText("Cuenta corriente")).toBeInTheDocument();
  });

  it("en un pedido pendiente muestra lo pedido, lo reservado y lo que queda a reponer", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    const coca = (await screen.findByText("Coca-Cola 500 ml")).closest("tr")!;
    const celdas = within(coca).getAllByRole("cell");
    expect(celdas[1]).toHaveTextContent("6"); // pedido
    expect(celdas[2]).toHaveTextContent("4"); // reservado
    expect(celdas[3]).toHaveTextContent("2"); // a reponer
    const sprite = screen.getByText("Sprite 500 ml").closest("tr")!;
    expect(within(sprite).getAllByRole("cell")[3]).toHaveTextContent("—");
    expect(screen.getByText(/hay artículos sin reserva/i)).toBeInTheDocument();
  });

  describe("promociones (SPEC-PROV-013, D7)", () => {
    const [coca, sprite] = pedidoDetalle(5).renglones;
    const renglones = [
      {
        ...coca,
        cantidad: 10,
        cantidadFacturada: 10,
        precioUnitario: 8000,
        subtotal: 80000,
        precioLista: 10000,
        promocion: { nombre: "Semana de la galletita" },
        porcentaje: 20,
      },
      {
        ...coca,
        id: 3,
        cantidad: 2,
        cantidadFacturada: 2,
        precioUnitario: 9000,
        subtotal: 18000,
        precioLista: 10000,
        promocion: null,
        porcentaje: 10,
      },
      { ...sprite, cantidadFacturada: 2, precioLista: null, promocion: null, porcentaje: null },
    ];

    it.each(["PENDIENTE", "FACTURADO"] as const)(
      "en un pedido %s muestra la promoción y el precio de lista de cada renglón",
      async (estado) => {
        const consola = vi.spyOn(console, "error");
        simularApi(rutaDetalle(pedidoDetalle(5, { estado, renglones })));
        renderConQuery(<DetallePedido id={5} />);

        // El mismo artículo en dos renglones, cada uno con lo suyo
        const filas = (await screen.findAllByText("Coca-Cola 500 ml")).map((e) => e.closest("tr")!);
        expect(filas).toHaveLength(2);
        expect(filas[0]).toHaveTextContent("Promo: Semana de la galletita (-20 %)");
        expect(within(filas[0]).getByText("$10.000").tagName).toBe("DEL");
        expect(within(filas[0]).getByText("$8.000")).toBeInTheDocument();
        expect(filas[1]).toHaveTextContent("Por cantidad (-10 %)");
        expect(consola.mock.calls.some(([m]) => String(m).includes("same key"))).toBe(false);
        consola.mockRestore();

        // Un renglón sin esos datos se ve como antes
        const vieja = screen.getByText("Sprite 500 ml").closest("tr")!;
        expect(vieja.querySelector("del")).toBeNull();
        expect(vieja).not.toHaveTextContent(/promo|por cantidad|precio de lista/i);
        expect(vieja).toHaveTextContent("$13.000");
      },
    );
  });

  it("un pedido en revisión no tiene nada reservado y lo explica", async () => {
    simularApi(
      rutaDetalle(
        pedidoDetalle(5, {
          estado: "EN_REVISION",
          estadoTexto: "En revisión del proveedor",
          hayAReponer: false,
          renglones: pedidoDetalle(5).renglones.map((r) => ({ ...r, reservada: 0, aReponer: 0 })),
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByText("En revisión del proveedor", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText(/tiene que revisar el pedido antes de aceptarlo/i)).toBeInTheDocument();
    const coca = screen.getByText("Coca-Cola 500 ml").closest("tr")!;
    expect(within(coca).getAllByRole("cell")[2]).toHaveTextContent("—");
  });

  it("un pedido rechazado muestra el motivo y no se puede cancelar", async () => {
    simularApi(
      rutaDetalle(
        pedidoDetalle(5, {
          estado: "RECHAZADO",
          estadoTexto: "Rechazado",
          motivoRechazo: "Sin cobertura en tu zona",
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByText("Rechazado: Sin cobertura en tu zona")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
    // Repetir sirve con el pedido en cualquier estado (Q11)
    expect(screen.getByRole("button", { name: "Repetir el pedido PED-000005" })).toBeInTheDocument();
  });

  it("un pedido cancelado no se puede volver a cancelar", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5, { estado: "CANCELADO", estadoTexto: "Cancelado" })));
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByRole("heading", { name: "PED-000005" });
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });

  it("muestra la línea de tiempo con lo que ve la tienda", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    const linea = await screen.findByTestId("linea-de-tiempo");
    const eventos = within(linea).getAllByRole("listitem");
    expect(eventos).toHaveLength(2);
    expect(eventos[0]).toHaveTextContent("Enviaste el pedido");
    expect(eventos[1]).toHaveTextContent("Distribuidora Norte aceptó el pedido");
  });

  it("muestra la entrega: reparto a la sucursal o retiro con la dirección (D17)", async () => {
    simularApi(rutaDetalle(pedidoDetalle(5)));
    const { unmount } = renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("entrega-pedido")).toHaveTextContent("Reparto a Casa Central, San Martín 100");
    unmount();

    simularApi(
      rutaDetalle(
        pedidoDetalle(6, {
          formaEntrega: "RETIRO",
          depositoRetiro: { id: 3, nombre: "Depósito Norte", direccion: "Belgrano 450" },
        }),
      ),
    );
    renderConQuery(<DetallePedido id={6} />);
    expect(await screen.findByTestId("entrega-pedido")).toHaveTextContent("Retiro en Depósito Norte, Belgrano 450");
  });

  it("muestra la fecha estimada en la cabecera y no muestra nada sin fecha (SPEC-PROV-007)", async () => {
    simularApi(
      rutaDetalle(
        pedidoDetalle(5, {
          entrega: { fecha: "2026-12-11", zonaId: 4, zonaNombre: "Centro", texto: "Entrega estimada: viernes 11/12" },
        }),
      ),
    );
    const { unmount } = renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("fecha-entrega-pedido")).toHaveTextContent("Entrega estimada: viernes 11/12");
    unmount();

    simularApi(
      rutaDetalle(
        pedidoDetalle(6, {
          formaEntrega: "RETIRO",
          entrega: { fecha: "2026-12-15", zonaId: null, zonaNombre: null, texto: "Para retirar desde el martes 15/12" },
        }),
      ),
    );
    const segundo = renderConQuery(<DetallePedido id={6} />);
    expect(await screen.findByTestId("fecha-entrega-pedido")).toHaveTextContent("Para retirar desde el martes 15/12");
    segundo.unmount();

    simularApi(rutaDetalle(pedidoDetalle(7)));
    renderConQuery(<DetallePedido id={7} />);
    await screen.findByRole("heading", { name: "PED-000007" });
    expect(screen.queryByTestId("fecha-entrega-pedido")).toBeNull();
  });

  it("cancelar pide confirmación y manda la cancelación", async () => {
    const fetchMock = simularApi(
      rutaDetalle(pedidoDetalle(5)),
      (url, init) =>
        url === "/api/marketplace/pedidos" && init?.method === "PATCH"
          ? respuestaJson({ pedido: { id: 5, estado: "CANCELADO" } })
          : undefined,
    );
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));

    const modal = await screen.findByRole("dialog");
    expect(within(modal).getByText(/¿querés cancelar el pedido/i)).toBeInTheDocument();
    // Todavía no se mandó nada
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);

    fireEvent.click(within(modal).getByRole("button", { name: /^cancelar pedido$/i }));
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(String(llamadas(fetchMock, "PATCH")[0][1]?.body))).toEqual({
      id: 5,
      accion: "CANCELAR",
    });
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido cancelado" }));
  });

  it("'Volver' en la confirmación no cancela nada", async () => {
    const fetchMock = simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: "Volver" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(llamadas(fetchMock, "PATCH")).toHaveLength(0);
  });

  it("si el pedido cambió y ya no se puede cancelar (409) muestra el mensaje en el modal", async () => {
    simularApi(
      rutaDetalle(pedidoDetalle(5)),
      (url, init) =>
        url === "/api/marketplace/pedidos" && init?.method === "PATCH"
          ? respuestaError(409, "El pedido está rechazado: no se puede cancelar")
          : undefined,
    );
    renderConQuery(<DetallePedido id={5} />);
    fireEvent.click(await screen.findByRole("button", { name: /^cancelar pedido$/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: /^cancelar pedido$/i }));
    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "El pedido está rechazado: no se puede cancelar",
    );
  });

  it("sin permiso para escribir no ofrece cancelar", async () => {
    sesion.permissions = [];
    simularApi(rutaDetalle(pedidoDetalle(5)));
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByRole("heading", { name: "PED-000005" });
    expect(screen.queryByRole("button", { name: /^cancelar pedido$/i })).toBeNull();
  });

  it("un pedido ajeno o inexistente dice que no se encontró", async () => {
    simularApi(rutaDetalle({ error: { code: "NOT_FOUND", message: "Pedido no encontrado" } }, 404));
    renderConQuery(<DetallePedido id={999} />);
    expect(await screen.findByText("No encontramos este pedido.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /volver a mis pedidos/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/pedidos",
    );
  });
  describe("pedido facturado (SPEC-PROV-006, D10, D11)", () => {
    const factura = {
      numero: "0001-00000123",
      tipo: "Factura A",
      total: 99000,
      fecha: "2026-12-17T15:00:00.000Z",
      link: "https://app.puntox.test/f/abc123",
      corrigiendo: false,
    };
    const facturado = (extra: Record<string, unknown> = {}) => {
      const base = pedidoDetalle(5);
      const [coca, sprite] = base.renglones;
      return pedidoDetalle(5, {
        estado: "FACTURADO",
        estadoTexto: "Facturado",
        hayAReponer: false,
        factura,
        renglones: [
          { ...coca, reservada: 0, aReponer: 0, cantidadFacturada: 4 }, // menos de lo pedido
          { ...sprite, reservada: 0, aReponer: 0, cantidadFacturada: 3 }, // más de lo pedido
          {
            id: 3,
            articuloId: 7,
            codigo: "A7",
            descripcion: "Fanta 500 ml",
            unidadVenta: { nombre: "Caja", unidades: 12 },
            cantidad: 0,
            reservada: 0,
            aReponer: 0,
            precioUnitario: 12000,
            subtotal: 24000,
            cantidadFacturada: 2,
            agregadoAlFacturar: true,
          },
          {
            id: 4,
            articuloId: 8,
            codigo: "A8",
            descripcion: "Pepsi 500 ml",
            unidadVenta: { nombre: "Caja", unidades: 12 },
            cantidad: 5,
            reservada: 0,
            aReponer: 0,
            precioUnitario: 11000,
            subtotal: 55000,
            cantidadFacturada: 0,
            agregadoAlFacturar: false,
          },
          {
            id: 5,
            articuloId: 9,
            codigo: "A9",
            descripcion: "Agua 1 l",
            unidadVenta: { nombre: "Pack", unidades: 6 },
            cantidad: 3,
            reservada: 0,
            aReponer: 0,
            precioUnitario: 3000,
            subtotal: 9000,
            cantidadFacturada: 3,
            agregadoAlFacturar: false,
          },
        ],
        ...extra,
      });
    };

    it("muestra el estado Facturado y la tarjeta de la factura con 'Ver factura' en otra pestaña", async () => {
      simularApi(rutaDetalle(facturado()));
      renderConQuery(<DetallePedido id={5} />);
      const tarjeta = await screen.findByTestId("tarjeta-factura");
      expect(screen.getByText("Facturado", { selector: "span" })).toBeInTheDocument();
      expect(tarjeta).toHaveTextContent("Factura A 0001-00000123");
      expect(tarjeta).toHaveTextContent("$99.000");
      const ver = within(tarjeta).getByRole("button", { name: /ver factura/i });
      expect(ver).toHaveAttribute("href", "https://app.puntox.test/f/abc123");
      expect(ver).toHaveAttribute("target", "_blank");
      expect(ver).toHaveAttribute("rel", expect.stringContaining("noopener"));
    });

    it("con la factura en corrección dice 'Facturado: la factura se está corrigiendo' y no ofrece el link", async () => {
      simularApi(rutaDetalle(facturado({ factura: { ...factura, link: null, corrigiendo: true } })));
      renderConQuery(<DetallePedido id={5} />);
      const tarjeta = await screen.findByTestId("tarjeta-factura");
      expect(tarjeta).toHaveTextContent("Facturado: la factura se está corrigiendo");
      expect(within(tarjeta).queryByRole("button", { name: /ver factura/i })).toBeNull();
    });

    it("sin link y sin corrección (todavía no hay) no inventa el botón", async () => {
      simularApi(rutaDetalle(facturado({ factura: { ...factura, link: null } })));
      renderConQuery(<DetallePedido id={5} />);
      const tarjeta = await screen.findByTestId("tarjeta-factura");
      expect(within(tarjeta).queryByRole("button")).toBeNull();
      expect(within(tarjeta).queryByText("Ver factura")).toBeNull();
      expect(tarjeta).not.toHaveTextContent(/corrigiendo/);
    });

    it("compara lo pedido con lo facturado y marca agregados y diferencias", async () => {
      simularApi(rutaDetalle(facturado()));
      renderConQuery(<DetallePedido id={5} />);
      const tabla = await screen.findByTestId("tabla-facturado");
      expect(
        within(tabla).getAllByRole("columnheader").map((c) => c.textContent),
      ).toEqual(["Artículo", "Pedido", "Facturado", "Precio"]);

      const fila = (nombre: string) => within(tabla).getByText(nombre).closest("tr")!;
      const celdas = (nombre: string) => within(fila(nombre)).getAllByRole("cell");

      // Menos de lo pedido
      expect(celdas("Coca-Cola 500 ml")[1]).toHaveTextContent("6");
      expect(celdas("Coca-Cola 500 ml")[2]).toHaveTextContent("4");
      expect(fila("Coca-Cola 500 ml")).toHaveTextContent("Menos de lo pedido");
      // Más de lo pedido
      expect(celdas("Sprite 500 ml")[2]).toHaveTextContent("3");
      expect(fila("Sprite 500 ml")).toHaveTextContent("Más de lo pedido");
      // Agregado por el proveedor: sin cantidad pedida
      expect(fila("Fanta 500 ml")).toHaveTextContent("Agregado");
      expect(celdas("Fanta 500 ml")[1]).toHaveTextContent("—");
      expect(celdas("Fanta 500 ml")[2]).toHaveTextContent("2");
      // Quitado al facturar
      expect(fila("Pepsi 500 ml")).toHaveTextContent("Sin facturar");
      expect(celdas("Pepsi 500 ml")[2]).toHaveTextContent("0");
      // Igual: sin marca
      expect(fila("Agua 1 l").getAttribute("data-diferencia")).toBe("IGUAL");
      expect(fila("Agua 1 l")).not.toHaveTextContent(/menos|más de lo|agregado|sin facturar/i);
      // El total es el de la factura
      expect(screen.getByTestId("total-pedido")).toHaveTextContent("$99.000");
    });

    it("no muestra Reservado ni A reponer y mantiene 'Repetir pedido' y la línea de tiempo", async () => {
      simularApi(
        rutaDetalle(
          facturado({
            lineaDeTiempo: [
              {
                id: 9,
                fecha: "2026-12-17T15:00:00.000Z",
                accion: "FACTURAR",
                texto: "Distribuidora Norte facturó el pedido",
                estadoNuevo: "FACTURADO",
                estadoNuevoTexto: "Facturado",
                detalle: null,
              },
            ],
          }),
        ),
      );
      renderConQuery(<DetallePedido id={5} />);
      await screen.findByTestId("tabla-facturado");
      expect(screen.queryByRole("columnheader", { name: "Reservado" })).toBeNull();
      expect(screen.queryByRole("columnheader", { name: "A reponer" })).toBeNull();
      expect(screen.getByRole("button", { name: "Repetir el pedido PED-000005" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^cancelar pedido$/i })).toBeNull();
      expect(within(screen.getByTestId("linea-de-tiempo")).getByText("Distribuidora Norte facturó el pedido")).toBeInTheDocument();
    });

    it("un pedido pendiente no muestra tarjeta de factura", async () => {
      simularApi(rutaDetalle(pedidoDetalle(5)));
      renderConQuery(<DetallePedido id={5} />);
      await screen.findByRole("heading", { name: "PED-000005" });
      expect(screen.queryByTestId("tarjeta-factura")).toBeNull();
      expect(screen.queryByTestId("tabla-facturado")).toBeNull();
    });
  });

  describe("reserva vencida (D11)", () => {
    it("avisa que la reserva venció y que el proveedor puede volver a reservar", async () => {
      simularApi(rutaDetalle(pedidoDetalle(5, { reservaVencida: true })));
      renderConQuery(<DetallePedido id={5} />);
      expect(await screen.findByTestId("aviso-reserva-vencida")).toHaveTextContent(
        "La reserva de tu pedido venció: el proveedor puede volver a reservarlo",
      );
    });

    it("sin reserva vencida no muestra el aviso", async () => {
      simularApi(rutaDetalle(pedidoDetalle(5)));
      renderConQuery(<DetallePedido id={5} />);
      await screen.findByRole("heading", { name: "PED-000005" });
      expect(screen.queryByTestId("aviso-reserva-vencida")).toBeNull();
    });
  });
});

describe("entrega del pedido (SPEC-PROV-008, D5 a D7, D10, D15, D22)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  const factura = {
    numero: "0001-00000123",
    tipo: "Factura A",
    total: 99000,
    fecha: "2026-12-17T15:00:00.000Z",
    link: "https://app.puntox.test/f/abc123",
    corrigiendo: false,
  };
  const conFactura = (estado: string, estadoTexto: string, extra: Record<string, unknown> = {}) => {
    const base = pedidoDetalle(5);
    return pedidoDetalle(5, {
      estado: estado as never,
      estadoTexto,
      hayAReponer: false,
      factura,
      renglones: base.renglones.map((r) => ({ ...r, reservada: 0, aReponer: 0, cantidadFacturada: r.cantidad })),
      ...extra,
    });
  };
  const hecho = (id: number, accion: string, texto: string, detalle: string | null = null) => ({
    id,
    fecha: "2026-12-17T16:00:00.000Z",
    accion,
    texto,
    estadoNuevo: null,
    estadoNuevoTexto: null,
    detalle,
  });

  it.each([
    ["EN_REPARTO", "En reparto"],
    ["ENTREGADO", "Entregado"],
    ["ENTREGADO_PARCIAL", "Entregado parcial"],
    ["NO_ENTREGADO", "No entregado"],
    ["ANULADO", "Anulado"],
  ])("en %s sigue mostrando la factura y lo facturado frente a lo pedido", async (estado, texto) => {
    simularApi(rutaDetalle(conFactura(estado, texto)));
    renderConQuery(<DetallePedido id={5} />);

    expect(await screen.findByTestId("tarjeta-factura")).toHaveTextContent("Factura A 0001-00000123");
    expect(screen.getByTestId("tabla-facturado")).toBeInTheDocument();
    expect(screen.getByText(texto, { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^cancelar pedido$/i })).toBeNull();
  });

  it("muestra el estado de pago de la factura cuando el servidor lo manda", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO", "Entregado", { factura: { ...factura, pago: { estado: "PAGADA", pendiente: 0 } } }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("estado-pago-factura")).toHaveTextContent("Pagada");
  });

  it("un pago parcial dice cuánto falta", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO", "Entregado", {
          factura: { ...factura, pago: { estado: "PARCIAL", pendiente: 24630 } },
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("estado-pago-factura")).toHaveTextContent("Pago parcial: faltan $24.630");
  });

  it("sin estado de pago en la respuesta no se muestra ninguno", async () => {
    simularApi(rutaDetalle(conFactura("ENTREGADO", "Entregado")));
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByTestId("tarjeta-factura");
    expect(screen.queryByTestId("estado-pago-factura")).toBeNull();
  });

  it("un entregado parcial muestra lo que avisó el proveedor: 'va a emitir una NC por 2 cajas'", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO_PARCIAL", "Entregado parcial", {
          lineaDeTiempo: [
            hecho(1, "FACTURAR", "Distribuidora Norte facturó el pedido"),
            hecho(
              2,
              "ENTREGAR_PARCIAL",
              "Distribuidora Norte: entregar parcial",
              "Tu pedido PED-000005 fue entregado parcialmente. El proveedor va a emitir una NC por 2 cajas.",
            ),
          ],
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);

    expect(await screen.findByTestId("aviso-entrega")).toHaveTextContent("El proveedor va a emitir una NC por 2 cajas.");
  });

  it("la línea de tiempo cuenta la entrega con la voz de la tienda", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO", "Entregado", {
          lineaDeTiempo: [
            hecho(1, "FACTURAR", "Distribuidora Norte facturó el pedido"),
            hecho(2, "ARMAR_CARGA", "Distribuidora Norte: armar carga"),
            hecho(3, "ENTREGAR", "Distribuidora Norte: entregar", "Tu pedido PED-000005 fue entregado"),
          ],
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);

    const eventos = within(await screen.findByTestId("linea-de-tiempo")).getAllByRole("listitem");
    expect(eventos).toHaveLength(3);
    expect(eventos[1]).toHaveTextContent("Tu pedido salió en reparto");
    expect(eventos[2]).toHaveTextContent("Tu pedido fue entregado");
    expect(eventos[2]).toHaveTextContent("Tu pedido PED-000005 fue entregado");
  });

  it("un entregado en el local dice 'Retiraste tu pedido en el local'", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO", "Entregado", {
          lineaDeTiempo: [hecho(1, "ENTREGAR_EN_LOCAL", "x", "Retiraste tu pedido PED-000005 en Casa Central")],
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("linea-de-tiempo")).toHaveTextContent("Retiraste tu pedido en el local");
  });

  it("un anulado muestra el aviso de la anulación", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ANULADO", "Anulado", {
          lineaDeTiempo: [hecho(1, "ANULAR", "x", "Tu pedido PED-000005 fue anulado. Motivo: lo canceló.")],
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    expect(await screen.findByTestId("aviso-entrega")).toHaveTextContent("Motivo: lo canceló.");
    expect(screen.getByTestId("linea-de-tiempo")).toHaveTextContent("Distribuidora Norte anuló el pedido");
  });

  it("un pedido entregado entero no muestra el aviso de la entrega", async () => {
    simularApi(
      rutaDetalle(
        conFactura("ENTREGADO", "Entregado", {
          lineaDeTiempo: [hecho(1, "ENTREGAR", "x", "Tu pedido PED-000005 fue entregado")],
        }),
      ),
    );
    renderConQuery(<DetallePedido id={5} />);
    await screen.findByTestId("tarjeta-factura");
    expect(screen.queryByTestId("aviso-entrega")).toBeNull();
  });
});
