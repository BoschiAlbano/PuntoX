/**
 * Detalle del pedido del proveedor con la entrega (SPEC-PROV-008, D5 a D8, D10, D15, T12): los
 * estados nuevos, la tarjeta "Entrega y cobro", los pendientes para la caja y "Anular pedido" con
 * su confirmación, el motivo y el resultado de la NC y de ARCA.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PedidoDetalle } from "./PedidoDetalle";

const { addToast, usuario } = vi.hoisted(() => ({
  addToast: vi.fn(),
  usuario: { roles: [{ Tipo: "ADMINISTRADOR" }] as { Tipo: string }[], permissions: [] as string[] },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/pedidos/7",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen, placement, backdrop }: any) =>
      isOpen ? (
        <div data-testid="modal" data-placement={placement} data-backdrop={backdrop}>
          {children}
        </div>
      ) : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ tenant: { Tipo: "PROVEEDOR" }, roles: usuario.roles, permissions: usuario.permissions }),
}));

const evento = (id: number, accion: string, extra: Record<string, unknown> = {}) => ({
  id,
  fecha: "2026-12-16T15:00:00.000Z",
  accion,
  estadoAnterior: null,
  estadoNuevo: null,
  lado: "PROVEEDOR",
  usuario: "Juan Pérez",
  detalle: null,
  visibleTienda: true,
  comprobanteId: null,
  repartoId: null,
  ...extra,
});

const pedidoBase = {
  id: 7,
  numero: 7,
  numeroTexto: "PED-000007",
  estado: "FACTURADO",
  estadoTexto: "Facturado",
  origen: "MARKETPLACE",
  resumen: { texto: "Facturado · Sin factura" },
  cliente: { id: 41, nombre: "Ana Gómez", direccion: "Belgrano 100", telefono: null, mail: null },
  tienda: { id: 90, nombre: "Almacén Don Pepe" },
  sucursalEntrega: null,
  deposito: { id: 1, nombre: "Casa Central" },
  condicionPago: "CONTRA_ENTREGA",
  formaEntrega: "REPARTO",
  total: 24000,
  montoMinimoAplicado: 0,
  notasTienda: null,
  notasProveedor: null,
  motivoRevision: null,
  detalleRevision: null,
  motivoRechazo: null,
  fechaCreacion: "2026-12-15T15:30:00.000Z",
  fechaReserva: null,
  fechaAceptacion: null,
  creadoPor: { lado: "TIENDA", usuario: "Almacén Don Pepe" },
  aceptadoPor: null,
  reserva: { venceEn: null, vencida: false },
  venta: {
    comprobanteId: 55,
    numero: "0001-00000123",
    tipo: "Factura A",
    total: 24000,
    fecha: "2026-12-16T10:00:00.000Z",
    facturadoPor: "Juan Pérez",
    link: null,
    facturaPendiente: false,
  },
  textoAviso: null,
  renglones: [
    {
      id: 1, articuloId: 10, codigo: 1001, descripcion: "Coca-Cola 2,25 L", codigoBarra: "779", unidad: "Caja",
      unidadesPorBulto: 6, cantidad: 4, reservada: 0, aReponer: 0, precioUnitario: 6000, subtotal: 24000,
      cantidadFacturada: 4, agregadoAlFacturar: false,
    },
  ],
  lineaDeTiempo: [evento(1, "FACTURAR", { estadoNuevo: "FACTURADO" })],
};

const PEND_NC = {
  id: 31,
  tipo: "NC_POR_EMITIR",
  estado: "PENDIENTE",
  pedidoId: 7,
  numeroPedido: "PED-000007",
  cliente: "Ana Gómez",
  paradaId: 4,
  datos: { tipo: "nota-credito", comprobanteOrigenId: 55, renglones: [{ descripcion: "Coca-Cola 2,25 L", cantidad: 2, motivo: "ROTURA" }] },
  esperaArca: true,
  fechaCreacion: "2026-12-16T18:00:00.000Z",
  fechaResuelto: null,
  comprobanteId: null,
};

const fetchMock = vi.fn();
let detalle: Record<string, unknown>;
let pendientes: unknown[];
let respuestaAnular: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderDetalle() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PedidoDetalle id={7} />
    </QueryClientProvider>,
  );
}

const patchs = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("PedidoDetalle con entregas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.roles = [{ Tipo: "ADMINISTRADOR" }];
    usuario.permissions = [];
    detalle = pedidoBase;
    pendientes = [];
    respuestaAnular = () =>
      respuesta({
        pedidoId: 7,
        estadoPedido: "ANULADO",
        notaCredito: {
          id: 90,
          numero: 15,
          total: 24000,
          esDevolucion: false,
          enviarAArca: true,
          fiscal: { estadoVisible: "Sí", mensaje: "ARCA autorizó la nota de crédito", cae: "123" },
        },
        pendiente: null,
      });
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return respuestaAnular();
      if (url.startsWith("/api/portal-proveedor/perfil")) return respuesta({ perfil: { permiteRetiro: true } });
      if (url.startsWith("/api/caja/pendientes-entregas")) {
        return respuesta({ data: pendientes, pagination: { total: pendientes.length, page: 1, limit: 100, totalPages: 1 } });
      }
      if (url.startsWith("/api/portal-proveedor/pedidos")) return respuesta(detalle);
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("Entregado en el momento por el preventista (SPEC-CALLE-002 D9, D15)", () => {
    const entregado = {
      ...pedidoBase,
      estado: "PENDIENTE",
      estadoTexto: "Pendiente",
      venta: null,
      // Una reserva vieja no cuenta: la mercadería ya la tiene el cliente
      reserva: { venceEn: "2026-12-10T15:00:00.000Z", vencida: true },
      renglones: [{ ...pedidoBase.renglones[0], cantidadEntregada: 3 }],
      entregadoEnElMomento: {
        por: "Juan", fecha: "2026-12-16T15:00:00.000Z", papelesPendientes: false,
        remito: { id: 70, numero: 3, total: 18000 },
        cobros: [{ id: 71, numero: 8, total: 10000, rendido: false }],
      },
    };

    it("sin facturar: junta el remito y los recibos, y solo deja generar la venta", async () => {
      detalle = entregado;
      renderDetalle();
      const papeles = within(await screen.findByTestId("papeles-de-la-entrega"));
      expect(papeles.getByRole("link", { name: "Remito N.º 3" })).toHaveAttribute("href", "/comprobantes/70");
      expect(papeles.getByRole("link", { name: "Recibo N.º 8" })).toHaveAttribute("href", "/comprobantes/71");
      expect(papeles.getByText("A rendir")).toBeInTheDocument();
      expect(papeles.getByText(/falta hacerla en la caja/)).toBeInTheDocument();
      expect(screen.getByText("Entregado, sin facturar")).toBeInTheDocument();

      expect(screen.getByRole("button", { name: "Generar venta" })).toBeInTheDocument();
      for (const nombre of [/Rechazar/, /Cambiar a/, /Volver a reservar/]) {
        expect(screen.queryByRole("button", { name: nombre })).toBeNull();
      }
      expect(screen.queryByText(/Reserva vencida/)).toBeNull();
      const fila = screen.getByRole("row", { name: /Coca-Cola/ });
      expect(fila).toHaveTextContent(/43\$\s?6\.000/);
    });

    it("facturado: suma la factura, avisa que falta llevarla y se puede compartir el aviso", async () => {
      detalle = {
        ...entregado,
        estado: "ENTREGADO",
        venta: pedidoBase.venta,
        textoAviso: "Tu pedido PED-000007 fue facturado. Ya lo recibiste",
        entregadoEnElMomento: { ...entregado.entregadoEnElMomento, papelesPendientes: true },
      };
      renderDetalle();
      const papeles = within(await screen.findByTestId("papeles-de-la-entrega"));
      expect(papeles.getByRole("link", { name: "Factura A 0001-00000123" })).toHaveAttribute("href", "/comprobantes/55");
      expect(papeles.getByRole("status")).toHaveTextContent("Falta llevarle la factura");
      expect(screen.getByRole("button", { name: "Compartir aviso" })).toBeInTheDocument();
    });
  });

  describe("Entregar en el local (D18)", () => {
    const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    const conSaldo = {
      ...pedidoBase,
      venta: { ...pedidoBase.venta, pago: { estado: "PENDIENTE", pendiente: 24000 } },
    };

    it.each(["FACTURADO", "NO_ENTREGADO"])("un pedido %s se ofrece, aunque sea con reparto", async (estado) => {
      detalle = { ...pedidoBase, estado, estadoTexto: estado };
      renderDetalle();
      expect(await screen.findByTestId("entregar-en-local")).toHaveTextContent("Entregar en el local");
    });

    it.each(["PENDIENTE", "EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL", "ANULADO"])(
      "un pedido %s no se ofrece",
      async (estado) => {
        detalle = { ...pedidoBase, estado, estadoTexto: estado };
        renderDetalle();
        await screen.findByRole("heading", { level: 1, name: "PED-000007" });
        expect(screen.queryByTestId("entregar-en-local")).not.toBeInTheDocument();
      },
    );

    it("pide entregas:set (alcanza sin el permiso de pedidos)", async () => {
      usuario.roles = [{ Tipo: "EMPLEADO" }];
      usuario.permissions = ["pedidos_b2b:set", "ventas:set"];
      renderDetalle();
      await screen.findByRole("heading", { level: 1, name: "PED-000007" });
      expect(screen.queryByTestId("entregar-en-local")).not.toBeInTheDocument();
      cleanup();
      usuario.permissions = ["entregas:set"];
      renderDetalle();
      expect(await screen.findByTestId("entregar-en-local")).toBeInTheDocument();
    });

    it("propone cobrar el saldo y muestra el resultado aunque el pedido ya figure entregado", async () => {
      detalle = conSaldo;
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation((url: string, init?: RequestInit) => {
        if (init?.method !== "POST") return base(url, init);
        detalle = { ...conSaldo, estado: "ENTREGADO", estadoTexto: "Entregado" };
        return respuesta({
          paradaId: null, pedidoId: 7, estadoPedido: "ENTREGADO", notaCredito: null,
          cobro: { aplicadoId: 80, aplicado: 24000, excedenteId: null, excedente: 0 },
          pendientes: [], bajas: 0, cargaCerrada: false,
        });
      });
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("entregar-en-local"));
      const modal = within(screen.getByTestId("modal"));
      expect(modal.getByLabelText("Efectivo")).toHaveValue("24000");
      await user.type(modal.getByLabelText(/Retiró/), "Ana");
      await user.click(modal.getByRole("button", { name: "Confirmar la entrega" }));

      await waitFor(() => expect(posts()).toHaveLength(1));
      expect(posts()[0][0]).toBe("/api/portal-proveedor/entregas/local");
      expect(JSON.parse(posts()[0][1].body)).toEqual({
        pedidoId: 7,
        resultado: "ENTREGADO",
        cobro: { monto: 24000, formasPago: [{ tipoPago: 1, monto: 24000 }] },
        retiroNombre: "Ana",
      });
      await waitFor(() => expect(screen.queryByTestId("entregar-en-local")).not.toBeInTheDocument());
      expect(screen.getByTestId("resultado-entrega")).toBeInTheDocument();
    });
  });

  describe("Anular pedido", () => {
    it("un pedido facturado ofrece 'Anular pedido'", async () => {
      renderDetalle();
      expect(await screen.findByTestId("anular-pedido")).toHaveTextContent("Anular pedido");
    });

    it("un no entregado también se puede anular", async () => {
      detalle = { ...pedidoBase, estado: "NO_ENTREGADO", estadoTexto: "No entregado" };
      renderDetalle();
      expect(await screen.findByTestId("anular-pedido")).toBeInTheDocument();
      expect(screen.getByTestId("aviso-no-entregado")).toBeInTheDocument();
    });

    it.each(["PENDIENTE", "EN_REPARTO", "ENTREGADO", "ENTREGADO_PARCIAL", "ANULADO"])(
      "un pedido %s no ofrece anular",
      async (estado) => {
        detalle = { ...pedidoBase, estado, estadoTexto: estado };
        renderDetalle();
        await screen.findByRole("heading", { level: 1, name: "PED-000007" });
        expect(screen.queryByTestId("anular-pedido")).not.toBeInTheDocument();
      },
    );

    it("sin ventas:set no se ofrece (la anulación emite la NC)", async () => {
      usuario.roles = [{ Tipo: "EMPLEADO" }];
      usuario.permissions = ["pedidos_b2b:set"];
      renderDetalle();
      await screen.findByRole("heading", { level: 1, name: "PED-000007" });
      expect(screen.queryByTestId("anular-pedido")).not.toBeInTheDocument();
    });

    it("con pedidos_b2b:set y ventas:set se ofrece", async () => {
      usuario.roles = [{ Tipo: "EMPLEADO" }];
      usuario.permissions = ["pedidos_b2b:set", "ventas:set"];
      renderDetalle();
      expect(await screen.findByTestId("anular-pedido")).toBeInTheDocument();
    });

    it("pide confirmación en un modal centrado y no manda nada hasta confirmar", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));

      const modal = screen.getByTestId("modal");
      expect(modal).toHaveAttribute("data-placement", "center");
      expect(modal).toHaveAttribute("data-backdrop", "opaque");
      expect(within(modal).getByTestId("anular-aviso")).toHaveTextContent(/nota de crédito por el total del pedido/i);
      expect(patchs()).toHaveLength(0);

      await user.click(within(modal).getByRole("button", { name: "Cancelar" }));
      expect(screen.queryByTestId("modal")).not.toBeInTheDocument();
      expect(patchs()).toHaveLength(0);
    });

    it("manda ANULAR con el motivo y muestra la NC con el resultado de ARCA", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.type(screen.getByLabelText(/motivo/i), "El cliente canceló");
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(JSON.parse(patchs()[0][1].body)).toEqual({ id: 7, accion: "ANULAR", motivo: "El cliente canceló" });

      const resultado = await screen.findByTestId("resultado-anulacion");
      expect(resultado).toHaveTextContent("El pedido quedó anulado");
      expect(within(resultado).getByTestId("anulacion-nc")).toHaveTextContent("Nota de crédito N.º 15 por $24.000");
      expect(within(resultado).getByTestId("anulacion-nc-arca")).toHaveTextContent("ARCA autorizó la nota de crédito");
      expect(within(resultado).getByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "Sí");
      expect(within(resultado).queryByTestId("anulacion-pendiente")).not.toBeInTheDocument();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido anulado", color: "success" }));
    });

    it("el motivo es opcional: sin motivo no se manda", async () => {
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(JSON.parse(patchs()[0][1].body)).toEqual({ id: 7, accion: "ANULAR" });
    });

    it("si ARCA no la autorizó, avisa en amarillo y no lo presenta como éxito", async () => {
      respuestaAnular = () =>
        respuesta({
          pedidoId: 7,
          estadoPedido: "ANULADO",
          notaCredito: {
            id: 90, numero: 15, total: 24000, esDevolucion: false, enviarAArca: true,
            fiscal: { estadoVisible: "No", mensaje: "No se pudo enviar a ARCA" },
          },
          pendiente: null,
        });
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      const nc = await screen.findByTestId("anulacion-nc");
      expect(nc).toHaveClass("border-amber-200");
      expect(within(nc).getByTestId("anulacion-nc-arca")).toHaveTextContent("No se pudo enviar a ARCA");
      expect(within(nc).getByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "No");
    });

    it("con un pendiente para la caja dice 'La NC quedó pendiente para la caja'", async () => {
      respuestaAnular = () =>
        respuesta({ pedidoId: 7, estadoPedido: "ANULADO", notaCredito: null, pendiente: { id: 31, esperaArca: false } });
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      expect(await screen.findByTestId("anulacion-pendiente")).toHaveTextContent("La NC quedó pendiente para la caja.");
      expect(screen.queryByTestId("anulacion-nc")).not.toBeInTheDocument();
    });

    it("si la factura no tiene CAE, el pendiente lo aclara", async () => {
      respuestaAnular = () =>
        respuesta({ pedidoId: 7, estadoPedido: "ANULADO", notaCredito: null, pendiente: { id: 31, esperaArca: true } });
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      expect(await screen.findByTestId("anulacion-pendiente")).toHaveTextContent(/todavía no tiene CAE/);
    });

    it("un presupuesto o remito se acredita con una devolución", async () => {
      detalle = { ...pedidoBase, venta: { ...(pedidoBase.venta as object), tipo: "Presupuesto" } };
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      expect(screen.getByTestId("anular-aviso")).toHaveTextContent(/una devolución por el total/i);
    });

    it("si la API rechaza (409) muestra el mensaje y deja reintentar", async () => {
      respuestaAnular = () =>
        respuesta({ error: { code: "CONFLICT", message: "El pedido tiene un pendiente para la caja sin resolver" } }, 409);
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("anular-pedido"));
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("El pedido tiene un pendiente para la caja sin resolver");
      expect(within(screen.getByTestId("modal")).getByRole("button", { name: "Anular pedido" })).toBeEnabled();
    });
  });

  describe("estados de la entrega", () => {
    const parcial = {
      ...pedidoBase,
      estado: "ENTREGADO_PARCIAL",
      estadoTexto: "Entregado parcial",
      lineaDeTiempo: [
        evento(1, "FACTURAR", { estadoNuevo: "FACTURADO" }),
        evento(2, "ARMAR_CARGA", { estadoNuevo: "EN_REPARTO", repartoId: 12 }),
        evento(3, "NC_EMITIDA", { detalle: "Se emitió la nota de crédito por $12.000 (2 cajas)", repartoId: 12 }),
        evento(4, "COBRO_REGISTRADO", { detalle: "Cobro de $12.000 registrado", repartoId: 12 }),
        evento(5, "ENTREGAR_PARCIAL", {
          estadoNuevo: "ENTREGADO_PARCIAL",
          repartoId: 12,
          detalle: "Tu pedido PED-000007 fue entregado parcialmente.",
        }),
      ],
    };

    it("muestra el chip del estado y la carga, el resultado, la NC y el cobro", async () => {
      detalle = parcial;
      renderDetalle();

      const tarjeta = await screen.findByTestId("entrega-del-pedido");
      expect(screen.getAllByText("Entregado parcial").length).toBeGreaterThan(0);
      const carga = within(tarjeta).getByTestId("entrega-carga");
      expect(within(carga).getByRole("link", { name: /ver la carga/i })).toHaveAttribute(
        "href",
        "/portal-proveedor/entregas/cargas/12",
      );
      expect(within(tarjeta).getByTestId("entrega-resultado")).toHaveTextContent("Entregado parcial");
      expect(within(tarjeta).getByTestId("entrega-resultado")).toHaveTextContent("Tu pedido PED-000007 fue entregado parcialmente.");
      expect(within(tarjeta).getByTestId("entrega-nc")).toHaveTextContent("Se emitió la nota de crédito por $12.000 (2 cajas)");
      expect(within(tarjeta).getByTestId("entrega-cobro")).toHaveTextContent("Cobro de $12.000 registrado");
    });

    it("un pedido ya entregado muestra los renglones facturados y no ofrece anular", async () => {
      detalle = parcial;
      renderDetalle();
      await screen.findByTestId("entrega-del-pedido");
      expect(screen.getByText("Facturado")).toBeInTheDocument(); // columna de lo facturado
      expect(screen.getByText("Factura A 0001-00000123")).toBeInTheDocument();
      expect(screen.queryByTestId("anular-pedido")).not.toBeInTheDocument();
    });

    it("un pedido sin entrega todavía no muestra la tarjeta", async () => {
      renderDetalle();
      await screen.findByTestId("anular-pedido");
      expect(screen.queryByTestId("entrega-del-pedido")).not.toBeInTheDocument();
    });

    it("una entrega en el local no tiene carga", async () => {
      detalle = {
        ...pedidoBase,
        estado: "ENTREGADO",
        estadoTexto: "Entregado",
        lineaDeTiempo: [evento(1, "FACTURAR"), evento(2, "ENTREGAR_EN_LOCAL", { detalle: "Retiraste tu pedido PED-000007 en Casa Central" })],
      };
      renderDetalle();
      const tarjeta = await screen.findByTestId("entrega-del-pedido");
      expect(within(tarjeta).queryByTestId("entrega-carga")).not.toBeInTheDocument();
      expect(within(tarjeta).getByTestId("entrega-resultado")).toHaveTextContent("Entregado en el local");
    });

    it("un anulado muestra el aviso con el motivo", async () => {
      detalle = {
        ...pedidoBase,
        estado: "ANULADO",
        estadoTexto: "Anulado",
        lineaDeTiempo: [evento(1, "FACTURAR"), evento(2, "ANULAR", { estadoNuevo: "ANULADO", detalle: "Tu pedido PED-000007 fue anulado. Motivo: lo canceló." })],
      };
      renderDetalle();
      expect(await screen.findByTestId("aviso-anulado")).toHaveTextContent("Motivo: lo canceló.");
    });

    it("muestra el estado de pago de la factura cuando el servidor lo manda", async () => {
      detalle = {
        ...pedidoBase,
        venta: { ...(pedidoBase.venta as object), pago: { estado: "PARCIAL", pendiente: 24630 } },
      };
      renderDetalle();
      expect(await screen.findByTestId("estado-pago-factura")).toHaveTextContent("Pago parcial: faltan $24.630");
    });

    it("sin estado de pago de la API no inventa ninguno", async () => {
      renderDetalle();
      await screen.findByTestId("anular-pedido");
      expect(screen.queryByTestId("estado-pago-factura")).not.toBeInTheDocument();
    });
  });

  describe("pendientes para la caja del pedido", () => {
    it("lista la NC por emitir con 'Esperando ARCA' y avisa dónde se resuelve", async () => {
      detalle = { ...pedidoBase, estado: "ENTREGADO_PARCIAL", estadoTexto: "Entregado parcial" };
      pendientes = [PEND_NC, { ...PEND_NC, id: 32, pedidoId: 99 }];
      renderDetalle();

      const lista = await screen.findByTestId("pendientes-del-pedido");
      expect(within(lista).getAllByRole("listitem")).toHaveLength(1); // el del otro pedido no
      expect(lista).toHaveTextContent("NC por emitir · para la caja");
      expect(lista).toHaveTextContent("2 × Coca-Cola 2,25 L");
      expect(lista).toHaveTextContent("Esperando ARCA");
      expect(screen.getByText(/Pendientes de entregas/)).toBeInTheDocument();
    });

    it("un cobro por registrar muestra el monto y el medio", async () => {
      detalle = { ...pedidoBase, estado: "ENTREGADO", estadoTexto: "Entregado" };
      pendientes = [
        {
          ...PEND_NC,
          id: 40,
          tipo: "COBRO_POR_REGISTRAR",
          esperaArca: false,
          datos: { monto: 24000, formasPago: [{ tipoPago: 1, monto: 24000 }], facturaImputadaId: 55, clienteId: 41 },
        },
      ];
      renderDetalle();

      const lista = await screen.findByTestId("pendientes-del-pedido");
      expect(lista).toHaveTextContent("Cobro por registrar · para la caja");
      expect(lista).toHaveTextContent("$24.000 (Efectivo)");
      expect(lista).not.toHaveTextContent("Esperando ARCA");
    });

    it("si la caja no deja ver los pendientes (sin permiso), el detalle sigue andando", async () => {
      fetchMock.mockImplementation((url: string) => {
        if (url.startsWith("/api/caja/pendientes-entregas")) {
          return respuesta({ error: { code: "FORBIDDEN", message: "Sin permiso" } }, 403);
        }
        if (url.startsWith("/api/portal-proveedor/perfil")) return respuesta({ perfil: {} });
        return respuesta({ ...pedidoBase, estado: "ENTREGADO", estadoTexto: "Entregado" });
      });
      renderDetalle();
      await screen.findByRole("heading", { level: 1, name: "PED-000007" });
      expect(screen.queryByTestId("pendientes-del-pedido")).not.toBeInTheDocument();
    });
  });
});
