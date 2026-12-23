/**
 * Vista previa de la fecha de entrega: localidad, forma de entrega y momento (SPEC-PROV-007, D9).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VistaPreviaReparto } from "./VistaPreviaReparto";

// El selector real busca localidades por red: acá alcanza con uno que elige Quilmes (id 10)
vi.mock("@/components/marketplace/SelectorLocalidad", () => ({
  SelectorLocalidad: ({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) => (
    <button type="button" onClick={() => onChange(10)}>
      {value === null ? "Elegir localidad" : `Localidad ${value}`}
    </button>
  ),
}));

const fetchMock = vi.fn();
let vista: () => Promise<unknown>;

const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const PREVIA = {
  fecha: "2026-12-15",
  tipo: "ZONA",
  zona: { id: 1, nombre: "Centro" },
  corte: "18:00",
  diasReparto: [2, 5],
  antesDelCorte: false,
  texto: "Te llega el martes 15/12",
  frase: "Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12",
  localidad: { id: 10, nombre: "Quilmes" },
  formaEntrega: "REPARTO",
};

function renderVista() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <VistaPreviaReparto />
    </QueryClientProvider>,
  );
}

const consultas = () =>
  fetchMock.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("/api/portal-proveedor/reparto/vista-previa"));

describe("VistaPreviaReparto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vista = () => respuesta(PREVIA);
    fetchMock.mockImplementation((url: string) =>
      url.startsWith("/api/portal-proveedor/reparto/vista-previa") ? vista() : respuesta({}),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sin localidad no consulta y pide elegirla", () => {
    renderVista();
    expect(screen.getByText("Elegí una localidad para ver la fecha.")).toBeInTheDocument();
    expect(consultas()).toHaveLength(0);
  });

  it("con la localidad muestra la frase y el texto que ve la tienda", async () => {
    const user = userEvent.setup();
    renderVista();

    await user.click(screen.getByRole("button", { name: "Elegir localidad" }));

    expect(
      await screen.findByText("Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12"),
    ).toBeInTheDocument();
    expect(screen.getByText("Te llega el martes 15/12")).toBeInTheDocument();
    const [url] = consultas();
    expect(url).toContain("localidadId=10");
    expect(url).toContain("formaEntrega=REPARTO");
    // Por defecto es ahora: no manda momento
    expect(url).not.toContain("momento=");
  });

  it("manda el momento elegido como ISO con zona de Argentina", async () => {
    const user = userEvent.setup();
    renderVista();

    await user.click(screen.getByRole("button", { name: "Elegir localidad" }));
    fireEvent.change(screen.getByLabelText("Momento del pedido"), { target: { value: "2026-12-10T19:00" } });

    await waitFor(() =>
      expect(consultas().some((u) => u.includes(`momento=${encodeURIComponent("2026-12-10T19:00:00-03:00")}`))).toBe(true),
    );
  });

  it("con retiro no pide localidad, la oculta y consulta con formaEntrega=RETIRO", async () => {
    vista = () =>
      respuesta({
        ...PREVIA,
        tipo: "RETIRO",
        zona: null,
        localidad: null,
        formaEntrega: "RETIRO",
        frase: "Un pedido para retirar que entra hoy a las 11 h está listo para retirar desde el jueves 17/12",
        texto: "Listo para retirar en Casa Central desde el jueves 17/12",
      });
    const user = userEvent.setup();
    renderVista();

    await user.click(screen.getByRole("radio", { name: "Retiro en el local" }));

    expect(await screen.findByText(/está listo para retirar desde el jueves 17\/12/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /localidad/i })).not.toBeInTheDocument();
    expect(consultas()[0]).toContain("formaEntrega=RETIRO");
    expect(consultas()[0]).not.toContain("localidadId");
  });

  it("sin zonas muestra la frase del servidor y no inventa un texto de tienda", async () => {
    vista = () =>
      respuesta({
        ...PREVIA,
        tipo: "SIN_ZONAS",
        fecha: null,
        zona: null,
        texto: null,
        frase: "Cargá al menos una zona para que tus clientes vean la fecha",
      });
    const user = userEvent.setup();
    renderVista();

    await user.click(screen.getByRole("button", { name: "Elegir localidad" }));

    expect(await screen.findByText("Cargá al menos una zona para que tus clientes vean la fecha")).toBeInTheDocument();
    expect(screen.queryByText(/La tienda ve en el carrito/)).not.toBeInTheDocument();
  });

  it("muestra el error de la API", async () => {
    vista = () => respuesta({ error: { message: "La localidad no existe" } }, 400);
    const user = userEvent.setup();
    renderVista();

    await user.click(screen.getByRole("button", { name: "Elegir localidad" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("La localidad no existe");
  });
});
