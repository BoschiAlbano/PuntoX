/**
 * Detalle del pedido del proveedor: renglones, revisión, línea de tiempo, aceptar, rechazar
 * y cambiar la forma de entrega (SPEC-PROV-005, T11, D8, D17, D19, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PedidoDetalle } from "./PedidoDetalle";

const { addToast, usuario, push } = vi.hoisted(() => ({
  addToast: vi.fn(),
  usuario: { puedeEscribir: true },
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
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
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));

const PERFIL = {
  perfil: {
    descripcion: null,
    depositoPedidosId: 1,
    depositoPedidosNombre: "Casa Central",
    fechaActualizacion: null,
    montoMinimoPedido: 0,
    aceptaContraEntrega: true,
    aceptaAnticipado: false,
    diasToleranciaDeudaVencida: 0,
    revisarTodosLosPedidos: false,
    permiteRetiro: true,
    diasVigenciaReserva: 3,
  },
  comercio: null,
  sucursales: [],
};

const pedidoBase = {
  id: 7,
  numero: 7,
  numeroTexto: "PED-000007",
  estado: "EN_REVISION",
  estadoTexto: "En revisión del proveedor",
  origen: "MARKETPLACE",
  resumen: { texto: "En revisión del proveedor · Sin factura" },
  cliente: { id: 41, nombre: "Ana Gómez", direccion: "Belgrano 100", telefono: "341 555-1234", mail: "ana@test.com" },
  tienda: { id: 90, nombre: "Almacén Don Pepe" },
  sucursalEntrega: { id: 3, nombre: "Local Centro", direccion: "San Martín 50" },
  deposito: { id: 1, nombre: "Casa Central" },
  condicionPago: "CTA_CTE",
  formaEntrega: "REPARTO",
  total: 24000,
  montoMinimoAplicado: 10000,
  notasTienda: "Entregar por la mañana",
  notasProveedor: null,
  motivoRevision: "DEUDA_VENCIDA",
  detalleRevision: "Debe $85.000 vencidos hace 12 días",
  motivoRechazo: null,
  fechaCreacion: "2026-12-15T15:30:00.000Z",
  fechaReserva: null,
  fechaAceptacion: null,
  creadoPor: { lado: "TIENDA", usuario: "Almacén Don Pepe" },
  aceptadoPor: null,
  reserva: { venceEn: null, vencida: false },
  venta: null,
  textoAviso: null,
  renglones: [
    {
      id: 1, articuloId: 10, codigo: 1001, descripcion: "Coca-Cola 2,25 L", codigoBarra: "779", unidad: "Caja",
      unidadesPorBulto: 6, cantidad: 4, reservada: 0, aReponer: 0, precioUnitario: 3000, subtotal: 12000,
      cantidadFacturada: 0, agregadoAlFacturar: false,
    },
    {
      id: 2, articuloId: 11, codigo: 1002, descripcion: "Yerba 1 kg", codigoBarra: "780", unidad: "Caja",
      unidadesPorBulto: 10, cantidad: 3, reservada: 0, aReponer: 0, precioUnitario: 4000, subtotal: 12000,
      cantidadFacturada: 0, agregadoAlFacturar: false,
    },
  ],
  lineaDeTiempo: [
    {
      id: 1, fecha: "2026-12-15T15:30:00.000Z", accion: "ENVIAR", estadoAnterior: null, estadoNuevo: "EN_REVISION",
      lado: "TIENDA", usuario: "Almacén Don Pepe", detalle: "Quedó en revisión: deuda vencida", visibleTienda: true,
      comprobanteId: null, repartoId: null,
    },
    {
      id: 2, fecha: "2026-12-15T16:00:00.000Z", accion: "CAMBIAR_FORMA_ENTREGA", estadoAnterior: null, estadoNuevo: null,
      lado: "PROVEEDOR", usuario: "Juan Pérez", detalle: "Cambió de retiro en el local a reparto", visibleTienda: false,
      comprobanteId: null, repartoId: null,
    },
  ],
};

const fetchMock = vi.fn();
let detalle: unknown;
let patchRespuesta: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderDetalle() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PedidoDetalle id={7} />
    </QueryClientProvider>,
  );
}

const patchs = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
const cuerpoPatch = () => JSON.parse(patchs()[0][1].body);

describe("PedidoDetalle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    detalle = pedidoBase;
    patchRespuesta = () => respuesta({ id: 7, numeroTexto: "PED-000007", estado: "PENDIENTE", hayAReponer: false });
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return patchRespuesta();
      if (url.startsWith("/api/portal-proveedor/perfil")) return respuesta(PERFIL);
      if (url.startsWith("/api/portal-proveedor/pedidos")) return respuesta(detalle);
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pide el detalle del pedido y muestra cliente, tienda, entrega y condición de pago", async () => {
    renderDetalle();

    expect(await screen.findByRole("heading", { level: 1, name: "PED-000007" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/portal-proveedor/pedidos?Id=7", expect.anything());
    expect(screen.getByText("Ana Gómez")).toBeInTheDocument();
    expect(screen.getByText("Belgrano 100")).toBeInTheDocument();
    expect(screen.getByText("Almacén Don Pepe")).toBeInTheDocument();
    expect(screen.getByText("Local Centro · San Martín 50")).toBeInTheDocument();
    expect(screen.getByText("Reparto")).toBeInTheDocument();
    expect(screen.getByText("Cuenta corriente")).toBeInTheDocument();
    expect(screen.getByText("Entregar por la mañana")).toBeInTheDocument();
  });

  it("muestra la fecha estimada de entrega bajo el número y la zona en la tarjeta de entrega (SPEC-PROV-007)", async () => {
    detalle = {
      ...pedidoBase,
      entrega: { fecha: "2026-12-11", zonaId: 5, zonaNombre: "Centro", texto: "Entrega estimada: viernes 11/12" },
    };
    renderDetalle();

    await screen.findByRole("heading", { level: 1, name: "PED-000007" });
    expect(screen.getByText("Entrega estimada: viernes 11/12")).toBeInTheDocument();
    expect(screen.getByText("Zona de reparto")).toBeInTheDocument();
    expect(screen.getByText("Centro")).toBeInTheDocument();
  });

  it("un pedido para retirar muestra 'Para retirar desde…' y sin zona no ofrece 'Zona de reparto'", async () => {
    detalle = {
      ...pedidoBase,
      formaEntrega: "RETIRO",
      entrega: { fecha: "2026-12-15", zonaId: null, zonaNombre: null, texto: "Para retirar desde el martes 15/12" },
    };
    renderDetalle();

    await screen.findByRole("heading", { level: 1, name: "PED-000007" });
    expect(screen.getByText("Para retirar desde el martes 15/12")).toBeInTheDocument();
    expect(screen.queryByText("Zona de reparto")).not.toBeInTheDocument();
  });

  it("sin fecha de entrega (el proveedor no tiene zonas) no muestra nada de entrega estimada", async () => {
    detalle = { ...pedidoBase, entrega: { fecha: null, zonaId: null, zonaNombre: null, texto: null } };
    renderDetalle();

    await screen.findByRole("heading", { level: 1, name: "PED-000007" });
    expect(screen.queryByText(/entrega estimada/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Zona de reparto")).not.toBeInTheDocument();
  });

  it("un pedido en revisión muestra el motivo y su detalle, y nada reservado", async () => {
    renderDetalle();

    await screen.findByRole("heading", { level: 1, name: "PED-000007" });
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("En revisión: Deuda vencida");
    expect(aviso).toHaveTextContent("Debe $85.000 vencidos hace 12 días");
    expect(screen.getByText(/todavía no hay nada reservado/i)).toBeInTheDocument();
  });

  it("muestra los renglones con lo pedido, lo reservado y lo que quedó a reponer", async () => {
    detalle = {
      ...pedidoBase,
      estado: "PENDIENTE",
      estadoTexto: "Pendiente",
      motivoRevision: null,
      detalleRevision: null,
      renglones: [
        { ...pedidoBase.renglones[0], reservada: 4 },
        { ...pedidoBase.renglones[1], reservada: 1, aReponer: 2 },
      ],
    };
    renderDetalle();

    const fila1 = (await screen.findByText("Coca-Cola 2,25 L")).closest("tr") as HTMLElement;
    expect(within(fila1).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      expect.stringContaining("Coca-Cola 2,25 L"),
      "4",
      "4",
      "—",
      expect.stringContaining("3.000,00"),
      expect.stringContaining("12.000,00"),
    ]);
    const fila2 = screen.getByText("Yerba 1 kg").closest("tr") as HTMLElement;
    const celdas = within(fila2).getAllByRole("cell");
    expect(celdas[1]).toHaveTextContent("3");
    expect(celdas[2]).toHaveTextContent("1");
    expect(celdas[3]).toHaveTextContent("2");
    expect(screen.getByText(/24\.000,00/)).toBeInTheDocument();
  });

  it("muestra la línea de tiempo completa con el nombre de cada usuario", async () => {
    renderDetalle();

    const linea = await screen.findByRole("list", { name: /línea de tiempo/i });
    const items = within(linea).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Pedido enviado por la tienda");
    expect(items[0]).toHaveTextContent("15/12/2026 12:30");
    expect(items[0]).toHaveTextContent("Almacén Don Pepe (tienda)");
    expect(items[0]).toHaveTextContent("La tienda lo ve");
    expect(items[1]).toHaveTextContent("Cambió la forma de entrega");
    expect(items[1]).toHaveTextContent("Juan Pérez");
    expect(items[1]).toHaveTextContent("Cambió de retiro en el local a reparto");
    expect(items[1]).not.toHaveTextContent("La tienda lo ve");
  });

  it("'Aceptar' manda ACEPTAR y avisa", async () => {
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Aceptar" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoPatch()).toEqual({ id: 7, accion: "ACEPTAR" });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido aceptado", color: "success" })),
    );
  });

  it("al aceptar con artículos a reponer lo avisa", async () => {
    patchRespuesta = () => respuesta({ id: 7, numeroTexto: "PED-000007", estado: "PENDIENTE", hayAReponer: true });
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Aceptar" }));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Pedido aceptado", color: "warning", description: expect.stringMatching(/a reponer/i) }),
      ),
    );
  });

  it("si aceptar da 409 muestra el mensaje de la API", async () => {
    patchRespuesta = () =>
      respuesta({ error: { code: "CONFLICT", message: "El pedido está pendiente: no se puede aceptar" } }, 409);
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Aceptar" }));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ color: "danger", description: "El pedido está pendiente: no se puede aceptar" }),
      ),
    );
  });

  it("'Rechazar' abre un modal centrado y opaco que exige el motivo", async () => {
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Rechazar" }));

    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    const confirmar = within(modal).getByRole("button", { name: "Rechazar pedido" });
    expect(confirmar).toBeDisabled();

    await user.type(within(modal).getByLabelText(/motivo/i), "   ");
    expect(confirmar).toBeDisabled();
    expect(patchs()).toHaveLength(0);
  });

  it("rechaza con el motivo y cierra el modal", async () => {
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Rechazar" }));
    const modal = screen.getByTestId("modal");
    await user.type(within(modal).getByLabelText(/motivo/i), " Sin reparto en esa zona ");
    await user.click(within(modal).getByRole("button", { name: "Rechazar pedido" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoPatch()).toEqual({ id: 7, accion: "RECHAZAR", motivo: "Sin reparto en esa zona" });
    await waitFor(() => expect(screen.queryByTestId("modal")).not.toBeInTheDocument());
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Pedido rechazado", color: "success" }));
  });

  it("si rechazar falla deja el modal abierto con el mensaje", async () => {
    patchRespuesta = () =>
      respuesta({ error: { code: "CONFLICT", message: "El pedido cambió de estado" } }, 409);
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Rechazar" }));
    const modal = screen.getByTestId("modal");
    await user.type(within(modal).getByLabelText(/motivo/i), "No hay stock");
    await user.click(within(modal).getByRole("button", { name: "Rechazar pedido" }));

    expect(await within(modal).findByRole("alert")).toHaveTextContent("El pedido cambió de estado");
    expect(screen.getByTestId("modal")).toBeInTheDocument();
  });

  it("'Cambiar a retiro' se ofrece si el perfil permite retiro y manda RETIRO", async () => {
    patchRespuesta = () => respuesta({ id: 7, formaEntrega: "RETIRO" });
    const user = userEvent.setup();
    renderDetalle();

    await user.click(await screen.findByRole("button", { name: "Cambiar a retiro" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoPatch()).toEqual({ id: 7, accion: "CAMBIAR_FORMA_ENTREGA", formaEntrega: "RETIRO" });
  });

  it("si el perfil no permite retiro no ofrece 'Cambiar a retiro'", async () => {
    fetchMock.mockImplementation((url: string) =>
      url.startsWith("/api/portal-proveedor/perfil")
        ? respuesta({ ...PERFIL, perfil: { ...PERFIL.perfil, permiteRetiro: false } })
        : respuesta(detalle),
    );
    renderDetalle();

    await screen.findByRole("button", { name: "Aceptar" });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/portal-proveedor/perfil", expect.anything()),
    );
    expect(screen.queryByRole("button", { name: "Cambiar a retiro" })).not.toBeInTheDocument();
  });

  it("un pedido para retirar ofrece 'Cambiar a reparto'", async () => {
    detalle = { ...pedidoBase, formaEntrega: "RETIRO" };
    renderDetalle();

    expect(await screen.findByRole("button", { name: "Cambiar a reparto" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cambiar a retiro" })).not.toBeInTheDocument();
  });

  it("un pedido pendiente se puede rechazar pero no aceptar", async () => {
    detalle = { ...pedidoBase, estado: "PENDIENTE", estadoTexto: "Pendiente", motivoRevision: null };
    renderDetalle();

    expect(await screen.findByRole("button", { name: "Rechazar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceptar" })).not.toBeInTheDocument();
  });

  it("un pedido rechazado muestra el motivo y no tiene acciones", async () => {
    detalle = {
      ...pedidoBase,
      estado: "RECHAZADO",
      estadoTexto: "Rechazado",
      motivoRevision: null,
      motivoRechazo: "Sin reparto en esa zona",
    };
    renderDetalle();

    expect(await screen.findByText("Sin reparto en esa zona")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aceptar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rechazar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cambiar a/i })).not.toBeInTheDocument();
  });

  it("sin permiso de escritura no hay acciones", async () => {
    usuario.puedeEscribir = false;
    renderDetalle();

    await screen.findByRole("heading", { level: 1, name: "PED-000007" });
    expect(screen.queryByRole("button", { name: "Aceptar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rechazar" })).not.toBeInTheDocument();
  });

  describe("Generar venta (SPEC-PROV-006)", () => {
    it.each(["EN_REVISION", "PENDIENTE"])("en %s ofrece 'Generar venta' y abre el POS en modo pedido", async (estado) => {
      detalle = { ...pedidoBase, estado };
      const user = userEvent.setup();
      renderDetalle();

      await user.click(await screen.findByRole("button", { name: "Generar venta" }));

      expect(push).toHaveBeenCalledWith("/ventas?pedido=7");
    });

    it("sin permiso de escritura no hay 'Generar venta'", async () => {
      usuario.puedeEscribir = false;
      renderDetalle();

      await screen.findByRole("heading", { level: 1, name: "PED-000007" });
      expect(screen.queryByRole("button", { name: "Generar venta" })).not.toBeInTheDocument();
    });

    it("un pedido rechazado no ofrece 'Generar venta'", async () => {
      detalle = { ...pedidoBase, estado: "RECHAZADO", motivoRechazo: "No hay" };
      renderDetalle();

      await screen.findByText("No hay");
      expect(screen.queryByRole("button", { name: "Generar venta" })).not.toBeInTheDocument();
    });
  });

  describe("pedido facturado (SPEC-PROV-006)", () => {
    const venta = {
      comprobanteId: 99,
      numero: "0001-00000123",
      tipo: "Factura A",
      total: 21000,
      fecha: "2026-12-16T15:30:00.000Z",
      facturadoPor: "Juan Pérez",
      link: "https://puntox.test/f/abc",
      facturaPendiente: false,
    };
    const facturado = {
      ...pedidoBase,
      estado: "FACTURADO",
      estadoTexto: "Facturado",
      motivoRevision: null,
      detalleRevision: null,
      venta,
      textoAviso: "Tu pedido PED-000007 fue facturado. Factura: https://puntox.test/f/abc",
      renglones: [
        { ...pedidoBase.renglones[0], cantidadFacturada: 4 },
        { ...pedidoBase.renglones[1], cantidadFacturada: 1 },
        {
          ...pedidoBase.renglones[1],
          id: 3,
          articuloId: 12,
          descripcion: "Azúcar 1 kg",
          cantidad: 0,
          precioUnitario: 1500,
          subtotal: 0,
          cantidadFacturada: 2,
          agregadoAlFacturar: true,
        },
      ],
    };

    it("muestra la factura: tipo, número, total, fecha, quién facturó y el link", async () => {
      detalle = facturado;
      renderDetalle();

      expect(await screen.findByText("Factura A 0001-00000123")).toBeInTheDocument();
      expect(screen.getByText(/16\/12\/2026 12:30 · Facturado por Juan Pérez/)).toBeInTheDocument();
      expect(screen.getAllByText(/21\.000,00/).length).toBeGreaterThan(0);
      expect(screen.getByRole("link", { name: /ver factura/i })).toHaveAttribute("href", "https://puntox.test/f/abc");
      expect(screen.getByText("Facturado", { selector: "span" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Generar venta" })).not.toBeInTheDocument();
    });

    it("sin link no muestra 'Ver factura'", async () => {
      detalle = { ...facturado, venta: { ...venta, link: null } };
      renderDetalle();

      await screen.findByText("Factura A 0001-00000123");
      expect(screen.queryByRole("link", { name: /ver factura/i })).not.toBeInTheDocument();
    });

    it("con la factura pendiente explica que el aviso sale cuando esté autorizada y no ofrece compartir", async () => {
      detalle = { ...facturado, textoAviso: null, venta: { ...venta, facturaPendiente: true, link: null } };
      renderDetalle();

      expect(await screen.findByText(/se está autorizando\/corrigiendo en ARCA/i)).toBeInTheDocument();
      expect(screen.getByText(/el aviso sale cuando esté autorizada/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Compartir aviso" })).not.toBeInTheDocument();
    });

    it("la tabla muestra pedido frente a facturado, resalta diferencias y marca los agregados", async () => {
      detalle = facturado;
      renderDetalle();

      const fila1 = (await screen.findByText("Coca-Cola 2,25 L")).closest("tr") as HTMLElement;
      const celdas1 = within(fila1).getAllByRole("cell");
      expect(celdas1[1]).toHaveTextContent("4");
      expect(celdas1[2]).toHaveTextContent("4");
      expect(celdas1[2]).not.toHaveAttribute("data-diferencia");

      const fila2 = screen.getByText("Yerba 1 kg").closest("tr") as HTMLElement;
      const celdas2 = within(fila2).getAllByRole("cell");
      expect(celdas2[1]).toHaveTextContent("3");
      expect(celdas2[2]).toHaveTextContent("1");
      expect(celdas2[2]).toHaveAttribute("data-diferencia", "true");

      const fila3 = screen.getByText("Azúcar 1 kg").closest("tr") as HTMLElement;
      expect(within(fila3).getByText("Agregado")).toBeInTheDocument();
      expect(within(fila3).getAllByRole("cell")[2]).toHaveTextContent("2");
      expect(screen.getByRole("columnheader", { name: "Pedido" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "Facturado" })).toBeInTheDocument();
    });

    it("'Compartir aviso' abre WhatsApp con el texto codificado", async () => {
      detalle = facturado;
      const abrir = vi.spyOn(window, "open").mockImplementation(() => null);
      const user = userEvent.setup();
      renderDetalle();

      await user.click(await screen.findByRole("button", { name: "Compartir aviso" }));

      expect(abrir).toHaveBeenCalledWith(
        `https://wa.me/?text=${encodeURIComponent(facturado.textoAviso)}`,
        "_blank",
        "noopener,noreferrer",
      );
      abrir.mockRestore();
    });
  });

  describe("reserva (SPEC-PROV-006)", () => {
    const pendiente = { ...pedidoBase, estado: "PENDIENTE", estadoTexto: "Pendiente", motivoRevision: null };

    it("con la reserva vigente muestra hasta cuándo", async () => {
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-19T02:59:00.000Z", vencida: false } };
      renderDetalle();

      expect(await screen.findByText("Reserva hasta el 18/12")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Volver a reservar" })).not.toBeInTheDocument();
    });

    it("con la reserva vencida muestra la leyenda con la fecha en hora Argentina", async () => {
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-06T02:59:00.000Z", vencida: true } };
      renderDetalle();

      expect(await screen.findByText("Reserva vencida el 05/12")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Volver a reservar" })).toBeInTheDocument();
    });

    it("'Volver a reservar' manda VOLVER_A_RESERVAR y avisa que quedó reservado", async () => {
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-06T02:59:00.000Z", vencida: true } };
      patchRespuesta = () =>
        respuesta({
          estado: "PENDIENTE",
          id: 7,
          numeroTexto: "PED-000007",
          reservaVenceEn: "2026-12-19T02:59:00.000Z",
          renglones: [{ articuloId: 10, descripcion: "Coca-Cola 2,25 L", cantidad: 4, reservada: 4, aReponer: 0 }],
          hayAReponer: false,
        });
      const user = userEvent.setup();
      renderDetalle();

      await user.click(await screen.findByRole("button", { name: "Volver a reservar" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(cuerpoPatch()).toEqual({ id: 7, accion: "VOLVER_A_RESERVAR" });
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            color: "success",
            description: expect.stringContaining("hasta el 18/12"),
          }),
        ),
      );
    });

    it("si queda algo a reponer, el aviso lo lista", async () => {
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-06T02:59:00.000Z", vencida: true } };
      patchRespuesta = () =>
        respuesta({
          estado: "PENDIENTE",
          id: 7,
          numeroTexto: "PED-000007",
          reservaVenceEn: "2026-12-19T02:59:00.000Z",
          renglones: [
            { articuloId: 10, descripcion: "Coca-Cola 2,25 L", cantidad: 4, reservada: 4, aReponer: 0 },
            { articuloId: 11, descripcion: "Yerba 1 kg", cantidad: 3, reservada: 1, aReponer: 2 },
          ],
          hayAReponer: true,
        });
      const user = userEvent.setup();
      renderDetalle();

      await user.click(await screen.findByRole("button", { name: "Volver a reservar" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            color: "warning",
            description: "Quedó a reponer: Yerba 1 kg (2).",
          }),
        ),
      );
    });

    it("si la API da 409 muestra su mensaje", async () => {
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-06T02:59:00.000Z", vencida: true } };
      patchRespuesta = () =>
        respuesta({ error: { code: "CONFLICT", message: "La reserva del pedido no está vencida" } }, 409);
      const user = userEvent.setup();
      renderDetalle();

      await user.click(await screen.findByRole("button", { name: "Volver a reservar" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ color: "danger", description: "La reserva del pedido no está vencida" }),
        ),
      );
    });

    it("sin permiso de escritura no hay 'Volver a reservar'", async () => {
      usuario.puedeEscribir = false;
      detalle = { ...pendiente, reserva: { venceEn: "2026-12-06T02:59:00.000Z", vencida: true } };
      renderDetalle();

      expect(await screen.findByText("Reserva vencida el 05/12")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Volver a reservar" })).not.toBeInTheDocument();
    });
  });

  it("si el pedido no existe muestra el error de la API", async () => {
    fetchMock.mockImplementation((url: string) =>
      url.startsWith("/api/portal-proveedor/perfil")
        ? respuesta(PERFIL)
        : respuesta({ error: { code: "NOT_FOUND", message: "Pedido no encontrado" } }, 404),
    );
    renderDetalle();

    expect(await screen.findByRole("alert")).toHaveTextContent("Pedido no encontrado");
  });
});
