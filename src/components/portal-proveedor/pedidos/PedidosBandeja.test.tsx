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
import { textoEntregaCorto } from "./tipos";

const { push, useGenericApi, datos, usuario } = vi.hoisted(() => ({
  push: vi.fn(),
  useGenericApi: vi.fn(),
  datos: { porEstado: {} as Record<string, unknown[]> },
  usuario: { puedeEscribir: true, preventa: false },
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
      tenant: { Tipo: "PROVEEDOR", PerfilProveedor: { ModuloPreventaActivo: usuario.preventa } },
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
  entrega: { fecha: "2026-12-11", zonaId: 5, zonaNombre: "Centro", texto: "Entrega estimada: viernes 11/12" },
  ...extra,
});

const fetchMock = vi.fn();
let zonasActivas: { id: number; nombre: string }[] = [];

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
    usuario.preventa = false;
    zonasActivas = [
      { id: 5, nombre: "Centro" },
      { id: 6, nombre: "Zona sur" },
    ];
    datos.porEstado = {
      EN_REVISION: [
        fila(1, {
          estado: "EN_REVISION",
          estadoTexto: "En revisión del proveedor",
          motivoRevision: "DEUDA_VENCIDA",
          formaEntrega: "RETIRO",
          entrega: { fecha: "2026-12-15", zonaId: null, zonaNombre: null, texto: "Para retirar desde el martes 15/12" },
        }),
      ],
      PENDIENTE: [
        fila(2, {
          reservaVenceEn: "2026-12-06T02:59:00.000Z",
          entrega: { fecha: "2026-12-11", zonaId: 5, zonaNombre: "Centro", texto: "Entrega estimada: viernes 11/12" },
        }),
        fila(3, {
          origen: "INTERNO",
          tienda: null,
          reservaVencida: true,
          reservaVenceEn: "2026-12-01T02:59:00.000Z",
          entrega: { fecha: null, zonaId: null, zonaNombre: null, texto: null },
        }),
        fila(6),
      ],
      FACTURADO: [fila(7, { estado: "FACTURADO", estadoTexto: "Facturado" })],
      RECHAZADO: [fila(4, { estado: "RECHAZADO", estadoTexto: "Rechazado" })],
      CANCELADO: [fila(5, { estado: "CANCELADO", estadoTexto: "Cancelado" })],
      EN_REPARTO: [fila(8, { estado: "EN_REPARTO", estadoTexto: "En reparto" })],
      "ENTREGADO,ENTREGADO_PARCIAL": [
        fila(9, { estado: "ENTREGADO", estadoTexto: "Entregado" }),
        fila(10, { estado: "ENTREGADO_PARCIAL", estadoTexto: "Entregado parcial" }),
      ],
      NO_ENTREGADO: [fila(11, { estado: "NO_ENTREGADO", estadoTexto: "No entregado" })],
      ANULADO: [fila(12, { estado: "ANULADO", estadoTexto: "Anulado" })],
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
      if (url.startsWith("/api/portal-proveedor/reparto/zonas")) return respuesta({ data: zonasActivas });
      if (url.startsWith("/api/portal-proveedor/preventa/preventistas")) {
        return respuesta({ data: [{ id: 2, nombre: "Juan", clientes: 4, tieneAccesoDeposito: true }] });
      }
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

  it("con la preventa prendida dice quién tomó el pedido y filtra por preventista (SPEC-CALLE-002)", async () => {
    usuario.preventa = true;
    datos.porEstado.EN_REVISION = [fila(1, { estado: "EN_REVISION", origen: "PREVENTISTA", preventista: "Juan" })];
    const user = userEvent.setup();
    renderPantalla();
    expect(tabla().getByText("Preventista: Juan")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /Filtrar por preventista/ }));
    await user.click(await screen.findByRole("option", { name: "Juan" }));
    expect(useGenericApi).toHaveBeenLastCalledWith(
      expect.objectContaining({ extraParams: expect.objectContaining({ preventistaId: 2 }) }),
    );
  });

  it("con la preventa apagada no pide los preventistas ni ofrece el filtro", async () => {
    renderPantalla();
    await screen.findByRole("tab", { name: /en revisión \(2\)/i });
    expect(screen.queryByRole("button", { name: /Filtrar por preventista/ })).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("preventistas"))).toBe(false);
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

  it.each([
    ["En reparto", "EN_REPARTO", ["PED-000008"]],
    ["Entregados", "ENTREGADO,ENTREGADO_PARCIAL", ["PED-000009", "PED-000010"]],
    ["No entregados", "NO_ENTREGADO", ["PED-000011"]],
    ["Anulados", "ANULADO", ["PED-000012"]],
  ])("la pestaña '%s' de la entrega (SPEC-PROV-008) pide %s", async (pestana, estado, numeros) => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: new RegExp(`^${pestana}$`, "i") }));

    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ extraParams: expect.objectContaining({ estado }) }),
    );
    for (const numero of numeros) expect(await tabla().findByText(numero)).toBeInTheDocument();
  });

  it("'Entregados' junta entregado y entregado parcial, cada uno con su chip", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: /^entregados$/i }));

    const t = tabla();
    expect(await t.findByText("Entregado")).toBeInTheDocument();
    expect(t.getByText("Entregado parcial")).toBeInTheDocument();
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

  it("'Con diferencias' (SPEC-PROV-009) manda conDiferencias y se limpia con 'Limpiar filtros'", async () => {
    const user = userEvent.setup();
    renderPantalla();
    // Por defecto no filtra
    expect(useGenericApi.mock.calls[0][0].extraParams).not.toHaveProperty("conDiferencias");
    const boton = screen.getByRole("button", { name: "Con diferencias" });
    expect(boton).toHaveAttribute("aria-pressed", "false");

    await user.click(boton);

    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "EN_REVISION", conDiferencias: true }),
        }),
      ),
    );
    expect(screen.getByRole("button", { name: "Con diferencias" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: expect.not.objectContaining({ conDiferencias: true }) }),
      ),
    );
  });

  it("'Con diferencias' vale en todas las pestañas y se conserva al cambiar", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("button", { name: "Con diferencias" }));
    await user.click(screen.getByRole("tab", { name: /^entregados$/i }));

    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "ENTREGADO,ENTREGADO_PARCIAL", conDiferencias: true }),
        }),
      ),
    );
  });

  it("marca con 'Diferencia informada' solo la fila con la diferencia sin resolver", async () => {
    const user = userEvent.setup();
    datos.porEstado["ENTREGADO,ENTREGADO_PARCIAL"] = [
      fila(9, { estado: "ENTREGADO", estadoTexto: "Entregado", estadoDiferencia: "INFORMADA" }),
      fila(10, { estado: "ENTREGADO", estadoTexto: "Entregado", estadoDiferencia: "ACEPTADA" }),
      fila(13, { estado: "ENTREGADO", estadoTexto: "Entregado", estadoDiferencia: null }),
    ];
    renderPantalla();

    await user.click(screen.getByRole("tab", { name: /^entregados$/i }));

    const t = tabla();
    expect(await t.findByTestId("diferencia-informada-9")).toHaveTextContent("Diferencia informada");
    expect(t.queryByTestId("diferencia-informada-10")).not.toBeInTheDocument();
    expect(t.queryByTestId("diferencia-informada-13")).not.toBeInTheDocument();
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

  it("muestra 'Entrega estimada' sin el prefijo, la fecha de retiro y la zona; sin fecha, un guion", async () => {
    const user = userEvent.setup();
    renderPantalla();
    let t = tabla();
    expect(t.getByText("ENTREGA ESTIMADA")).toBeInTheDocument();
    expect(t.getByText("ZONA")).toBeInTheDocument();
    expect(t.getByText("Para retirar desde el martes 15/12")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /pendientes/i }));
    t = tabla();
    const fila2 = (await t.findByText("PED-000002")).closest("tr") as HTMLElement;
    expect(within(fila2).getByText("viernes 11/12")).toBeInTheDocument();
    expect(within(fila2).queryByText(/Entrega estimada:/)).not.toBeInTheDocument();
    expect(within(fila2).getByText("Centro")).toBeInTheDocument();
    // Sin fecha ni zona (proveedor sin zonas): guiones en las dos columnas (la reserva ya vencida dice "Vencida")
    const fila3 = t.getByText("PED-000003").closest("tr") as HTMLElement;
    expect(within(fila3).getAllByText("—")).toHaveLength(2);
  });

  it("filtra por zona con las zonas activas y manda zonaId", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(await screen.findByRole("button", { name: /filtrar por zona/i }));
    const opciones = within(screen.getByRole("listbox"));
    expect(opciones.getByText("Centro")).toBeInTheDocument();
    await user.click(opciones.getByText("Zona sur"));

    await waitFor(() =>
      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ estado: "EN_REVISION", zonaId: 6 }),
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({ extraParams: expect.not.objectContaining({ zonaId: 6 }) }),
      ),
    );
  });

  it("sin zonas cargadas (o sin permiso) no ofrece el filtro por zona", async () => {
    zonasActivas = [];
    renderPantalla();
    await screen.findByRole("tab", { name: /en revisión/i });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/reparto/zonas"), expect.anything()));
    expect(screen.queryByRole("button", { name: /filtrar por zona/i })).not.toBeInTheDocument();
  });

  it("ordena por fecha de entrega en el servidor (sortBy y sortOrder)", async () => {
    const user = userEvent.setup();
    renderPantalla();

    await user.click(screen.getByRole("button", { name: /ordenar por/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Entrega más próxima primero"));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ sortBy: "fechaEntrega", sortOrder: "asc" }),
        }),
      ),
    );

    await user.click(screen.getByRole("button", { name: /ordenar por/i }));
    await user.click(within(screen.getByRole("listbox")).getByText("Entrega más lejana primero"));
    await waitFor(() =>
      expect(useGenericApi).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extraParams: expect.objectContaining({ sortBy: "fechaEntrega", sortOrder: "desc" }),
        }),
      ),
    );
  });

  it("por defecto no manda orden ni zona", () => {
    renderPantalla();
    const llamada = useGenericApi.mock.calls[0][0];
    expect(llamada.extraParams).not.toHaveProperty("sortBy");
    expect(llamada.extraParams).not.toHaveProperty("zonaId");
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

describe("textoEntregaCorto", () => {
  it("saca el prefijo de la entrega estimada y deja el resto", () => {
    const e = (texto: string | null) => ({ fecha: null, zonaId: null, zonaNombre: null, texto });
    expect(textoEntregaCorto(e("Entrega estimada: viernes 11/12"))).toBe("viernes 11/12");
    expect(textoEntregaCorto(e("Entrega estimada: viernes 11/12 (aproximada)"))).toBe("viernes 11/12 (aproximada)");
    expect(textoEntregaCorto(e("Para retirar desde el martes 15/12"))).toBe("Para retirar desde el martes 15/12");
  });

  it("sin fecha devuelve un guion", () => {
    expect(textoEntregaCorto(undefined)).toBe("—");
    expect(textoEntregaCorto(null)).toBe("—");
    expect(textoEntregaCorto({ fecha: null, zonaId: null, zonaNombre: null, texto: null })).toBe("—");
  });
});
