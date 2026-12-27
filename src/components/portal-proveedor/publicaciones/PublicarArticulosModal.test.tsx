/**
 * "Publicar artículos": búsqueda con selección múltiple, configuración común y rechazados
 * (SPEC-PROV-004, D9, PD8, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PublicarArticulosModal } from "./PublicarArticulosModal";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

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

const fetchMock = vi.fn();

const articulo = (Id: number, Descripcion: string, extra: Record<string, unknown> = {}) => ({
  Id,
  Descripcion,
  CodigoBarra: `779${Id}`,
  Foto: null,
  TipoVenta: "UNIDAD",
  EsCombo: false,
  Marca: { Descripcion: "Marca Uno" },
  ...extra,
});

const ARTICULOS = [
  articulo(1, "Coca-Cola 500 ml"),
  articulo(2, "Sprite 500 ml"),
  articulo(3, "Fanta 500 ml"),
  articulo(4, "Queso cremoso", { TipoVenta: "PESO" }),
];

function respuesta(cuerpo: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => cuerpo } as Response;
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
const cuerpoPost = () => JSON.parse(posts()[0][1].body);

function renderModal(props: Partial<React.ComponentProps<typeof PublicarArticulosModal>> = {}) {
  const onClose = vi.fn();
  const onPublicado = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PublicarArticulosModal isOpen onClose={onClose} onPublicado={onPublicado} {...props} />
    </QueryClientProvider>,
  );
  return { onClose, onPublicado };
}

describe("PublicarArticulosModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return respuesta({ publicadas: 3, republicadas: 0, yaPublicadas: 0, rechazadas: [] }, 201);
      }
      return respuesta({ data: ARTICULOS, pagination: { total: 4 } });
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("se abre centrado y con fondo opaco", async () => {
    renderModal();
    const modal = await screen.findByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");
  });

  it("lista los artículos de /api/productos y deshabilita los de peso con su motivo", async () => {
    renderModal();

    expect(await screen.findByText("Coca-Cola 500 ml")).toBeInTheDocument();
    const [url] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/productos?");
    expect(url).toContain("tipo=articulo");
    expect(url).toContain("limit=20");

    expect(screen.getByRole("checkbox", { name: /queso cremoso/i })).toBeDisabled();
    expect(screen.getByText("Por ahora solo se publican artículos por unidad")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /coca-cola/i })).toBeEnabled();
  });

  it("busca con el texto escrito (con debounce)", async () => {
    renderModal();
    await screen.findByText("Coca-Cola 500 ml");

    fireEvent.change(screen.getByLabelText("Buscar artículos"), { target: { value: "sprite" } });

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("q=sprite"))).toBe(true),
    );
  });

  it("con nada elegido no se puede publicar; elegidos aparecen como chips y en el botón", async () => {
    renderModal();
    const usuario = userEvent.setup();
    await screen.findByText("Coca-Cola 500 ml");
    expect(screen.getByRole("button", { name: "Publicar" })).toBeDisabled();

    await usuario.click(screen.getByRole("checkbox", { name: /coca-cola/i }));
    await usuario.click(screen.getByRole("checkbox", { name: /sprite/i }));

    const chips = within(screen.getByLabelText("Artículos elegidos"));
    expect(chips.getByText("Coca-Cola 500 ml")).toBeInTheDocument();
    expect(chips.getByText("Sprite 500 ml")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar 2 artículos" })).toBeEnabled();
  });

  it("publica los elegidos con la configuración común y avisa '3 publicados'", async () => {
    const { onClose, onPublicado } = renderModal();
    const usuario = userEvent.setup();
    await screen.findByText("Coca-Cola 500 ml");
    for (const nombre of [/coca-cola/i, /sprite/i, /fanta/i]) {
      await usuario.click(screen.getByRole("checkbox", { name: nombre }));
    }

    fireEvent.change(screen.getByLabelText(/nombre de la unidad de venta/i), { target: { value: "Caja" } });
    fireEvent.change(screen.getByLabelText(/unidades por bulto/i), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/múltiplo de venta/i), { target: { value: "2" } });
    await usuario.click(screen.getByRole("button", { name: "Publicar 3 artículos" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe("/api/portal-proveedor/publicaciones");
    expect(cuerpoPost()).toEqual({
      articuloIds: [1, 2, 3],
      configuracion: {
        visibilidad: "SOLO_CLIENTES",
        nombreUnidadVenta: "Caja",
        unidadesPorBulto: 12,
        cantidadMinima: 2,
        multiploVenta: 2,
        mostrarStock: "RANGO",
        permitePedirSinStock: false,
      },
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "3 publicados", color: "success" }),
    );
    expect(onPublicado).toHaveBeenCalled();
  });

  it("no deja publicar con un mínimo que no es múltiplo", async () => {
    renderModal();
    const usuario = userEvent.setup();
    await screen.findByText("Coca-Cola 500 ml");
    await usuario.click(screen.getByRole("checkbox", { name: /coca-cola/i }));

    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/múltiplo de venta/i), { target: { value: "2" } });

    expect(screen.getByText("La cantidad mínima tiene que ser múltiplo de 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar 1 artículo" })).toBeDisabled();
  });

  it("con rechazados deja el modal abierto con la lista y el motivo de cada uno", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return respuesta(
          {
            publicadas: 2,
            republicadas: 0,
            yaPublicadas: 1,
            rechazadas: [
              { articuloId: 3, descripcion: "Fanta 500 ml", motivo: "El artículo está dado de baja" },
              { articuloId: 99, descripcion: null, motivo: "El artículo no existe" },
            ],
          },
          201,
        );
      }
      return respuesta({ data: ARTICULOS });
    });
    const { onClose } = renderModal();
    const usuario = userEvent.setup();
    await screen.findByText("Coca-Cola 500 ml");
    await usuario.click(screen.getByRole("checkbox", { name: /coca-cola/i }));
    await usuario.click(screen.getByRole("button", { name: "Publicar 1 artículo" }));

    const lista = within(await screen.findByRole("list", { name: "Artículos rechazados" }));
    expect(lista.getByText("Fanta 500 ml")).toBeInTheDocument();
    expect(lista.getByText("El artículo está dado de baja")).toBeInTheDocument();
    expect(lista.getByText("Artículo 99")).toBeInTheDocument();
    expect(lista.getByText("El artículo no existe")).toBeInTheDocument();
    expect(screen.getByText(/2 publicados · 1 ya estaba publicado/)).toBeInTheDocument();
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "2 publicados" }));
    expect(onClose).not.toHaveBeenCalled();

    await usuario.click(screen.getByRole("button", { name: "Listo" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("muestra el error de la API (400 de Zod) dentro del modal", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return respuesta(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "Datos inválidos",
              details: { issues: [{ field: "x", message: "Podés elegir hasta 500 a la vez" }] },
            },
          },
          400,
        );
      }
      return respuesta({ data: ARTICULOS });
    });
    const { onClose } = renderModal();
    const usuario = userEvent.setup();
    await screen.findByText("Coca-Cola 500 ml");
    await usuario.click(screen.getByRole("checkbox", { name: /coca-cola/i }));
    await usuario.click(screen.getByRole("button", { name: "Publicar 1 artículo" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Podés elegir hasta 500 a la vez");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("con preselección (desde Artículos) no hay buscador y publica esos ids", async () => {
    const { onClose, onPublicado } = renderModal({
      preseleccion: [
        { id: 7, descripcion: "Yerba" },
        { id: 8, descripcion: "Azúcar" },
      ],
    });
    const usuario = userEvent.setup();

    expect(screen.queryByLabelText("Buscar artículos")).not.toBeInTheDocument();
    expect(screen.getByText("Publicar para clientes")).toBeInTheDocument();
    expect(screen.getByText(/2 artículos elegidos/)).toBeInTheDocument();
    // No consulta el listado de artículos
    expect(fetchMock).not.toHaveBeenCalled();

    await usuario.click(screen.getByRole("radio", { name: /pausada/i }));
    await usuario.click(screen.getByRole("button", { name: "Publicar 2 artículos" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(cuerpoPost().articuloIds).toEqual([7, 8]);
    expect(cuerpoPost().configuracion.visibilidad).toBe("PAUSADA");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onPublicado).toHaveBeenCalled();
  });

  it("'Avisar a mis seguidores' arranca apagada, se manda solo si se prende y se apaga al reabrir", async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const modal = (isOpen: boolean) => (
      <QueryClientProvider client={queryClient}>
        <PublicarArticulosModal isOpen={isOpen} onClose={vi.fn()} preseleccion={[{ id: 7, descripcion: "Yerba" }]} />
      </QueryClientProvider>
    );
    const { rerender } = render(modal(true));
    const usuario = userEvent.setup();
    const casilla = () => screen.getByRole("checkbox", { name: /avisar a mis seguidores/i });
    const publicar = () => usuario.click(screen.getByRole("button", { name: "Publicar 1 artículo" }));

    expect(casilla()).not.toBeChecked();
    await usuario.click(casilla());
    await publicar();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(cuerpoPost().avisarSeguidores).toBe(true);

    rerender(modal(false));
    rerender(modal(true));
    expect(casilla()).not.toBeChecked();
    await publicar();
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(JSON.parse(posts()[1][1].body)).not.toHaveProperty("avisarSeguidores");
  });
});
