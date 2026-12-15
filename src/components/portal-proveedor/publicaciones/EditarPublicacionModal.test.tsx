/**
 * Edición de una publicación con vista previa de la tarjeta (SPEC-PROV-004, D9, §5.4, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditarPublicacionModal, itemDeVistaPrevia } from "./EditarPublicacionModal";
import { valoresDeFila } from "./configuracion";
import type { PublicacionRow } from "./usePublicaciones";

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

const fila = (extra: Partial<PublicacionRow> = {}): PublicacionRow => ({
  Id: 5,
  id: 5,
  articulo: {
    id: 105,
    codigo: 5,
    codigoBarra: "7790005",
    descripcion: "Coca-Cola 500 ml",
    foto: null,
    marca: "Coca-Cola",
    rubro: "Bebidas",
    descuentaStock: true,
    dadoDeBaja: false,
  },
  visibilidad: "SOLO_CLIENTES",
  nombreUnidadVenta: "Caja",
  unidadesPorBulto: 12,
  cantidadMinima: 2,
  multiploVenta: 2,
  mostrarStock: "RANGO",
  permitePedirSinStock: false,
  descripcionLarga: "Pack de 12 gaseosas",
  quitada: false,
  fechaPublicacion: "2026-12-15T15:00:00.000Z",
  disponible: 38,
  precio: 14400,
  lista: { id: 1, nombre: "Mayorista" },
  avisos: [],
  ...extra,
});

function renderModal(initialData: PublicacionRow | null = fila()) {
  const onClose = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <EditarPublicacionModal
        isOpen
        onClose={onClose}
        initialData={initialData}
        onSubmit={vi.fn()}
        isSaving={false}
      />
    </QueryClientProvider>,
  );
  return { onClose };
}

const vistaPrevia = () => within(screen.getByLabelText("Vista previa"));
const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("EditarPublicacionModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: 5 }) });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("se abre centrado y con fondo opaco, con los valores de la publicación", () => {
    renderModal();
    const modal = screen.getByTestId("modal");
    expect(modal).toHaveAttribute("data-placement", "center");
    expect(modal).toHaveAttribute("data-backdrop", "opaque");

    expect(screen.getByText("Editar publicación")).toBeInTheDocument();
    expect(screen.getByLabelText(/nombre de la unidad de venta/i)).toHaveValue("Caja");
    expect(screen.getByLabelText(/unidades por bulto/i)).toHaveValue(12);
    expect(screen.getByLabelText(/cantidad mínima/i)).toHaveValue(2);
    expect(screen.getByLabelText(/múltiplo de venta/i)).toHaveValue(2);
    expect(screen.getByLabelText(/descripción larga/i)).toHaveValue("Pack de 12 gaseosas");
  });

  it("no muestra nada sin publicación", () => {
    renderModal(null);
    expect(screen.queryByText("Editar publicación")).not.toBeInTheDocument();
  });

  it("la vista previa usa la tarjeta de la tienda: Caja x 12, precio, por unidad, mínimo y stock", () => {
    renderModal();
    const previa = vistaPrevia();
    expect(previa.getByTestId("tarjeta-catalogo")).toBeInTheDocument();
    expect(previa.getByText("Coca-Cola 500 ml")).toBeInTheDocument();
    expect(previa.getByText("Caja x 12")).toBeInTheDocument();
    expect(previa.getByText("$14.400 la caja")).toBeInTheDocument();
    expect(previa.getByText("($1.200 por unidad)")).toBeInTheDocument();
    expect(previa.getByText("Mínimo 2 cajas · De a 2")).toBeInTheDocument();
    expect(previa.getByTestId("stock-catalogo")).toHaveTextContent("Disponible");
    expect(previa.getByText("Con el precio de la lista Mayorista.")).toBeInTheDocument();
  });

  it("la vista previa se actualiza mientras se edita", async () => {
    renderModal();
    const usuario = userEvent.setup();
    fireEvent.change(screen.getByLabelText(/nombre de la unidad de venta/i), { target: { value: "Pack" } });
    fireEvent.change(screen.getByLabelText(/unidades por bulto/i), { target: { value: "6" } });
    await usuario.click(screen.getByRole("radio", { name: /cantidad exacta/i }));

    const previa = vistaPrevia();
    expect(previa.getByText("Pack x 6")).toBeInTheDocument();
    expect(previa.getByText("$14.400 la pack")).toBeInTheDocument();
    expect(previa.getByText("($2.400 por unidad)")).toBeInTheDocument();
    expect(previa.getByTestId("stock-catalogo")).toHaveTextContent("38 packs");
  });

  it("sin precio en la lista por defecto no arma la tarjeta y lo explica", () => {
    renderModal(fila({ precio: null, lista: null }));
    expect(screen.queryByTestId("tarjeta-catalogo")).not.toBeInTheDocument();
    expect(screen.getByText(/no tiene precio en la lista por defecto/i)).toBeInTheDocument();
  });

  it("guarda con PATCH { id, ...campos } y avisa", async () => {
    const { onClose } = renderModal();
    const usuario = userEvent.setup();

    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(/descripción larga/i), { target: { value: "  Nueva descripción " } });
    await usuario.click(screen.getByRole("radio", { name: /pausada/i }));
    await usuario.click(screen.getByRole("switch", { name: /permitir pedir sin stock/i }));
    await usuario.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0][0]).toBe("/api/portal-proveedor/publicaciones");
    expect(JSON.parse(patches()[0][1].body)).toEqual({
      id: 5,
      visibilidad: "PAUSADA",
      nombreUnidadVenta: "Caja",
      unidadesPorBulto: 12,
      cantidadMinima: 4,
      multiploVenta: 2,
      mostrarStock: "RANGO",
      permitePedirSinStock: true,
      descripcionLarga: "Nueva descripción",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Publicación actualizada", color: "success" }),
    );
  });

  it("descripción vacía se manda como null", async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText(/descripción larga/i), { target: { value: "" } });
    await userEvent.setup().click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(patches()[0][1].body).descripcionLarga).toBeNull();
  });

  it("mínimo 3 y múltiplo 2: muestra el error y no deja guardar", () => {
    renderModal();
    fireEvent.change(screen.getByLabelText(/cantidad mínima/i), { target: { value: "3" } });

    expect(screen.getByText("La cantidad mínima tiene que ser múltiplo de 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
    expect(patches()).toHaveLength(0);
  });

  it("muestra el error de la API y no cierra", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: "NOT_FOUND", message: "Publicación no encontrada" } }),
    });
    const { onClose } = renderModal();
    await userEvent.setup().click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Publicación no encontrada");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("itemDeVistaPrevia", () => {
  it("un artículo que no descuenta stock siempre figura Disponible, sin cantidad, aunque sea EXACTO", () => {
    const f = fila({ articulo: { ...fila().articulo, descuentaStock: false }, disponible: 0 });
    const item = itemDeVistaPrevia(f, { ...valoresDeFila(f), mostrarStock: "EXACTO" });
    expect(item?.stock).toEqual({ tipo: "DISPONIBLE", texto: "Disponible" });
  });

  it("sin disponible (sin perfil) usa 0: Sin stock", () => {
    const f = fila({ disponible: null });
    expect(itemDeVistaPrevia(f, valoresDeFila(f))?.stock.texto).toBe("Sin stock");
  });

  it("con un campo a medio escribir usa el valor guardado", () => {
    const f = fila();
    const item = itemDeVistaPrevia(f, { ...valoresDeFila(f), unidadesPorBulto: "", cantidadMinima: "x" });
    expect(item?.unidadVenta.unidades).toBe(12);
    expect(item?.cantidadMinima).toBe(2);
  });

  it("sin precio no hay tarjeta", () => {
    const f = fila({ precio: null });
    expect(itemDeVistaPrevia(f, valoresDeFila(f))).toBeNull();
  });
});
