/**
 * Caja › Cobros › "Pendientes de entregas" (SPEC-PROV-008, D15, CAJA-6, PD9, T12): la lista de
 * NC por emitir y cobros por registrar de la sucursal activa y su resolución con la caja abierta.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PendientesDeEntregas } from "./PendientesDeEntregas";

const { addToast, caja } = vi.hoisted(() => ({
  addToast: vi.fn(),
  caja: { abierta: true },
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
vi.mock("@/hooks/useCaja", () => ({ useCaja: () => ({ isCajaAbierta: caja.abierta }) }));

const pendiente = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  tipo: "NC_POR_EMITIR",
  estado: "PENDIENTE",
  pedidoId: 100 + id,
  numeroPedido: `PED-${String(100 + id).padStart(6, "0")}`,
  cliente: `Cliente ${id}`,
  paradaId: id,
  datos: {
    tipo: "nota-credito",
    comprobanteOrigenId: 9,
    renglones: [{ descripcion: "Coca-Cola 2,25 L", cantidad: 2, motivo: "ROTURA" }],
  },
  esperaArca: false,
  fechaCreacion: "2026-12-16T18:00:00.000Z",
  fechaResuelto: null,
  comprobanteId: null,
  ...extra,
});

const cobro = (id: number, extra: Record<string, unknown> = {}) =>
  pendiente(id, {
    tipo: "COBRO_POR_REGISTRAR",
    datos: {
      monto: 124630,
      formasPago: [
        { tipoPago: 1, monto: 100000 },
        { tipoPago: 5, monto: 24630 },
      ],
      facturaImputadaId: 9,
      clienteId: 3,
    },
    ...extra,
  });

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });
const lista = (data: unknown[]) => ({ data, pagination: { total: data.length, page: 1, limit: 20, totalPages: 1 } });

const fetchMock = vi.fn();
let pendientes: unknown[];
let respuestaPatch: () => Promise<unknown>;

function renderPantalla() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PendientesDeEntregas />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);
const patchs = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("PendientesDeEntregas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    caja.abierta = true;
    pendientes = [pendiente(1), cobro(2), pendiente(3, { esperaArca: true })];
    respuestaPatch = () =>
      respuesta({
        pendienteId: 1,
        tipo: "NC_POR_EMITIR",
        pedidoId: 101,
        notaCredito: {
          id: 70,
          numero: 8,
          total: 12000,
          esDevolucion: false,
          enviarAArca: true,
          fiscal: { estadoVisible: "Sí", mensaje: "ARCA autorizó la nota de crédito" },
        },
        cobro: null,
        bajas: 1,
      });
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return respuestaPatch();
      if (url.startsWith("/api/caja/pendientes-entregas")) return respuesta(lista(pendientes));
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pide los pendientes de la sucursal activa que esperan", async () => {
    renderPantalla();
    await tabla().findByText("PED-000101");
    const url = String(fetchMock.mock.calls.find(([u]) => String(u).startsWith("/api/caja/pendientes-entregas"))![0]);
    expect(url).toContain("estado=PENDIENTE");
    expect(url).toContain("limit=20");
  });

  it("lista el tipo, el pedido, el cliente y el detalle de cada pendiente", async () => {
    renderPantalla();

    const nc = (await tabla().findByText("PED-000101")).closest("tr") as HTMLElement;
    expect(within(nc).getByText("NC por emitir")).toBeInTheDocument();
    expect(within(nc).getByText("Cliente 1")).toBeInTheDocument();
    expect(within(nc).getByText("2 × Coca-Cola 2,25 L")).toBeInTheDocument();
    expect(within(nc).queryByText("Esperando ARCA")).not.toBeInTheDocument();

    const co = tabla().getByText("PED-000102").closest("tr") as HTMLElement;
    expect(within(co).getByText("Cobro por registrar")).toBeInTheDocument();
    expect(within(co).getByText("$124.630 (Efectivo $100.000 + Transferencia $24.630)")).toBeInTheDocument();
  });

  it("una NC que espera a ARCA lo dice y no se puede resolver", async () => {
    renderPantalla();

    const fila = (await tabla().findByText("PED-000103")).closest("tr") as HTMLElement;
    expect(within(fila).getByText("Esperando ARCA")).toBeInTheDocument();
    expect(within(fila).getByRole("button", { name: /resolver/i })).toBeDisabled();
  });

  it("sin caja abierta avisa y no deja resolver", async () => {
    caja.abierta = false;
    renderPantalla();

    expect(await screen.findByTestId("aviso-caja-cerrada")).toHaveTextContent("abrir la caja");
    const fila = (await tabla().findByText("PED-000101")).closest("tr") as HTMLElement;
    expect(within(fila).getByRole("button", { name: /resolver/i })).toBeDisabled();
  });

  it("sin pendientes muestra el estado vacío", async () => {
    pendientes = [];
    renderPantalla();
    expect((await screen.findAllByText("No hay pendientes de entregas en esta sucursal")).length).toBeGreaterThan(0);
  });

  it("si la API falla muestra su mensaje", async () => {
    fetchMock.mockImplementation(() =>
      respuesta({ error: { code: "VALIDATION_ERROR", message: "Elegí la sucursal para ver los pendientes de entregas" } }, 400),
    );
    renderPantalla();
    await waitFor(() =>
      expect(
        screen.getAllByRole("alert").some((a) => a.textContent?.includes("Elegí la sucursal para ver los pendientes")),
      ).toBe(true),
    );
  });

  it("busca por pedido, cliente o tipo entre los de la página", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await tabla().findByText("PED-000101");

    await user.type(screen.getAllByRole("textbox")[0], "cobro");

    await waitFor(() => expect(tabla().queryByText("PED-000101")).not.toBeInTheDocument());
    expect(tabla().getByText("PED-000102")).toBeInTheDocument();
  });

  describe("resolver una NC por emitir", () => {
    it("abre un modal centrado con lo que se va a emitir y no manda nada hasta confirmar", async () => {
      const user = userEvent.setup();
      renderPantalla();

      await user.click((await screen.findAllByRole("button", { name: "Resolver NC por emitir de PED-000101" }))[0]);

      const modal = screen.getByTestId("modal");
      expect(modal).toHaveAttribute("data-placement", "center");
      expect(modal).toHaveAttribute("data-backdrop", "opaque");
      expect(within(modal).getByTestId("detalle-pendiente")).toHaveTextContent("2 × Coca-Cola 2,25 L");
      expect(patchs()).toHaveLength(0);
    });

    it("manda RESOLVER sin datos y muestra la NC con lo que dijo ARCA y la baja", async () => {
      const user = userEvent.setup();
      renderPantalla();
      await user.click((await screen.findAllByRole("button", { name: "Resolver NC por emitir de PED-000101" }))[0]);
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Emitir nota de crédito" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(patchs()[0][0]).toBe("/api/caja/pendientes-entregas");
      expect(JSON.parse(patchs()[0][1].body)).toEqual({ id: 1, accion: "RESOLVER" });

      const resultado = await screen.findByTestId("resultado-pendiente");
      expect(within(resultado).getByTestId("pendiente-nc")).toHaveTextContent("Nota de crédito N.º 8 por $12.000");
      expect(within(resultado).getByTestId("pendiente-nc-arca")).toHaveTextContent("ARCA autorizó la nota de crédito");
      expect(resultado).toHaveTextContent("Se registró 1 baja de stock");
      expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Nota de crédito emitida", color: "success" }));
    });

    it("una falla de ARCA no es un éxito: se muestra en amarillo", async () => {
      respuestaPatch = () =>
        respuesta({
          pendienteId: 1, tipo: "NC_POR_EMITIR", pedidoId: 101, bajas: 0, cobro: null,
          notaCredito: {
            id: 70, numero: 8, total: 12000, esDevolucion: false, enviarAArca: true,
            fiscal: { estadoVisible: "Por verificar", mensaje: "No se sabe si ARCA la autorizó" },
          },
        });
      const user = userEvent.setup();
      renderPantalla();
      await user.click((await screen.findAllByRole("button", { name: "Resolver NC por emitir de PED-000101" }))[0]);
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Emitir nota de crédito" }));

      const nc = await screen.findByTestId("pendiente-nc");
      expect(nc).toHaveClass("border-amber-200");
      expect(within(nc).getByTestId("estado-fiscal-chip")).toHaveAttribute("data-estado", "Por verificar");
    });

    it("si no hay caja abierta en el servidor (400) muestra el mensaje en el modal", async () => {
      respuestaPatch = () =>
        respuesta({ error: { code: "VALIDATION_ERROR", message: "Necesitás una caja abierta en esta sucursal" } }, 400);
      const user = userEvent.setup();
      renderPantalla();
      await user.click((await screen.findAllByRole("button", { name: "Resolver NC por emitir de PED-000101" }))[0]);
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Emitir nota de crédito" }));

      expect(await within(screen.getByTestId("modal")).findByRole("alert")).toHaveTextContent(
        "Necesitás una caja abierta en esta sucursal",
      );
      expect(screen.queryByTestId("resultado-pendiente")).not.toBeInTheDocument();
    });

    it("al resolver, vuelve a pedir la lista", async () => {
      const user = userEvent.setup();
      renderPantalla();
      await user.click((await screen.findAllByRole("button", { name: "Resolver NC por emitir de PED-000101" }))[0]);
      const antes = fetchMock.mock.calls.filter(([u, i]) => String(u).startsWith("/api/caja/pendientes-entregas") && !i?.method).length;
      pendientes = [cobro(2)];
      await user.click(within(screen.getByTestId("modal")).getByRole("button", { name: "Emitir nota de crédito" }));

      await screen.findByTestId("resultado-pendiente");
      await waitFor(() =>
        expect(
          fetchMock.mock.calls.filter(([u, i]) => String(u).startsWith("/api/caja/pendientes-entregas") && !i?.method).length,
        ).toBeGreaterThan(antes),
      );
      await waitFor(() => expect(tabla().queryByText("PED-000101")).not.toBeInTheDocument());
    });
  });

  describe("resolver un cobro por registrar", () => {
    const abrirCobro = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click((await screen.findAllByRole("button", { name: "Resolver Cobro por registrar de PED-000102" }))[0]);
      return screen.getByTestId("modal");
    };

    it("muestra los medios con sus montos y el total", async () => {
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);

      expect(within(modal).getByLabelText("Efectivo")).toHaveValue("100000");
      expect(within(modal).getByLabelText("Transferencia")).toHaveValue("24630");
      expect(within(modal).getByTestId("total-cobro-pendiente")).toHaveTextContent("Total a registrar: $124.630");
    });

    it("sin corregir nada manda RESOLVER sin datos (se usa lo guardado)", async () => {
      respuestaPatch = () =>
        respuesta({
          pendienteId: 2, tipo: "COBRO_POR_REGISTRAR", pedidoId: 102, notaCredito: null, bajas: 0,
          cobro: { aplicadoId: 5, aplicado: 124630, excedenteId: null, excedente: 0 },
        });
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);
      await user.click(within(modal).getByRole("button", { name: "Registrar cobro" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(JSON.parse(patchs()[0][1].body)).toEqual({ id: 2, accion: "RESOLVER" });
      expect(await screen.findByTestId("pendiente-cobro")).toHaveTextContent(
        "Cobro registrado: $124.630 aplicados a la factura.",
      );
    });

    it("si recibió otro monto, manda los datos corregidos con el total recalculado", async () => {
      respuestaPatch = () =>
        respuesta({
          pendienteId: 2, tipo: "COBRO_POR_REGISTRAR", pedidoId: 102, notaCredito: null, bajas: 0,
          cobro: { aplicadoId: 5, aplicado: 120000, excedenteId: null, excedente: 0 },
        });
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);

      const efectivo = within(modal).getByLabelText("Efectivo");
      await user.clear(efectivo);
      await user.type(efectivo, "95370,50");
      expect(within(modal).getByTestId("total-cobro-pendiente")).toHaveTextContent("Total a registrar: $120.000,50");
      await user.click(within(modal).getByRole("button", { name: "Registrar cobro" }));

      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(JSON.parse(patchs()[0][1].body)).toEqual({
        id: 2,
        accion: "RESOLVER",
        datos: {
          monto: 120000.5,
          formasPago: [
            { tipoPago: 1, monto: 95370.5 },
            { tipoPago: 5, monto: 24630 },
          ],
        },
      });
    });

    it("un medio en cero se descarta, y sin ningún monto no se puede registrar", async () => {
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);

      await user.clear(within(modal).getByLabelText("Transferencia"));
      await user.type(within(modal).getByLabelText("Transferencia"), "0");
      await user.click(within(modal).getByRole("button", { name: "Registrar cobro" }));
      await waitFor(() => expect(patchs()).toHaveLength(1));
      expect(JSON.parse(patchs()[0][1].body).datos.formasPago).toEqual([{ tipoPago: 1, monto: 100000 }]);
    });

    it("con todos los montos en cero no deja registrar", async () => {
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);

      for (const medio of ["Efectivo", "Transferencia"]) {
        await user.clear(within(modal).getByLabelText(medio));
        await user.type(within(modal).getByLabelText(medio), "0");
      }
      expect(within(modal).getByRole("button", { name: "Registrar cobro" })).toBeDisabled();
    });

    it("el excedente cobrado de más se muestra como lo que fue a cuenta", async () => {
      respuestaPatch = () =>
        respuesta({
          pendienteId: 2, tipo: "COBRO_POR_REGISTRAR", pedidoId: 102, notaCredito: null, bajas: 0,
          cobro: { aplicadoId: 5, aplicado: 124630, excedenteId: 6, excedente: 5370 },
        });
      const user = userEvent.setup();
      renderPantalla();
      const modal = await abrirCobro(user);
      await user.click(within(modal).getByRole("button", { name: "Registrar cobro" }));

      expect(await screen.findByTestId("pendiente-cobro")).toHaveTextContent("$5.370 a cuenta");
    });
  });
});
