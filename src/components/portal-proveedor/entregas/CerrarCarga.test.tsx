/**
 * "Cerrar carga": una fila por parada, cada una confirmada por separado, y los totales por medio
 * (SPEC-PROV-008, T11, D11, R1).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CerrarCarga } from "./CerrarCarga";
import type { DatosHoja, ParadaHoja, ResultadoEntrega } from "./tipos";

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const parada = (id: number, extra: Partial<ParadaHoja> = {}): ParadaHoja => ({
  paradaId: id,
  orden: id,
  pedido: { id: 30 + id, numero: `PED-0000${30 + id}`, numeroPedido: 30 + id },
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  direccion: null,
  localidad: null,
  telefono: null,
  comprobante: null,
  bultos: 4,
  renglones: [],
  condicionPago: "CONTRA_ENTREGA",
  montoACobrar: 50000,
  notas: null,
  resultado: "PENDIENTE",
  ...extra,
});

const datos = (paradas: ParadaHoja[], estado: "EN_CURSO" | "ARMADO" | "CERRADO" = "EN_CURSO"): DatosHoja => ({
  carga: {
    id: 15,
    numero: 15,
    fecha: "2026-12-15",
    estado,
    deposito: { id: 1, nombre: "Casa Central" },
    zona: null,
    vehiculo: null,
    chofer: null,
    observaciones: null,
    fechaSalida: null,
    fechaCierre: null,
  },
  totalPorArticulo: [],
  paradas,
});

const entrega = (pedidoId: number, extra: Partial<ResultadoEntrega> = {}): ResultadoEntrega => ({
  paradaId: pedidoId - 30,
  pedidoId,
  estadoPedido: "ENTREGADO",
  notaCredito: null,
  cobro: { aplicadoId: 1, aplicado: 50000, excedenteId: null, excedente: 0 },
  pendientes: [],
  bajas: 0,
  cargaCerrada: false,
  ...extra,
});

function renderCierre(paradas: ParadaHoja[], props: Partial<React.ComponentProps<typeof CerrarCarga>> = {}) {
  const onCargarDetalle = vi.fn();
  const onCobro = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const conProps = (cobros = props.cobros ?? []) => (
    <QueryClientProvider client={queryClient}>
      <CerrarCarga
        datos={datos(paradas)}
        puedeEscribir
        cobros={cobros}
        onCargarDetalle={onCargarDetalle}
        onCobro={onCobro}
        {...props}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(conProps());
  return { onCargarDetalle, onCobro, rerender: (cobros: React.ComponentProps<typeof CerrarCarga>["cobros"]) => rerender(conProps(cobros)) };
}

const patchs = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");
const cuerpoDe = (i: number) => JSON.parse(patchs()[i][1].body as string);

describe("CerrarCarga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(() => respuesta(entrega(31)));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("una fila por parada, con 'Cobrar $…' y 'Entregado' por defecto", () => {
    renderCierre([parada(1), parada(2, { condicionPago: "ANTICIPADO", montoACobrar: 0 })]);

    expect(screen.getByTestId("fila-cierre-1")).toHaveTextContent("Cobrar $50.000");
    expect(screen.getByTestId("fila-cierre-2")).toHaveTextContent("Pago anticipado");
    expect(screen.getByRole("button", { name: /resultado de la parada 1/i })).toHaveTextContent("Entregado");
    // En contra entrega, por defecto "Efectivo por el total"; en anticipado no hay cobro
    expect(screen.getByRole("button", { name: /cobro de la parada 1/i })).toHaveTextContent("Efectivo por el total");
    expect(screen.queryByRole("button", { name: /cobro de la parada 2/i })).not.toBeInTheDocument();
  });

  it("confirmar una fila marca la parada como entregada con el cobro en efectivo por el total", async () => {
    const user = userEvent.setup();
    const { onCobro } = renderCierre([parada(1)]);

    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoDe(0)).toEqual({
      accion: "MARCAR",
      paradaId: 1,
      resultado: "ENTREGADO",
      cobro: { monto: 50000, formasPago: [{ tipoPago: 1, monto: 50000 }] },
    });
    expect(await screen.findByTestId("resultado-entrega")).toBeInTheDocument();
    expect(onCobro).toHaveBeenCalledWith({ paradaId: 1, formasPago: [{ tipoPago: 1, monto: 50000 }] });
  });

  it("con cuenta corriente arranca en 'No cobrado' y no manda cobro", async () => {
    const user = userEvent.setup();
    const { onCobro } = renderCierre([parada(1, { condicionPago: "CTA_CTE" })]);

    expect(screen.getByRole("button", { name: /cobro de la parada 1/i })).toHaveTextContent("No cobrado");
    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoDe(0)).toEqual({ accion: "MARCAR", paradaId: 1, resultado: "ENTREGADO" });
    expect(onCobro).not.toHaveBeenCalled();
  });

  it("se puede elegir transferencia por el total", async () => {
    const user = userEvent.setup();
    renderCierre([parada(1)]);

    await user.click(screen.getByRole("button", { name: /cobro de la parada 1/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Transferencia por el total"));
    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoDe(0).cobro).toEqual({ monto: 50000, formasPago: [{ tipoPago: 5, monto: 50000 }] });
  });

  it("se puede elegir cheque por el total", async () => {
    const user = userEvent.setup();
    renderCierre([parada(1)]);

    await user.click(screen.getByRole("button", { name: /cobro de la parada 1/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Cheque por el total"));
    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));

    await waitFor(() => expect(patchs()).toHaveLength(1));
    expect(cuerpoDe(0).cobro).toEqual({ monto: 50000, formasPago: [{ tipoPago: 3, monto: 50000 }] });
  });

  it("una fila que falla no frena a las demás: muestra su error y la otra se confirma", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: { body?: string }) => {
      const { paradaId } = JSON.parse(init?.body ?? "{}");
      if (paradaId === 1) return respuesta({ error: { message: "Ya estaba marcada por Ana Gómez" } }, 409);
      return respuesta(entrega(32));
    });
    const user = userEvent.setup();
    renderCierre([parada(1), parada(2)]);

    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1. Cliente 1: Ya estaba marcada por Ana Gómez");

    // La fila con error sigue disponible y la otra se puede confirmar
    expect(screen.getByRole("button", { name: "Confirmar la parada 1" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Confirmar la parada 2" }));
    await waitFor(() => expect(patchs()).toHaveLength(2));
    expect(cuerpoDe(1).paradaId).toBe(2);
    expect(await screen.findAllByTestId("resultado-entrega")).toHaveLength(1);
  });

  it("muestra la NC y el pendiente para la caja de la fila confirmada", async () => {
    fetchMock.mockImplementation(() =>
      respuesta(
        entrega(31, {
          cobro: null,
          pendientes: [{ id: 3, tipo: "COBRO_POR_REGISTRAR", esperaArca: false }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderCierre([parada(1)]);

    await user.click(screen.getByRole("button", { name: "Confirmar la parada 1" }));

    expect(await screen.findByTestId("resultado-pendientes")).toHaveTextContent("El cobro quedó pendiente para la caja.");
  });

  it("un parcial o un no entregado se cargan con el formulario completo", async () => {
    const user = userEvent.setup();
    const { onCargarDetalle } = renderCierre([parada(1)]);

    await user.click(screen.getByRole("button", { name: /resultado de la parada 1/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Entregado parcial"));

    expect(screen.queryByRole("button", { name: "Confirmar la parada 1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cobro de la parada 1/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cargar el detalle de la parada 1" }));

    expect(onCargarDetalle).toHaveBeenCalledWith(expect.objectContaining({ paradaId: 1 }), "ENTREGADO_PARCIAL");
    expect(patchs()).toHaveLength(0);
  });

  it("las paradas ya marcadas figuran con su resultado y sin acciones", () => {
    renderCierre([parada(1, { resultado: "ENTREGADO_PARCIAL", montoACobrar: 20000 }), parada(2, { resultado: "NO_ENTREGADO" })]);

    expect(within(screen.getByTestId("fila-cierre-1")).getByText("Entregado parcial")).toBeInTheDocument();
    expect(within(screen.getByTestId("fila-cierre-2")).getByText("No entregado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /confirmar la parada/i })).not.toBeInTheDocument();
  });

  it("los totales: efectivo a rendir, transferencias, lo sin cobrar y las paradas sin resultado", () => {
    renderCierre(
      [
        parada(1, { resultado: "ENTREGADO", montoACobrar: 20000 }),
        parada(2, { resultado: "ENTREGADO", montoACobrar: 0 }),
        parada(3, { montoACobrar: 30000 }),
      ],
      {
        cobros: [
          { paradaId: 1, formasPago: [{ tipoPago: 1, monto: 512000 }] },
          { paradaId: 2, formasPago: [{ tipoPago: 5, monto: 80000 }, { tipoPago: 3, monto: 150000 }] },
        ],
      },
    );

    const totales = within(screen.getByTestId("totales-carga"));
    expect(totales.getByText("Efectivo a rendir").nextElementSibling).toHaveTextContent("$512.000");
    expect(totales.getByText("Transferencias").nextElementSibling).toHaveTextContent("$80.000");
    expect(totales.getByText("Cheques").nextElementSibling).toHaveTextContent("$150.000");
    expect(totales.getByText("1 cheque")).toBeInTheDocument();
    expect(totales.getByText(/Sin cobrar/).nextElementSibling).toHaveTextContent("$20.000");
    expect(totales.getByText("Paradas sin resultado").nextElementSibling).toHaveTextContent("1 parada");
    expect(totales.getByText(/A cobrar: \$30\.000/)).toBeInTheDocument();
  });

  it("con la carga cerrada avisa y no deja marcar", () => {
    renderCierre([parada(1, { resultado: "ENTREGADO" })], { datos: datos([parada(1, { resultado: "ENTREGADO" })], "CERRADO") });
    expect(screen.getByRole("status")).toHaveTextContent("La carga está cerrada");
  });

  it("si la carga no salió, avisa que hay que marcar 'Salió'", () => {
    renderCierre([parada(1)], { datos: datos([parada(1)], "ARMADO") });
    expect(screen.getByRole("note")).toHaveTextContent(/marcala como "Salió"/);
    expect(screen.getByRole("button", { name: "Confirmar la parada 1" })).toBeDisabled();
  });

  it("sin permiso de escritura no hay nada para confirmar", () => {
    renderCierre([parada(1)], { puedeEscribir: false });
    expect(screen.getByRole("button", { name: "Confirmar la parada 1" })).toBeDisabled();
  });
});

describe("medios deshabilitados (SPEC-PAGO-001)", () => {
  it("sin Efectivo, la fila arranca en 'No cobrado' y ofrece solo los habilitados", async () => {
    vi.stubGlobal("fetch", vi.fn(() => respuesta({ habilitados: [5], porDefecto: { venta: 5, compra: 5 }, tarjetas: [], plataformas: [] })));
    renderCierre([parada(1)]);
    const cobro = () => screen.getByRole("button", { name: /cobro de la parada 1/i });
    await waitFor(() => expect(cobro()).toHaveTextContent("No cobrado"));
    await userEvent.setup().click(cobro());
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "No cobrado",
      expect.stringContaining("Transferencia"),
    ]);
    vi.unstubAllGlobals();
  });
});
