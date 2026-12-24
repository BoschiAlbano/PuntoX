/**
 * Formulario de una entrega: parada y "Entregar en el local" (SPEC-PROV-008, T11, D5 a D8, D15, D18).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FormularioEntregaModal, type DestinoEntrega } from "./FormularioEntrega";
import type { RenglonParada, ResultadoEntrega } from "./tipos";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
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

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const COCA: RenglonParada = { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 5 };
const SPRITE: RenglonParada = { detalleId: 12, articuloId: 2, descripcion: "Sprite", unidad: "Caja", cantidadFacturada: 3 };

const parada: DestinoEntrega = {
  tipo: "PARADA",
  paradaId: 77,
  pedidoId: 9,
  numero: "PED-000009",
  cliente: "Almacén Don Pepe",
  condicionPago: "CONTRA_ENTREGA",
  montoACobrar: 124630,
};

const local: DestinoEntrega = { ...parada, tipo: "LOCAL", paradaId: undefined };

const resultadoBase: ResultadoEntrega = {
  paradaId: 77,
  pedidoId: 9,
  estadoPedido: "ENTREGADO",
  notaCredito: null,
  cobro: { aplicadoId: 1, aplicado: 124630, excedenteId: null, excedente: 0 },
  pendientes: [],
  bajas: 0,
  cargaCerrada: false,
};

function renderForm(props: Partial<React.ComponentProps<typeof FormularioEntregaModal>> = {}) {
  const onClose = vi.fn();
  const onHecho = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <FormularioEntregaModal
        destino={parada}
        renglones={[COCA, SPRITE]}
        onClose={onClose}
        onHecho={onHecho}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { onClose, onHecho };
}

const llamadasAlServidor = () => fetchMock.mock.calls.filter(([, init]) => init?.method);
const cuerpoEnviado = () => JSON.parse(llamadasAlServidor()[0][1].body as string);

describe("FormularioEntregaModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(() => respuesta(resultadoBase));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("es un modal centrado y opaco", () => {
    renderForm();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
    expect(modal).toHaveAttribute("data-motion", "si");
  });

  it("sin destino no se muestra", () => {
    renderForm({ destino: null });
    expect(screen.queryByTestId("modal")).not.toBeInTheDocument();
  });

  it("en contra entrega arranca con el cobro en efectivo por el total", async () => {
    const user = userEvent.setup();
    const { onHecho } = renderForm();

    expect(screen.getByText(/Contra entrega · Cobrar \$124\.630/)).toBeInTheDocument();
    expect(screen.getByLabelText("Efectivo")).toHaveValue("124630");

    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
    const [url, init] = llamadasAlServidor()[0];
    expect(url).toBe("/api/portal-proveedor/entregas/paradas");
    expect(init.method).toBe("PATCH");
    expect(cuerpoEnviado()).toEqual({
      accion: "MARCAR",
      paradaId: 77,
      resultado: "ENTREGADO",
      cobro: { monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] },
    });
    // Nunca va el comercio ni el monto que calcula el servidor
    expect(JSON.stringify(cuerpoEnviado())).not.toMatch(/tenant/i);
    expect(await screen.findByTestId("resultado-entrega")).toBeInTheDocument();
    expect(onHecho).toHaveBeenCalledWith(
      expect.objectContaining({ cobro: { monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] } }),
    );
  });

  it("con 'No cobrado' no manda cobro", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("checkbox", { name: "Registrar cobro" }));
    expect(screen.getByText(/lo que falta queda en la cuenta corriente/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
    expect(cuerpoEnviado()).toEqual({ accion: "MARCAR", paradaId: 77, resultado: "ENTREGADO" });
  });

  it("avisa el cobro mayor: 'La factura debe $124.630: los $5.370 restantes van a cuenta'", async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.queryByTestId("aviso-cobro-mayor")).not.toBeInTheDocument();
    const efectivo = screen.getByLabelText("Efectivo");
    await user.clear(efectivo);
    await user.type(efectivo, "130000");

    expect(screen.getByTestId("aviso-cobro-mayor")).toHaveTextContent(
      "La factura debe $124.630: los $5.370 restantes van a cuenta",
    );
  });

  it("suma efectivo y transferencia para el aviso y para el cobro", async () => {
    const user = userEvent.setup();
    renderForm();

    const efectivo = screen.getByLabelText("Efectivo");
    await user.clear(efectivo);
    await user.type(efectivo, "100000");
    await user.type(screen.getByLabelText("Transferencia"), "30000");

    expect(screen.getByText(/Total cobrado:/)).toHaveTextContent("$130.000");
    expect(screen.getByTestId("aviso-cobro-mayor")).toHaveTextContent("$5.370");

    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));
    await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
    expect(cuerpoEnviado().cobro).toEqual({
      monto: 130000,
      formasPago: [
        { tipoPago: 1, monto: 100000 },
        { tipoPago: 5, monto: 30000 },
      ],
    });
  });

  it("con pago anticipado no hay bloque de cobro", () => {
    renderForm({ destino: { ...parada, condicionPago: "ANTICIPADO", montoACobrar: 0 } });
    expect(screen.queryByRole("region", { name: "Cobro" })).not.toBeInTheDocument();
    expect(screen.getByText(/ya está cobrado/i)).toBeInTheDocument();
  });

  it("un entregado parcial pide cantidad y motivo de cada diferencia y manda la NC por la diferencia", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("radio", { name: "Entregado parcial" }));
    // En un parcial el cobro arranca en "No cobrado": el saldo después de la NC lo calcula el servidor
    expect(screen.getByRole("checkbox", { name: "Registrar cobro" })).not.toBeChecked();

    const cantidad = screen.getByLabelText("Entregó de Coca-Cola");
    await user.clear(cantidad);
    await user.type(cantidad, "3");

    // Sin motivo no se confirma
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));
    expect(await screen.findByRole("alert")).toHaveTextContent('Falta el motivo de la diferencia de "Coca-Cola"');
    expect(llamadasAlServidor()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: /motivo de la diferencia de coca-cola/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Rotura"));
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
    expect(cuerpoEnviado()).toEqual({
      accion: "MARCAR",
      paradaId: 77,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 11, cantidadEntregada: 3, motivo: "ROTURA" }],
    });
  });

  it("con 0,355 facturados, entregar 0,355 no marca diferencia y 0,350 sí (SPEC-STOCK-002, A7)", async () => {
    const user = userEvent.setup();
    renderForm({ renglones: [{ ...COCA, cantidadFacturada: 0.355 }] });

    await user.click(screen.getByRole("radio", { name: "Entregado parcial" }));
    const motivo = () => screen.queryByRole("button", { name: /motivo de la diferencia de coca-cola/i });
    expect(screen.getByText(/Facturado: 0,355/)).toBeInTheDocument();
    expect(motivo()).not.toBeInTheDocument();

    const cantidad = screen.getByLabelText("Entregó de Coca-Cola");
    await user.clear(cantidad);
    await user.type(cantidad, "0,350");
    expect(motivo()).toBeInTheDocument();
  });

  it("muestra la NC con el resultado de ARCA y lo que quedó pendiente para la caja", async () => {
    fetchMock.mockImplementation(() =>
      respuesta({
        ...resultadoBase,
        estadoPedido: "ENTREGADO_PARCIAL",
        cobro: null,
        notaCredito: {
          id: 5,
          numero: 33,
          total: 24000,
          esDevolucion: false,
          enviarAArca: true,
          fiscal: { estadoVisible: "Por verificar", mensaje: "No se sabe si ARCA la autorizó. Verificala desde Caja." },
        },
        pendientes: [{ id: 8, tipo: "COBRO_POR_REGISTRAR", esperaArca: false }],
        bajas: 1,
        cargaCerrada: true,
      }),
    );
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    const nc = await screen.findByTestId("resultado-nc");
    expect(nc).toHaveTextContent("Nota de crédito N.º 33 por $24.000");
    expect(within(nc).getByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "Por verificar");
    expect(screen.getByTestId("resultado-arca")).toHaveTextContent("No se sabe si ARCA la autorizó");
    expect(screen.getByTestId("resultado-pendientes")).toHaveTextContent("El cobro quedó pendiente para la caja.");
    expect(screen.getByText(/1 baja de stock/)).toBeInTheDocument();
    expect(screen.getByText(/La carga se cerró/)).toBeInTheDocument();
  });

  it("una devolución con presupuesto dice 'Devolución' y la NC pendiente dice que quedó para la caja", async () => {
    fetchMock.mockImplementation(() =>
      respuesta({
        ...resultadoBase,
        estadoPedido: "ENTREGADO_PARCIAL",
        cobro: null,
        notaCredito: null,
        pendientes: [{ id: 1, tipo: "NC_POR_EMITIR", esperaArca: false }],
      }),
    );
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    expect(await screen.findByTestId("resultado-pendientes")).toHaveTextContent("La NC quedó pendiente para la caja.");
    expect(screen.queryByTestId("resultado-nc")).not.toBeInTheDocument();
  });

  it("'No entregado' pide el motivo y no tiene cobro", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("radio", { name: "No entregado" }));
    expect(screen.queryByRole("region", { name: "Cobro" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Marcar no entregado" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Indicá por qué no se entregó");

    await user.click(screen.getByRole("button", { name: /motivo de la no entrega/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("No atendió"));
    await user.click(screen.getByRole("button", { name: "Marcar no entregado" }));

    await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
    expect(cuerpoEnviado()).toEqual({
      accion: "MARCAR",
      paradaId: 77,
      resultado: "NO_ENTREGADO",
      motivoNoEntrega: "NO_ATENDIO",
    });
  });

  it("muestra el error del servidor y deja reintentar", async () => {
    fetchMock.mockImplementation(() =>
      respuesta({ error: { message: "Ya estaba marcada por Juan Pérez" } }, 409),
    );
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ya estaba marcada por Juan Pérez");
    expect(screen.getByRole("button", { name: "Confirmar la parada" })).toBeEnabled();
  });

  describe("entregar en el local", () => {
    it("no ofrece 'No entregado', pide quién retiró y manda el pedido al endpoint del local", async () => {
      const user = userEvent.setup();
      renderForm({ destino: local });

      expect(screen.getByText("Entregar en el local", { selector: "span" })).toBeInTheDocument();
      expect(screen.queryByRole("radio", { name: "No entregado" })).not.toBeInTheDocument();

      await user.type(screen.getByLabelText("Retiró (opcional)"), "Juan");
      await user.click(screen.getByRole("button", { name: "Confirmar la entrega" }));

      await waitFor(() => expect(llamadasAlServidor()).toHaveLength(1));
      const [url, init] = llamadasAlServidor()[0];
      expect(url).toBe("/api/portal-proveedor/entregas/local");
      expect(init.method).toBe("POST");
      expect(cuerpoEnviado()).toEqual({
        pedidoId: 9,
        resultado: "ENTREGADO",
        cobro: { monto: 124630, formasPago: [{ tipoPago: 1, monto: 124630 }] },
        retiroNombre: "Juan",
      });
    });

    it("un parcial sin renglones cargados no se puede confirmar", async () => {
      const user = userEvent.setup();
      renderForm({ destino: local, renglones: undefined, renglonesEstado: "error" });

      await user.click(screen.getByRole("radio", { name: "Entregado parcial" }));

      expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar los renglones");
      expect(screen.getByRole("button", { name: "Confirmar la entrega" })).toBeDisabled();
    });
  });
});

describe("medios deshabilitados (SPEC-PAGO-001)", () => {
  it("no los ofrece ni cuenta su importe", async () => {
    vi.stubGlobal("fetch", vi.fn(() => respuesta({ habilitados: [5], porDefecto: { venta: 5, compra: 5 }, tarjetas: [], plataformas: [] })));
    renderForm();
    await waitFor(() => expect(screen.queryByLabelText("Efectivo")).not.toBeInTheDocument());
    expect(screen.queryByLabelText("Cheque")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Transferencia")).toHaveValue("");
    expect(screen.getByText(/Total cobrado/)).toHaveTextContent("$0");
    vi.unstubAllGlobals();
  });
});
