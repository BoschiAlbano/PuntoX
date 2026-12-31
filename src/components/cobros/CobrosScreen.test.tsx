/**
 * Caja › Cobros: pestañas "Cobros" y "Pedidos para facturar" (SPEC-PROV-006, D14, PD7).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CobrosScreen } from "./CobrosScreen";

const { push, tenant, parametros } = vi.hoisted(() => ({
  push: vi.fn(),
  tenant: { tipo: "PROVEEDOR" as string },
  parametros: { valor: "" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/caja/cobros",
  useSearchParams: () => new URLSearchParams(parametros.valor),
}));
vi.mock("@/hooks/useCaja", () => ({ useCaja: () => ({ isCajaAbierta: true }) }));
vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ configuracion: { puestoCajaSeparado: true } }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) => selector({ tenant: { Tipo: tenant.tipo } }),
}));
vi.mock("@/components/caja/ModalAbrirCaja", () => ({ ModalAbrirCaja: () => null }));
vi.mock("./CobrarModal", () => ({ CobrarModal: () => null }));

const pedido = (id: number, extra = {}) => ({
  id,
  numeroTexto: `PED-${String(id).padStart(6, "0")}`,
  cliente: `Cliente ${id}`,
  origen: "MARKETPLACE",
  total: 24000,
  condicionPago: "CTA_CTE",
  formaEntrega: "REPARTO",
  estado: "PENDIENTE",
  fechaCreacion: "2026-12-15T15:30:00.000Z",
  reservaVenceEn: null,
  reservaVencida: false,
  ...extra,
});

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const lista = (data: unknown[]) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 20, totalPages: 1 },
});

const fetchMock = vi.fn();
let pedidos: unknown[];
let pendientesEntregas: unknown[];

function renderPantalla() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CobrosScreen />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

const urlsDePedidos = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith("/api/caja/pedidos-para-facturar"));

describe("CobrosScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pendientesEntregas = [];
    tenant.tipo = "PROVEEDOR";
    parametros.valor = "";
    pedidos = [
      pedido(1, { reservaVenceEn: "2026-12-06T02:59:00.000Z" }),
      pedido(2, { reservaVencida: true, origen: "INTERNO", condicionPago: "CONTRA_ENTREGA", estado: "EN_REVISION" }),
      pedido(3),
    ];
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith("/api/caja/pedidos-para-facturar")) return respuesta(lista(pedidos));
      if (url.startsWith("/api/cobros")) return respuesta(lista([]));
      if (url.startsWith("/api/caja/pendientes-entregas")) return respuesta(lista(pendientesEntregas));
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

  it("un comercio proveedor ve las pestañas 'Cobros' y 'Pedidos para facturar', y abre en 'Cobros'", async () => {
    renderPantalla();

    expect(await screen.findByRole("tab", { name: "Cobros" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Pedidos para facturar" })).toHaveAttribute("aria-selected", "false");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/cobros"), expect.anything()));
    expect(urlsDePedidos()).toHaveLength(0);
  });

  it("una tienda no ve las pestañas: la pantalla es la de siempre", async () => {
    tenant.tipo = "TIENDA";
    renderPantalla();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/cobros"), expect.anything()));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(urlsDePedidos()).toHaveLength(0);
  });

  it("?tab=pedidos abre la pestaña de pedidos para facturar", async () => {
    parametros.valor = "tab=pedidos";
    renderPantalla();

    expect(await screen.findByRole("tab", { name: "Pedidos para facturar" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findAllByText("PED-000001")).not.toHaveLength(0);
  });

  it("lista pedido, cliente, origen, total, condición y reserva", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));

    const fila1 = (await tabla().findByText("PED-000001")).closest("tr") as HTMLElement;
    expect(within(fila1).getByText("Cliente 1")).toBeInTheDocument();
    expect(within(fila1).getByText("Tienda")).toBeInTheDocument();
    expect(within(fila1).getByText(/24\.000,00/)).toBeInTheDocument();
    expect(within(fila1).getByText("Cuenta corriente")).toBeInTheDocument();
    expect(within(fila1).getByText("Vence 05/12")).toBeInTheDocument();

    const fila2 = tabla().getByText("PED-000002").closest("tr") as HTMLElement;
    expect(within(fila2).getByText("Interno")).toBeInTheDocument();
    expect(within(fila2).getByText("Contra entrega")).toBeInTheDocument();
    expect(within(fila2).getByText("Vencida")).toHaveClass("text-red-600");

    const fila3 = tabla().getByText("PED-000003").closest("tr") as HTMLElement;
    expect(within(fila3).getByText("—")).toBeInTheDocument();
  });

  it("'Facturar' abre el POS en modo pedido desde la caja", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));
    await user.click((await screen.findAllByRole("button", { name: "Facturar PED-000002" }))[0]);

    expect(push).toHaveBeenCalledWith("/ventas?pedido=2&desde=caja");
  });

  it("busca por número o cliente en el servidor", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));
    await tabla().findByText("PED-000001");
    await user.type(screen.getAllByRole("textbox")[0], "Ana");

    await waitFor(() => expect(urlsDePedidos().some((u) => u.includes("q=Ana"))).toBe(true), { timeout: 3000 });
  });

  it("sin pedidos muestra el estado vacío", async () => {
    pedidos = [];
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));

    expect((await screen.findAllByText("No hay pedidos para facturar en esta sucursal")).length).toBeGreaterThan(0);
  });

  it("si la API falla muestra su mensaje", async () => {
    fetchMock.mockImplementation((url: string) =>
      url.startsWith("/api/caja/pedidos-para-facturar")
        ? respuesta({ error: { code: "VALIDATION_ERROR", message: "Elegí la sucursal para ver los pedidos para facturar" } }, 400)
        : respuesta(lista([])),
    );
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));

    await waitFor(() =>
      expect(
        screen.getAllByRole("alert").some((a) => a.textContent?.includes("Elegí la sucursal para ver los pedidos para facturar")),
      ).toBe(true),
    );
  });

  it("un pedido ya entregado dice hace cuánto y qué cobró el preventista (SPEC-CALLE-002 D9)", async () => {
    const hace3 = new Date(Date.now() - 3 * 86_400_000).toISOString();
    pedidos = [
      pedido(1, { entregado: { por: "Juan", fecha: hace3, cobrado: 24000 } }),
      pedido(2, { entregado: { por: "Ana", fecha: new Date().toISOString(), cobrado: 0 } }),
      pedido(3),
    ];
    const user = userEvent.setup();
    renderPantalla();
    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));

    expect((await screen.findAllByText("Entregado hace 3 días")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Cobró Juan: \$\s?24\.000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Entregado hoy").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Lo entregó Ana, sin cobrar").length).toBeGreaterThan(0);
  });

  it("una autoventa dice quién la vendió (SPEC-CALLE-004 §5.4)", async () => {
    pedidos = [pedido(1, { origen: "AUTOVENTA", entregado: { por: "Pedro", fecha: new Date().toISOString(), cobrado: 0 } })];
    const user = userEvent.setup();
    renderPantalla();
    await user.click(await screen.findByRole("tab", { name: "Pedidos para facturar" }));
    expect((await screen.findAllByText("Autoventa · Pedro")).length).toBeGreaterThan(0);
  });

  it("un proveedor suma la pestaña 'Pendientes de entregas' (SPEC-PROV-008, D15)", async () => {
    pendientesEntregas = [
      {
        id: 1,
        tipo: "NC_POR_EMITIR",
        estado: "PENDIENTE",
        pedidoId: 7,
        numeroPedido: "PED-000007",
        cliente: "Almacén Don Pepe",
        paradaId: 3,
        datos: { renglones: [{ descripcion: "Coca-Cola 2,25 L", cantidad: 2, motivo: "ROTURA" }] },
        esperaArca: true,
        fechaCreacion: "2026-12-16T18:00:00.000Z",
        fechaResuelto: null,
        comprobanteId: null,
      },
    ];
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("tab", { name: "Pendientes de entregas" }));

    expect(screen.getByRole("tab", { name: "Pendientes de entregas" })).toHaveAttribute("aria-selected", "true");
    const fila = (await tabla().findByText("PED-000007")).closest("tr") as HTMLElement;
    expect(within(fila).getByText("Esperando ARCA")).toBeInTheDocument();
    expect(within(fila).getByRole("button", { name: /resolver/i })).toBeDisabled();
  });

  it("?tab=entregas abre la pestaña de pendientes de entregas", async () => {
    parametros.valor = "tab=entregas";
    renderPantalla();

    expect(await screen.findByRole("tab", { name: "Pendientes de entregas" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/caja/pendientes-entregas"), expect.anything()),
    );
  });

  it("una tienda no ve la pestaña de pendientes de entregas", async () => {
    tenant.tipo = "TIENDA";
    renderPantalla();

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/cobros"), expect.anything()));
    expect(screen.queryByRole("tab", { name: "Pendientes de entregas" })).not.toBeInTheDocument();
  });
});
