/**
 * Pedido interno del proveedor: cliente, artículos, condición, avisos antes de guardar y
 * confirmación (SPEC-PROV-005, T11, D5, D6, D7, D10, D17, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuevoPedidoInterno } from "./NuevoPedidoInterno";

const { addToast, push } = vi.hoisted(() => ({ addToast: vi.fn(), push: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));

const PERFIL = {
  descripcion: null,
  depositoPedidosId: 1,
  depositoPedidosNombre: "Casa Central",
  fechaActualizacion: null,
  montoMinimoPedido: 50000,
  aceptaContraEntrega: true,
  aceptaAnticipado: false,
  diasToleranciaDeudaVencida: 0,
  revisarTodosLosPedidos: false,
  permiteRetiro: false,
};

const cliente = (extra = {}) => ({
  Id: 41,
  Nombre: "Ana",
  Apellido: "Gómez",
  Dni: "30111222",
  Persona_Cliente: { ActivarCtaCte: true },
  VinculoPuntoX: { id: 5, estado: "APROBADO" },
  ...extra,
});

const articulo = { Id: 10, Descripcion: "Coca-Cola 2,25 L", CodigoBarra: "7790895", Marca: { Descripcion: "Coca-Cola" } };

const VALIDACION = {
  puedeGuardar: true,
  errores: [],
  avisos: [],
  renglones: [
    {
      articuloId: 10, descripcion: "Coca-Cola 2,25 L", cantidad: 3, precioUnitario: 20000, subtotal: 60000,
      disponible: 10, aReponer: 0, error: null,
    },
  ],
  total: 60000,
  montoMinimo: 50000,
  faltante: 0,
  cliente: { id: 41, nombre: "Ana Gómez" },
  tiendaVinculada: true,
};

const fetchMock = vi.fn();
let perfil: typeof PERFIL;
let clientes: unknown[];
let validacion: unknown;
let respuestaPerfil: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

function renderPantalla() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <NuevoPedidoInterno />
    </QueryClientProvider>,
  );
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const cuerpo = (llamada: unknown[]) => JSON.parse((llamada[1] as RequestInit).body as string);

/** Busca y elige el cliente y el artículo, con cantidad 3. */
async function armarPedido(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("textbox", { name: "Buscar cliente" }), "Ana");
  await user.click(await screen.findByRole("button", { name: /Ana Gómez/ }, { timeout: 4000 }));
  await user.type(screen.getByRole("textbox", { name: "Buscar artículo" }), "coca");
  await user.click(await screen.findByRole("button", { name: /Coca-Cola 2,25 L/ }, { timeout: 4000 }));
  fireEvent.change(screen.getByLabelText("Cantidad de Coca-Cola 2,25 L"), { target: { value: "3" } });
}

