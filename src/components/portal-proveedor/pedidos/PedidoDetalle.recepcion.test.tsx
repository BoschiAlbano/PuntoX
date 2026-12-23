/**
 * Detalle del pedido del proveedor con la recepción de la tienda (SPEC-PROV-009, D10, D11, D14, D22):
 * "Recepción confirmada por la tienda el 05/12" o "Sin confirmar", el bloque "Diferencias informadas"
 * y las acciones "Aceptar con NC" y "Rechazar" con sus modales y permisos.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PedidoDetalle } from "./PedidoDetalle";
import { COMENTARIO_RECHAZO_DIFERENCIA_MAX } from "./RechazarDiferenciaModal";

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
    Modal: ({ children, isOpen, placement, backdrop, motionProps }: any) =>
      isOpen ? (
        <div
          data-testid="modal"
          data-placement={placement}
          data-backdrop={backdrop}
          data-motion={motionProps ? "si" : "no"}
        >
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

const recepcionBase = {
  confirmada: true,
  fecha: "2026-12-05T15:00:00.000Z",
  estadoDiferencia: null,
  comentarioRechazo: null,
  notaCreditoDiferenciaId: null,
};

const renglon = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  articuloId: 10 + id,
  codigo: 1000 + id,
  descripcion: id === 1 ? "Coca-Cola 2,25 L" : "Sprite 2,25 L",
  codigoBarra: "779",
  unidad: "Caja",
  unidadesPorBulto: 6,
  cantidad: 5,
  reservada: 0,
  aReponer: 0,
  precioUnitario: 6000,
  subtotal: 30000,
  cantidadFacturada: 5,
  agregadoAlFacturar: false,
  cantidadEntregada: 5,
  cantidadRecibida: 5,
  motivoRecepcion: null,
  comentarioRecepcion: null,
  ...extra,
});

const pedidoBase = {
  id: 7,
  numero: 7,
  numeroTexto: "PED-000007",
  estado: "ENTREGADO",
  estadoTexto: "Entregado",
  origen: "MARKETPLACE",
  resumen: { texto: "Entregado · Factura A" },
  cliente: { id: 41, nombre: "Almacén Don Pepe", direccion: "Belgrano 100", telefono: null, mail: null },
  tienda: { id: 90, nombre: "Almacén Don Pepe" },
  sucursalEntrega: null,
  deposito: { id: 1, nombre: "Casa Central" },
  condicionPago: "CTA_CTE",
  formaEntrega: "REPARTO",
  total: 60000,
  montoMinimoAplicado: 0,
  notasTienda: null,
  notasProveedor: null,
  motivoRevision: null,
  detalleRevision: null,
  motivoRechazo: null,
  fechaCreacion: "2026-12-01T15:30:00.000Z",
  fechaReserva: null,
  fechaAceptacion: null,
  creadoPor: { lado: "TIENDA", usuario: "Almacén Don Pepe" },
  aceptadoPor: null,
  reserva: { venceEn: null, vencida: false },
  venta: {
    comprobanteId: 55,
    numero: "0001-00000123",
    tipo: "Factura A",
    total: 60000,
    fecha: "2026-12-02T10:00:00.000Z",
    facturadoPor: "Juan Pérez",
    link: null,
    facturaPendiente: false,
  },
  textoAviso: null,
  recepcion: recepcionBase,
  renglones: [
    renglon(1, { cantidadRecibida: 4, motivoRecepcion: "ROTURA", comentarioRecepcion: "Dos cajas mojadas" }),
    renglon(2),
  ],
  lineaDeTiempo: [],
};

const informada = {
  ...pedidoBase,
  recepcion: { ...recepcionBase, estadoDiferencia: "INFORMADA" },
};

const fetchMock = vi.fn();
let detalle: Record<string, unknown>;
let respuestaPatch: () => Promise<unknown>;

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
const cuerpoPatch = () => JSON.parse(patchs()[0][1].body as string);
const lecturasDelDetalle = () =>
  fetchMock.mock.calls.filter(([url, init]) => !init?.method && String(url).startsWith("/api/portal-proveedor/pedidos?Id=7"));

describe("PedidoDetalle: recepción de la tienda", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.roles = [{ Tipo: "ADMINISTRADOR" }];
    usuario.permissions = [];
    detalle = pedidoBase;
    respuestaPatch = () => respuesta({});
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return respuestaPatch();
      if (url.startsWith("/api/portal-proveedor/perfil")) return respuesta({ perfil: { permiteRetiro: true } });
      if (url.startsWith("/api/caja/pendientes-entregas")) {
        return respuesta({ data: [], pagination: { total: 0, page: 1, limit: 100, totalPages: 1 } });
      }
      if (url.startsWith("/api/portal-proveedor/pedidos")) return respuesta(detalle);
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("estados del bloque", () => {
    it("sin confirmar: dice 'Sin confirmar' y no hay diferencias", async () => {
      detalle = { ...pedidoBase, recepcion: { ...recepcionBase, confirmada: false, fecha: null } };
      renderDetalle();

      expect(await screen.findByTestId("recepcion-sin-confirmar")).toHaveTextContent("Sin confirmar");
      expect(screen.queryByTestId("recepcion-confirmada")).not.toBeInTheDocument();
      expect(screen.queryByTestId("diferencias-informadas")).not.toBeInTheDocument();
    });

    it("también se muestra con el pedido en reparto", async () => {
      detalle = {
        ...pedidoBase,
        estado: "EN_REPARTO",
        estadoTexto: "En reparto",
        recepcion: { ...recepcionBase, confirmada: false, fecha: null },
      };
      renderDetalle();
      expect(await screen.findByTestId("recepcion-sin-confirmar")).toBeInTheDocument();
    });

    it("confirmada sin diferencia: 'Recepción confirmada por la tienda el 05/12'", async () => {
      detalle = { ...pedidoBase, renglones: [renglon(1), renglon(2)] };
      renderDetalle();

      expect(await screen.findByTestId("recepcion-confirmada")).toHaveTextContent(
        "Recepción confirmada por la tienda el 05/12",
      );
      expect(screen.getByTestId("recepcion-sin-diferencias")).toBeInTheDocument();
      expect(screen.queryByTestId("diferencias-informadas")).not.toBeInTheDocument();
      expect(screen.queryByTestId("aceptar-diferencia")).not.toBeInTheDocument();
    });

    it.each([
      ["un cliente que no usa PuntoX", { tienda: null }],
      ["un pedido todavía facturado", { estado: "FACTURADO", estadoTexto: "Facturado" }],
      ["un pedido anulado", { estado: "ANULADO", estadoTexto: "Anulado" }],
    ])("%s no muestra la recepción", async (_nombre, cambio) => {
      detalle = { ...pedidoBase, ...cambio };
      renderDetalle();
      await screen.findByRole("heading", { level: 1, name: "PED-000007" });
      expect(screen.queryByTestId("recepcion-tienda")).not.toBeInTheDocument();
    });

    it("INFORMADA: el bloque 'Diferencias informadas' con lo entregado, lo recibido, el motivo y el comentario", async () => {
      detalle = informada;
      renderDetalle();

      const bloque = await screen.findByTestId("diferencias-informadas");
      expect(within(bloque).getByRole("heading", { name: "Diferencias informadas" })).toBeInTheDocument();
      // Solo el renglón donde la tienda contó menos
      const fila = within(bloque).getByTestId("diferencia-1");
      expect(fila).toHaveTextContent("Coca-Cola 2,25 L");
      expect(fila).toHaveTextContent("5");
      expect(fila).toHaveTextContent("4");
      expect(fila).toHaveTextContent("Rotura");
      expect(fila).toHaveTextContent("Dos cajas mojadas");
      expect(within(bloque).queryByTestId("diferencia-2")).not.toBeInTheDocument();
      expect(within(bloque).getByRole("button", { name: "Aceptar con NC" })).toBeInTheDocument();
      expect(within(bloque).getByRole("button", { name: "Rechazar" })).toBeInTheDocument();
    });

    it("ACEPTADA con NC: 'Aceptada con nota de crédito', sin botones", async () => {
      detalle = { ...pedidoBase, recepcion: { ...recepcionBase, estadoDiferencia: "ACEPTADA", notaCreditoDiferenciaId: 90 } };
      renderDetalle();

      expect(await screen.findByTestId("diferencia-aceptada")).toHaveTextContent("Aceptada con nota de crédito");
      expect(screen.queryByTestId("aceptar-diferencia")).not.toBeInTheDocument();
      expect(screen.queryByTestId("rechazar-diferencia")).not.toBeInTheDocument();
    });

    it("ACEPTADA con el número de la NC: 'Aceptada con NC 0003-00000890'", async () => {
      detalle = {
        ...pedidoBase,
        recepcion: {
          ...recepcionBase,
          estadoDiferencia: "ACEPTADA",
          notaCreditoDiferenciaId: 90,
          notaCreditoDiferenciaNumero: "0003-00000890",
        },
      };
      renderDetalle();

      expect(await screen.findByTestId("diferencia-aceptada")).toHaveTextContent("Aceptada con NC 0003-00000890");
    });

    it("ACEPTADA sin NC todavía: 'NC está por emitir en la caja'", async () => {
      detalle = { ...pedidoBase, recepcion: { ...recepcionBase, estadoDiferencia: "ACEPTADA", notaCreditoDiferenciaId: null } };
      renderDetalle();
      expect(await screen.findByTestId("diferencia-aceptada")).toHaveTextContent(/NC está por emitir en la caja/);
    });

    it("RECHAZADA: muestra el comentario con el que se rechazó", async () => {
      detalle = {
        ...pedidoBase,
        recepcion: { ...recepcionBase, estadoDiferencia: "RECHAZADA", comentarioRechazo: "La caja salió sana, consta en la hoja" },
      };
      renderDetalle();

      const rechazada = await screen.findByTestId("diferencia-rechazada");
      expect(rechazada).toHaveTextContent("La caja salió sana, consta en la hoja");
      expect(screen.queryByTestId("aceptar-diferencia")).not.toBeInTheDocument();
    });
  });

  describe("permisos de los botones (D11)", () => {
    beforeEach(() => {
      detalle = informada;
      usuario.roles = [{ Tipo: "EMPLEADO" }];
    });

    it("con pedidos_b2b:set y ventas:set ve 'Aceptar con NC' y 'Rechazar'", async () => {
      usuario.permissions = ["pedidos_b2b:set", "ventas:set"];
      renderDetalle();
      expect(await screen.findByTestId("aceptar-diferencia")).toBeInTheDocument();
      expect(screen.getByTestId("rechazar-diferencia")).toBeInTheDocument();
    });

    it("sin ventas:set solo puede rechazar (la NC la emite el comercio con ese permiso)", async () => {
      usuario.permissions = ["pedidos_b2b:set"];
      renderDetalle();
      expect(await screen.findByTestId("rechazar-diferencia")).toBeInTheDocument();
      expect(screen.queryByTestId("aceptar-diferencia")).not.toBeInTheDocument();
    });

    it("sin pedidos_b2b:set no ve ningún botón, aunque tenga ventas:set", async () => {
      usuario.permissions = ["ventas:set"];
      renderDetalle();
      await screen.findByTestId("diferencias-informadas");
      expect(screen.queryByTestId("aceptar-diferencia")).not.toBeInTheDocument();
      expect(screen.queryByTestId("rechazar-diferencia")).not.toBeInTheDocument();
    });

    it("el administrador ve los dos", async () => {
      usuario.roles = [{ Tipo: "ADMINISTRADOR" }];
      renderDetalle();
      expect(await screen.findByTestId("aceptar-diferencia")).toBeInTheDocument();
      expect(screen.getByTestId("rechazar-diferencia")).toBeInTheDocument();
    });
  });

  describe("Aceptar con NC", () => {
    const abrir = async (user: ReturnType<typeof userEvent.setup>) => {
      detalle = informada;
      renderDetalle();
      await user.click(await screen.findByTestId("aceptar-diferencia"));
      return screen.getByTestId("modal");
    };

    it("es un modal centrado y opaco que pregunta si la mercadería volvió y explica la baja", async () => {
      const modal = await abrir(userEvent.setup());

      expect(modal).toHaveAttribute("data-placement", "center");
      expect(modal).toHaveAttribute("data-backdrop", "opaque");
      expect(modal).toHaveAttribute("data-motion", "si");
      expect(within(modal).getByText("¿La mercadería volvió a tu depósito?")).toBeInTheDocument();
      expect(within(modal).getByTestId("aceptar-diferencia-explicacion")).toHaveTextContent(/se registra la baja/i);
      expect(within(modal).getByTestId("aceptar-diferencia-aviso")).toHaveTextContent(/una nota de crédito/i);
      expect(patchs()).toHaveLength(0);
    });

    it("sin elegir Sí o No no se puede confirmar", async () => {
      const user = userEvent.setup();
      const modal = await abrir(user);

      expect(within(modal).getByRole("button", { name: "Aceptar con NC" })).toBeDisabled();
      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      expect(within(modal).getByRole("button", { name: "Aceptar con NC" })).toBeEnabled();
    });

    it("'Sí, volvió' manda volvioAlDeposito: true", async () => {
      respuestaPatch = () =>
        respuesta({ pedidoId: 7, estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: null, bajas: 0 });
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(cuerpoPatch()).toEqual({ id: 7, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: true });
      // El comercio nunca va en el cuerpo
      expect(JSON.stringify(cuerpoPatch())).not.toMatch(/tenant/i);
    });

    it("'No volvió' manda volvioAlDeposito: false y muestra la NC con ARCA y la baja", async () => {
      respuestaPatch = () =>
        respuesta({
          pedidoId: 7,
          estadoDiferencia: "ACEPTADA",
          notaCredito: {
            id: 90,
            numero: 15,
            total: 6000,
            esDevolucion: false,
            enviarAArca: true,
            fiscal: { estadoVisible: "Sí", mensaje: "ARCA autorizó la nota de crédito", cae: "123" },
          },
          pendiente: null,
          bajas: 1,
        });
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.click(within(modal).getByRole("radio", { name: /no volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(cuerpoPatch()).toEqual({ id: 7, accion: "ACEPTAR_DIFERENCIA", volvioAlDeposito: false });
      const resultado = await screen.findByTestId("resultado-diferencia");
      expect(within(resultado).getByTestId("diferencia-nc")).toHaveTextContent("Nota de crédito N.º 15 por $6.000");
      expect(within(resultado).getByTestId("diferencia-nc-arca")).toHaveTextContent("ARCA autorizó la nota de crédito");
      expect(within(resultado).getByTestId("diferencia-baja")).toBeInTheDocument();
      expect(within(resultado).queryByTestId("diferencia-por-emitir")).not.toBeInTheDocument();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Diferencia aceptada", color: "success" }));
    });

    it("si queda por emitir en la caja, lo dice en el resultado", async () => {
      respuestaPatch = () =>
        respuesta({
          pedidoId: 7,
          estadoDiferencia: "ACEPTADA",
          notaCredito: null,
          pendiente: { id: 31, esperaArca: false },
          bajas: 0,
        });
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      expect(await screen.findByTestId("diferencia-por-emitir")).toHaveTextContent("La NC quedó por emitir en la caja");
      expect(screen.queryByTestId("diferencia-nc")).not.toBeInTheDocument();
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Diferencia aceptada", color: "warning" }));
    });

    it("sin CAE en la factura, el 'por emitir' lo aclara", async () => {
      respuestaPatch = () =>
        respuesta({
          pedidoId: 7,
          estadoDiferencia: "ACEPTADA",
          notaCredito: null,
          pendiente: { id: 31, esperaArca: true },
          bajas: 0,
        });
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      expect(await screen.findByTestId("diferencia-por-emitir")).toHaveTextContent(/todavía no tiene CAE/);
    });

    it("con una factura de presupuesto o remito dice 'devolución'", async () => {
      detalle = { ...informada, venta: { ...pedidoBase.venta, tipo: "Presupuesto" } };
      const user = userEvent.setup();
      renderDetalle();
      await user.click(await screen.findByTestId("aceptar-diferencia"));
      expect(screen.getByTestId("aceptar-diferencia-aviso")).toHaveTextContent(/una devolución/i);
    });

    it("un error del servidor (409) sale en un toast, deja el modal abierto y refresca el detalle", async () => {
      respuestaPatch = () =>
        respuesta({ error: { code: "CONFLICT", message: "La diferencia ya fue resuelta" } }, 409);
      const user = userEvent.setup();
      const modal = await abrir(user);
      const antes = lecturasDelDetalle().length;

      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo aceptar la diferencia",
            description: "La diferencia ya fue resuelta",
            color: "danger",
          }),
        ),
      );
      expect(screen.getByTestId("modal")).toBeInTheDocument();
      expect(screen.queryByTestId("resultado-diferencia")).not.toBeInTheDocument();
      await waitFor(() => expect(lecturasDelDetalle().length).toBeGreaterThan(antes));
    });

    it("'Cancelar' cierra sin mandar nada", async () => {
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.click(within(modal).getByRole("button", { name: "Cancelar" }));

      expect(screen.queryByTestId("modal")).not.toBeInTheDocument();
      expect(patchs()).toHaveLength(0);
    });

    it("al aceptar refresca el detalle", async () => {
      respuestaPatch = () =>
        respuesta({ pedidoId: 7, estadoDiferencia: "ACEPTADA", notaCredito: null, pendiente: null, bajas: 0 });
      const user = userEvent.setup();
      const modal = await abrir(user);
      const antes = lecturasDelDetalle().length;

      await user.click(within(modal).getByRole("radio", { name: /sí, volvió/i }));
      await user.click(within(modal).getByRole("button", { name: "Aceptar con NC" }));

      await waitFor(() => expect(lecturasDelDetalle().length).toBeGreaterThan(antes));
    });
  });

  describe("Rechazar", () => {
    const abrir = async (user: ReturnType<typeof userEvent.setup>) => {
      detalle = informada;
      renderDetalle();
      await user.click(await screen.findByTestId("rechazar-diferencia"));
      return screen.getByTestId("modal");
    };

    it("es un modal centrado y opaco; sin comentario, o solo con espacios, no se puede rechazar", async () => {
      const user = userEvent.setup();
      const modal = await abrir(user);

      expect(modal).toHaveAttribute("data-placement", "center");
      expect(modal).toHaveAttribute("data-backdrop", "opaque");
      const boton = within(modal).getByRole("button", { name: "Rechazar la diferencia" });
      expect(boton).toBeDisabled();
      await user.type(within(modal).getByLabelText(/comentario/i), "    ");
      expect(boton).toBeDisabled();
      expect(patchs()).toHaveLength(0);
    });

    it("limita el comentario a 500 caracteres y muestra el contador", async () => {
      const user = userEvent.setup();
      const modal = await abrir(user);

      const campo = within(modal).getByLabelText(/comentario/i);
      expect(campo).toHaveAttribute("maxlength", String(COMENTARIO_RECHAZO_DIFERENCIA_MAX));
      await user.type(campo, "Hola");
      expect(within(modal).getByText(`4/${COMENTARIO_RECHAZO_DIFERENCIA_MAX}`)).toBeInTheDocument();
    });

    it("con comentario manda RECHAZAR_DIFERENCIA sin espacios de más, cierra y avisa", async () => {
      respuestaPatch = () => respuesta({ pedidoId: 7, estadoDiferencia: "RECHAZADA" });
      const user = userEvent.setup();
      const modal = await abrir(user);
      const antes = lecturasDelDetalle().length;

      await user.type(within(modal).getByLabelText(/comentario/i), "  La caja salió sana  ");
      await user.click(within(modal).getByRole("button", { name: "Rechazar la diferencia" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(cuerpoPatch()).toEqual({ id: 7, accion: "RECHAZAR_DIFERENCIA", comentario: "La caja salió sana" });
      await waitFor(() => expect(screen.queryByTestId("modal")).not.toBeInTheDocument());
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Diferencia rechazada", color: "success" }));
      await waitFor(() => expect(lecturasDelDetalle().length).toBeGreaterThan(antes));
    });

    it("un error del servidor (403) sale en un toast y conserva el comentario", async () => {
      respuestaPatch = () => respuesta({ error: { code: "FORBIDDEN", message: "No tenés permiso" } }, 403);
      const user = userEvent.setup();
      const modal = await abrir(user);

      await user.type(within(modal).getByLabelText(/comentario/i), "No corresponde");
      await user.click(within(modal).getByRole("button", { name: "Rechazar la diferencia" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({ title: "No se pudo rechazar la diferencia", description: "No tenés permiso", color: "danger" }),
        ),
      );
      expect(screen.getByTestId("modal")).toBeInTheDocument();
      expect(within(screen.getByTestId("modal")).getByLabelText(/comentario/i)).toHaveValue("No corresponde");
    });
  });
});
