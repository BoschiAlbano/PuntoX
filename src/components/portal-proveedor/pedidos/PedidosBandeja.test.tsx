/**
 * Bandeja de pedidos del proveedor: pestañas, filtros, columnas y navegación
 * (SPEC-PROV-005, T11, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PedidosBandeja } from "./PedidosBandeja";

const { push, useGenericApi, datos, usuario } = vi.hoisted(() => ({
  push: vi.fn(),
  useGenericApi: vi.fn(),
  datos: { porEstado: {} as Record<string, unknown[]> },
  usuario: { puedeEscribir: true },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/portal-proveedor/pedidos",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      tenant: { Tipo: "PROVEEDOR" },
      roles: usuario.puedeEscribir ? [{ Tipo: "ADMINISTRADOR" }] : [{ Tipo: "EMPLEADO" }],
      permissions: [],
    }),
}));

const fila = (id: number, extra = {}) => ({
  id,
  numero: id,
  numeroTexto: `PED-${String(id).padStart(6, "0")}`,
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  tienda: { id: 90 + id, nombre: `Tienda ${id}` },
  origen: "MARKETPLACE",
  estado: "PENDIENTE",
  estadoTexto: "Pendiente",
  total: 12345.5,
  formaEntrega: "REPARTO",
  motivoRevision: null,
  fecha: "2026-12-15T15:30:00.000Z",
  reservaVenceEn: null,
  reservaVencida: false,
  ...extra,
});

const fetchMock = vi.fn();

function renderPantalla() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PedidosBandeja />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

const respuesta = (cuerpo: unknown) => ({ ok: true, status: 200, json: async () => cuerpo }) as Response;

describe("PedidosBandeja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usuario.puedeEscribir = true;
    datos.porEstado = {
      EN_REVISION: [
        fila(1, {
          estado: "EN_REVISION",
          estadoTexto: "En revisión del proveedor",
          motivoRevision: "DEUDA_VENCIDA",
          formaEntrega: "RETIRO",
        }),
      ],
      PENDIENTE: [
        fila(2, { reservaVenceEn: "2026-12-06T02:59:00.000Z" }),
        fila(3, { origen: "INTERNO", tienda: null, reservaVencida: true, reservaVenceEn: "2026-12-01T02:59:00.000Z" }),
        fila(6),
      ],
      FACTURADO: [fila(7, { estado: "FACTURADO", estadoTexto: "Facturado" })],
      RECHAZADO: [fila(4, { estado: "RECHAZADO", estadoTexto: "Rechazado" })],
      CANCELADO: [fila(5, { estado: "CANCELADO", estadoTexto: "Cancelado" })],
    };
    useGenericApi.mockImplementation(
      (opts: { extraParams?: { estado?: string }; transformer?: (d: unknown) => unknown }) => {
        const filas = datos.porEstado[opts.extraParams?.estado ?? ""] ?? [];
        return {
          data: opts.transformer ? opts.transformer(filas) : filas,
          paginationMeta: { page: 1, limit: 10, total: filas.length, totalPages: 1 },
          isLoading: false,
          isFetching: false,
          isError: false,
          saveMutation: { mutateAsync: vi.fn(), isPending: false },
          deleteMutation: { mutateAsync: vi.fn(), isPending: false },
          hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
          refetch: vi.fn(),
          prefetchWithParams: vi.fn(),
        };
      },
    );
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/portal-proveedor/pedidos/resumen")) return respuesta({ enRevision: 2 });
      if (url.startsWith("/api/clientes")) {
        return respuesta({
          data: [{ Id: 77, Nombre: "Ana", Apellido: "Gómez", Dni: "30111222", Persona_Cliente: {} }],
        });
      }
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
    // HeroUI Tabs mide el cursor con ResizeObserver, que jsdom no trae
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

  it("abre en 'En revisión', la destaca con el número y muestra el motivo de la revisión", async () => {
    renderPantalla();

    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "/api/portal-proveedor/pedidos",
        extraParams: expect.objectContaining({ estado: "EN_REVISION" }),
      }),
    );
    expect(await screen.findByRole("tab", { name: /en revisión \(2\)/i })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(/esperan tu decisión/i);
    const t = tabla();
    expect(t.getByRole("link", { name: "PED-000001" })).toHaveAttribute("href", "/portal-proveedor/pedidos/1");
    expect(t.getByText("Cliente 1")).toBeInTheDocument();
    expect(t.getByText("Tienda 1")).toBeInTheDocument();
    expect(t.getByText("En revisión")).toBeInTheDocument();
    expect(t.getByText("Deuda vencida")).toBeInTheDocument();
  });

  it("muestra la columna 'Entrega' con reparto o retiro, el total y la fecha en hora Argentina", () => {
    renderPantalla();
    const t = tabla();
    expect(t.getByText("ENTREGA")).toBeInTheDocument();
    expect(t.getByText("Retiro en el local")).toBeInTheDocument();
    expect(t.getByText(/12\.345,50/)).toBeInTheDocument();
    expect(t.getByText("15/12/2026 12:30")).toBeInTheDocument();
  });

  it.each([
    ["Pendientes", "PENDIENTE", "PED-000002"],
    ["Rechazados", "RECHAZADO", "PED-000004"],
    ["Cancelados", "CANCELADO", "PED-000005"],
  ])("la pestaña '%s' pide solo los pedidos %s", async (pestana, estado, numero) => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: new RegExp(pestana, "i") }));

    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ extraParams: expect.objectContaining({ estado }) }),
    );
    expect(await tabla().findByText(numero)).toBeInTheDocument();
    // La nota de "en revisión" no aparece en las demás
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("la pestaña 'Facturados' pide solo los pedidos FACTURADO y los muestra con el chip de éxito", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: /facturados/i }));

    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ extraParams: expect.objectContaining({ estado: "FACTURADO" }) }),
    );
    const t = tabla();
    expect(await t.findByText("PED-000007")).toBeInTheDocument();
    expect(t.getByText("Facturado")).toBeInTheDocument();
    // La reserva solo se muestra en los pendientes
    expect(t.queryByText("RESERVA VENCE")).not.toBeInTheDocument();
  });

  it("en 'Pendientes' la columna 'Reserva vence' muestra dd/MM, 'Vencida' en rojo o un guion", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: /pendientes/i }));

    const t = tabla();
    expect(await t.findByText("RESERVA VENCE")).toBeInTheDocument();
    const fila2 = t.getByText("PED-000002").closest("tr") as HTMLElement;
    expect(within(fila2).getByText("05/12")).toBeInTheDocument();
    const fila3 = t.getByText("PED-000003").closest("tr") as HTMLElement;
    const vencida = within(fila3).getByText("Vencida");
    expect(vencida).toHaveClass("text-red-600");
    const fila6 = t.getByText("PED-000006").closest("tr") as HTMLElement;
    expect(within(fila6).getByText("—")).toBeInTheDocument();
  });

  it("'Por vencer hoy' solo se ofrece en 'Pendientes' y manda porVencerHoy", async () => {
    const user = userEvent.setup();
    renderPantalla();
    expect(screen.queryByRole("button", { name: "Por vencer hoy" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /pendientes/i }));
    await user.click(screen.getByRole("button", { name: "Por vencer hoy" }));

    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "PENDIENTE", porVencerHoy: true }),
        }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: expect.not.objectContaining({ porVencerHoy: true }) }),
      ),
    );
  });

  it("filtra por origen", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("button", { name: /filtrar por origen/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Interno"));

    await waitFor(() =>
      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "EN_REVISION", origen: "INTERNO" }),
        }),
      ),
    );
  });

  // El buscador espera 300 ms antes de consultar y HeroUI es lento en jsdom: con la suite entera
  // corriendo en paralelo los tiempos por defecto (1 s y 5 s) se quedaban cortos
  it("filtra por cliente y lo conserva al cambiar de pestaña", { timeout: 20_000 }, async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.type(screen.getByRole("textbox", { name: /filtrar por cliente/i }), "Ana");
    await user.click(await screen.findByRole("button", { name: /Ana Gómez/ }, { timeout: 8000 }));

    await waitFor(
      () =>
        expect(useGenericApi).toHaveBeenCalledWith(
          expect.objectContaining({ extraParams: expect.objectContaining({ clienteId: 77 }) }),
        ),
      { timeout: 8000 },
    );
    expect(screen.getByText(/Cliente: Ana Gómez/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /pendientes/i }));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "PENDIENTE", clienteId: 77 }),
        }),
      ),
    );
  });

  it("'Revisar' lleva al detalle del pedido", async () => {
    renderPantalla();
    await userEvent.setup().click(screen.getByRole("button", { name: "Ver pedido PED-000001" }));
    expect(push).toHaveBeenCalledWith("/portal-proveedor/pedidos/1");
  });

  it("'Nuevo pedido' lleva al pedido interno", async () => {
    renderPantalla();
    await userEvent.setup().click(screen.getAllByRole("button", { name: /nuevo pedido/i })[0]);
    expect(push).toHaveBeenCalledWith("/portal-proveedor/pedidos/new");
  });

  it("sin permiso de escritura no ofrece 'Nuevo pedido'", () => {
    usuario.puedeEscribir = false;
    renderPantalla();
    expect(screen.queryByRole("button", { name: /nuevo pedido/i })).not.toBeInTheDocument();
  });
});