describe("NuevoPedidoInterno", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    perfil = { ...PERFIL };
    clientes = [cliente()];
    validacion = VALIDACION;
    respuestaPerfil = () => respuesta({ perfil, comercio: null, sucursales: [] });
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/portal-proveedor/perfil")) return respuestaPerfil();
      if (url.startsWith("/api/clientes")) return respuesta({ data: clientes });
      if (url.startsWith("/api/productos")) return respuesta({ data: [articulo] });
      if (url.startsWith("/api/portal-proveedor/pedidos?validar=true") && init?.method === "POST") {
        return respuesta({ guardado: false, validacion });
      }
      if (url === "/api/portal-proveedor/pedidos" && init?.method === "POST") {
        return respuesta(
          { guardado: true, pedido: { id: 99, numeroTexto: "PED-000099", estado: "PENDIENTE", total: 60000, hayAReponer: false }, avisos: [] },
          201,
        );
      }
      return respuesta({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sin cliente ni artículos no se puede revisar", () => {
    renderPantalla();
    expect(screen.getByRole("button", { name: "Revisar pedido" })).toBeDisabled();
    expect(screen.getByText(/todavía no agregaste artículos/i)).toBeInTheDocument();
  });

  it("busca clientes y artículos con las APIs del comercio", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some((u) => u.startsWith("/api/clientes?"))).toBe(true);
    expect(urls.some((u) => u.startsWith("/api/productos?") && u.includes("tipo=articulo"))).toBe(true);
    expect(screen.getByText("Cliente: Ana Gómez")).toBeInTheDocument();
    expect(screen.getByLabelText("Cantidad de Coca-Cola 2,25 L")).toHaveValue(3);
    // El artículo agregado ya no se ofrece de nuevo
    await user.click(screen.getByRole("textbox", { name: "Buscar artículo" }));
    const resultados = await screen.findByRole("listbox", { name: /resultados: buscar artículo/i });
    expect(await within(resultados).findByText("No hay resultados")).toBeInTheDocument();
  });

  it("ofrece la cuenta corriente solo si el cliente la tiene, y contra entrega según el perfil", async () => {
    clientes = [cliente({ Persona_Cliente: { ActivarCtaCte: false } })];
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    await user.click(screen.getByRole("button", { name: /condición de pago/i }));
    const lista = screen.getByRole("listbox");
    expect(within(lista).getByText("Contra entrega")).toBeInTheDocument();
    expect(within(lista).queryByText("Cuenta corriente")).not.toBeInTheDocument();
    // Pago anticipado: el perfil no lo acepta
    expect(within(lista).queryByText("Pago anticipado")).not.toBeInTheDocument();
  });

  it("revisa con ?validar=true mandando solo artículos y cantidades (sin precios)", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/api/portal-proveedor/pedidos?validar=true");
    expect(cuerpo(posts()[0])).toEqual({
      clienteId: 41,
      renglones: [{ articuloId: 10, cantidad: 3 }],
      condicionPago: "CTA_CTE",
    });
    const revision = await screen.findByRole("region", { name: /revisión del pedido/i });
    expect(within(revision).getByText(/todo en orden/i)).toBeInTheDocument();
    expect(within(revision).getByText(/Total \(con IVA\): .*60\.000,00/)).toBeInTheDocument();
    expect(within(revision).getByText(/Supera el mínimo de .*50\.000,00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar pedido" })).toBeEnabled();
  });

  it("muestra los avisos de D7 antes de guardar y deja guardar igual", async () => {
    validacion = {
      ...VALIDACION,
      avisos: [
        { codigo: "DEUDA_VENCIDA", texto: "Debe $85.000 vencidos hace 12 días" },
        { codigo: "A_REPONER", texto: "2 de Coca-Cola 2,25 L van a quedar sin reserva (a reponer)", articuloId: 10 },
      ],
    };
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));

    const aviso = await screen.findByRole("status");
    expect(aviso).toHaveTextContent("Debe $85.000 vencidos hace 12 días");
    expect(aviso).toHaveTextContent("quedar sin reserva (a reponer)");

    await user.click(screen.getByRole("button", { name: "Guardar igual" }));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1][0]).toBe("/api/portal-proveedor/pedidos");
    expect(cuerpo(posts()[1]).renglones).toEqual([{ articuloId: 10, cantidad: 3 }]);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/portal-proveedor/pedidos/99"));
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Pedido guardado", color: "success" }),
    );
  });

  it("con errores (monto mínimo, sin stock) no deja guardar", async () => {
    validacion = {
      ...VALIDACION,
      puedeGuardar: false,
      errores: [{ codigo: "MONTO_MINIMO_NO_ALCANZADO", texto: "El pedido no llega al monto mínimo" }],
      total: 20000,
      faltante: 30000,
    };
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El pedido no llega al monto mínimo");
    expect(screen.getByText(/Te faltan .*30\.000,00 para el mínimo de .*50\.000,00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar pedido" })).toBeDisabled();
  });

  it("cambiar algo del pedido descarta la revisión", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));
    await screen.findByRole("region", { name: /revisión del pedido/i });

    fireEvent.change(screen.getByLabelText("Cantidad de Coca-Cola 2,25 L"), { target: { value: "5" } });

    expect(screen.queryByRole("region", { name: /revisión del pedido/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /guardar/i })).not.toBeInTheDocument();
  });

  it("una cantidad que no es entera mayor a 0 no se puede revisar", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    fireEvent.change(screen.getByLabelText("Cantidad de Coca-Cola 2,25 L"), { target: { value: "0" } });

    expect(screen.getByRole("button", { name: "Revisar pedido" })).toBeDisabled();
  });

  it("quitar el artículo vuelve a dejarlo sin renglones", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    await user.click(screen.getByRole("button", { name: "Quitar Coca-Cola 2,25 L" }));

    expect(screen.getByText(/todavía no agregaste artículos/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revisar pedido" })).toBeDisabled();
  });

  it("la forma de entrega solo se ofrece si el perfil permite retiro, y se manda", async () => {
    perfil = { ...PERFIL, permiteRetiro: true };
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    await user.click(await screen.findByRole("button", { name: /forma de entrega/i }, { timeout: 4000 }));
    await user.click(within(screen.getByRole("listbox")).getByText("Retiro en el local"));
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(cuerpo(posts()[0]).formaEntrega).toBe("RETIRO");
  });

  it("sin retiro en el perfil no hay forma de entrega ni se manda", async () => {
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);

    expect(screen.queryByRole("button", { name: /forma de entrega/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(cuerpo(posts()[0])).not.toHaveProperty("formaEntrega");
  });

  it("si revisar falla muestra el mensaje de la API", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/portal-proveedor/perfil")) return respuestaPerfil();
      if (url.startsWith("/api/clientes")) return respuesta({ data: clientes });
      if (url.startsWith("/api/productos")) return respuesta({ data: [articulo] });
      if (init?.method === "POST") {
        return respuesta({ error: { code: "VALIDATION_ERROR", message: "El cliente no existe" } }, 400);
      }
      return respuesta({});
    });
    const user = userEvent.setup();
    renderPantalla();
    await armarPedido(user);
    await user.click(screen.getByRole("button", { name: "Revisar pedido" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El cliente no existe");
  });

  it("'Cancelar' vuelve a la bandeja", async () => {
    renderPantalla();
    await userEvent.setup().click(screen.getByRole("button", { name: "Cancelar" }));
    expect(push).toHaveBeenCalledWith("/portal-proveedor/pedidos");
  });
});
