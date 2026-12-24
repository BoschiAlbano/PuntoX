/**
 * Tabla de publicaciones del proveedor: columnas, avisos, filtros y acciones masivas
 * (SPEC-PROV-004, D9, PD8, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PublicacionesCRUD from "./PublicacionesCRUD";
import { useUserStore } from "@/store/useUserStore";

const { addToast, useGenericApi, datos } = vi.hoisted(() => ({
  addToast: vi.fn(),
  useGenericApi: vi.fn(),
  datos: { filas: [] as unknown[] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    addToast,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: ({ children }: any) => (
      <div>{typeof children === "function" ? children(() => {}) : children}</div>
    ),
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

vi.mock("@/hooks/useGenericApi", () => ({ useGenericApi }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));

// Los modales de alta y edición se prueban aparte: acá solo se verifica que se abran
vi.mock("./PublicarArticulosModal", () => ({
  PublicarArticulosModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div>modal-publicar-articulos</div> : null,
}));
vi.mock("./EditarPublicacionModal", () => ({
  EditarPublicacionModal: ({ initialData }: { initialData: { id: number } | null }) => (
    <div>modal-editar-{initialData?.id}</div>
  ),
}));

const fetchMock = vi.fn();

const fila = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  articulo: {
    id: 100 + id,
    codigo: id,
    codigoBarra: `779000${id}`,
    descripcion: `Artículo ${id}`,
    foto: null,
    marca: "Marca Uno",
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
  descripcionLarga: null,
  quitada: false,
  fechaPublicacion: "2026-12-15T15:00:00.000Z",
  disponible: 38,
  precio: 14400,
  lista: { id: 1, nombre: "Mayorista" },
  avisos: [],
  ...extra,
});

const FILAS = [
  fila(1),
  fila(2, {
    visibilidad: "PAUSADA",
    nombreUnidadVenta: "Pack",
    unidadesPorBulto: 6,
    avisos: [{ tipo: "SIN_PRECIO", texto: "Sin precio en la lista Minorista", listaId: 2 }],
  }),
  fila(3, {
    quitada: true,
    nombreUnidadVenta: "Unidad",
    unidadesPorBulto: 1,
    precio: null,
    lista: null,
    avisos: [{ tipo: "DADO_DE_BAJA", texto: "Artículo dado de baja" }],
  }),
];

function respuestaOk(cuerpo: unknown = {}) {
  return { ok: true, status: 200, json: async () => cuerpo } as Response;
}

function renderTabla() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PublicacionesCRUD />
    </QueryClientProvider>,
  );
}

/** La tabla se dibuja dos veces (pantalla e impresión): se consulta solo la de pantalla. */
const tabla = () => within(screen.getAllByRole("grid")[0]);

/** Llamadas de escritura (las que no son el GET del listado). */
const escrituras = () => fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
const cuerpoDe = (llamada: unknown[]) => JSON.parse((llamada[1] as RequestInit).body as string);

const comoProveedor = (permissions: string[] = ["publicaciones:set"]) =>
  useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions, roles: [] });

async function elegirFilas(descripciones: string[]) {
  const usuario = userEvent.setup();
  for (const d of descripciones) {
    const filaTabla = tabla().getByText(d).closest("tr") as HTMLElement;
    await usuario.click(within(filaTabla).getByRole("checkbox"));
  }
  return usuario;
}

async function abrirMasAcciones(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(screen.getAllByRole("button", { name: /más opciones/i })[0]);
}

describe("PublicacionesCRUD", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    datos.filas = FILAS;
    useGenericApi.mockImplementation(
      (opts: { transformer?: (d: unknown) => unknown }) => ({
        data: opts.transformer ? opts.transformer(datos.filas) : datos.filas,
        paginationMeta: { page: 1, limit: 10, total: (datos.filas as unknown[]).length, totalPages: 1 },
        isLoading: false,
        isFetching: false,
        isError: false,
        saveMutation: { mutateAsync: vi.fn(), isPending: false },
        deleteMutation: { mutateAsync: vi.fn(), isPending: false },
        hardDeleteMutation: { mutateAsync: vi.fn(), isPending: false },
        refetch: vi.fn(),
        prefetchWithParams: vi.fn(),
      }),
    );
    // El listado completo (para la selección masiva) y las escrituras
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return respuestaOk({ data: datos.filas });
      return respuestaOk({ actualizadas: 2, success: true, id: 1, quitada: true });
    });
    vi.stubGlobal("fetch", fetchMock);
    comoProveedor();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    useUserStore.getState().reset();
  });

  it("pide el listado de publicaciones por la API del proveedor", () => {
    renderTabla();
    expect(useGenericApi).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "/api/portal-proveedor/publicaciones" }),
    );
  });

  it("muestra unidad, mínimo y múltiplo, precio con su lista y disponible", () => {
    renderTabla();
    const t = tabla();
    expect(t.getByText("Artículo 1")).toBeInTheDocument();
    expect(t.getByText("Caja x 12")).toBeInTheDocument();
    expect(t.getByText("Pack x 6")).toBeInTheDocument();
    expect(t.getAllByText("Mín. 2 · De a 2").length).toBe(3);
    expect(t.getAllByText("Mayorista").length).toBe(2);
    expect(t.getAllByText(/14\.400,00/).length).toBe(2);
    expect(t.getAllByText("38")).toHaveLength(3);
  });

  it("muestra los chips de visibilidad: Para clientes, Pausada y Quitada", () => {
    renderTabla();
    const t = tabla();
    expect(t.getByText("Para clientes")).toBeInTheDocument();
    expect(t.getByText("Pausada")).toBeInTheDocument();
    expect(t.getByText("Quitada")).toBeInTheDocument();
  });

  it("muestra los avisos como chips con su texto", () => {
    renderTabla();
    const t = tabla();
    expect(t.getByText("Sin precio en la lista Minorista")).toBeInTheDocument();
    expect(t.getByText("Artículo dado de baja")).toBeInTheDocument();
  });

  it("'Con avisos' manda aviso=con_avisos y 'Mostrar quitadas' manda incluirQuitadas", async () => {
    renderTabla();
    const usuario = userEvent.setup();
    const ultimosParams = () =>
      useGenericApi.mock.calls[useGenericApi.mock.calls.length - 1][0].extraParams;

    expect(ultimosParams()).toEqual({});

    await usuario.click(screen.getByRole("button", { name: /con avisos/i }));
    expect(ultimosParams()).toEqual({ aviso: "con_avisos" });

    await usuario.click(screen.getByRole("button", { name: /mostrar quitadas/i }));
    expect(ultimosParams()).toEqual({ aviso: "con_avisos", incluirQuitadas: true });
  });

  it("'Publicar artículos' abre el modal de alta", async () => {
    renderTabla();
    await userEvent.setup().click(screen.getByRole("button", { name: /publicar artículos/i }));
    expect(screen.getByText("modal-publicar-articulos")).toBeInTheDocument();
  });

  it("el botón de editar abre el modal de edición de esa publicación", async () => {
    renderTabla();
    await userEvent.setup().click(screen.getByRole("button", { name: "Editar Artículo 2" }));
    expect(screen.getByText("modal-editar-2")).toBeInTheDocument();
  });

  it("sin 'publicaciones:set' no hay alta, selección ni acciones por fila", () => {
    comoProveedor(["publicaciones:get", "publicaciones:page"]);
    renderTabla();
    expect(screen.queryByRole("button", { name: /publicar artículos/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar Artículo 1" })).not.toBeInTheDocument();
    expect(tabla().queryAllByRole("checkbox")).toHaveLength(0);
  });

  describe("visibilidad pública (PROV-011)", () => {
    it("muestra el chip Pública y el aviso SIN_CATEGORIA con el enlace para resolverlo", () => {
      datos.filas = [
        fila(4, {
          visibilidad: "PUBLICA",
          avisos: [{ tipo: "SIN_CATEGORIA", texto: "El rubro Bebidas no tiene categoría" }],
        }),
      ];
      renderTabla();
      const t = tabla();
      expect(t.getByText("Pública")).toBeInTheDocument();
      expect(t.getByText(/El rubro Bebidas no tiene categoría/)).toBeInTheDocument();
      expect(t.getByRole("link", { name: /completar categoría/i })).toHaveAttribute(
        "href",
        "/portal-proveedor/categorias",
      );
    });

    it("Hacer pública manda visibilidad PUBLICA", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);
      await usuario.click(await screen.findByRole("menuitem", { name: "Hacer pública" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(cuerpoDe(escrituras()[0])).toEqual({ ids: [1, 2], cambios: { visibilidad: "PUBLICA" } });
    });

    it("si el servidor rechaza (400), muestra su mensaje", async () => {
      fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return respuestaOk({ data: datos.filas });
        return {
          ok: false,
          status: 400,
          json: async () => ({
            error: {
              message: "El rubro Bebidas no tiene categoría",
              details: { ruta: "/portal-proveedor/categorias" },
            },
          }),
        } as Response;
      });
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1"]);
      await abrirMasAcciones(usuario);
      await usuario.click(await screen.findByRole("menuitem", { name: "Hacer pública" }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "No se pudo aplicar el cambio",
            description: "El rubro Bebidas no tiene categoría",
            color: "danger",
          }),
        ),
      );
    });
  });

  describe("quitar y volver a publicar por fila", () => {
    it("Quitar pide confirmación y alterna con DELETE ?Id=", async () => {
      renderTabla();
      const usuario = userEvent.setup();

      await usuario.click(screen.getByRole("button", { name: "Quitar Artículo 1" }));
      expect(escrituras()).toHaveLength(0);
      expect(screen.getByText("Quitar publicación")).toBeInTheDocument();

      await usuario.click(screen.getByRole("button", { name: "Quitar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(escrituras()[0][0]).toBe("/api/portal-proveedor/publicaciones?Id=1");
      expect(escrituras()[0][1].method).toBe("DELETE");
    });

    it("Volver a publicar una quitada alterna directo, sin confirmación", async () => {
      renderTabla();
      await userEvent.setup().click(screen.getByRole("button", { name: "Volver a publicar Artículo 3" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(escrituras()[0][0]).toBe("/api/portal-proveedor/publicaciones?Id=3");
      expect(escrituras()[0][1].method).toBe("DELETE");
    });
  });

  describe("acciones masivas", () => {
    it("Pausar manda PATCH { ids, cambios: { visibilidad: PAUSADA } }", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);

      await usuario.click(await screen.findByRole("menuitem", { name: "Pausar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(escrituras()[0][0]).toBe("/api/portal-proveedor/publicaciones");
      expect(escrituras()[0][1].method).toBe("PATCH");
      expect(cuerpoDe(escrituras()[0])).toEqual({
        ids: [1, 2],
        cambios: { visibilidad: "PAUSADA" },
      });
    });

    it("Reanudar manda visibilidad SOLO_CLIENTES", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);

      await usuario.click(await screen.findByRole("menuitem", { name: "Reanudar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(cuerpoDe(escrituras()[0])).toEqual({
        ids: [1, 2],
        cambios: { visibilidad: "SOLO_CLIENTES" },
      });
    });

    it("Cambiar mínimo y múltiplo abre el formulario y manda las dos cantidades", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);
      await usuario.click(await screen.findByRole("menuitem", { name: "Cambiar mínimo y múltiplo" }));

      const minimo = await screen.findByLabelText(/cantidad mínima/i);
      const multiplo = screen.getByLabelText(/múltiplo de venta/i);
      fireEvent.change(minimo, { target: { value: "6" } });
      fireEvent.change(multiplo, { target: { value: "3" } });
      await usuario.click(screen.getByRole("button", { name: "Aplicar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(cuerpoDe(escrituras()[0])).toEqual({
        ids: [1, 2],
        cambios: { cantidadMinima: 6, multiploVenta: 3 },
      });
    });

    it("Cambiar unidad manda el nombre y las unidades por bulto", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);
      await usuario.click(await screen.findByRole("menuitem", { name: "Cambiar unidad" }));

      const nombre = await screen.findByLabelText(/nombre de la unidad/i);
      const unidades = screen.getByLabelText(/unidades por bulto/i);
      fireEvent.change(nombre, { target: { value: "Caja" } });
      fireEvent.change(unidades, { target: { value: "24" } });
      await usuario.click(screen.getByRole("button", { name: "Aplicar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(cuerpoDe(escrituras()[0])).toEqual({
        ids: [1, 2],
        cambios: { nombreUnidadVenta: "Caja", unidadesPorBulto: 24 },
      });
    });

    it("Quitar pide confirmación y manda PATCH con quitar: true", async () => {
      renderTabla();
      const usuario = await elegirFilas(["Artículo 1", "Artículo 2"]);
      await abrirMasAcciones(usuario);
      await usuario.click(await screen.findByRole("menuitem", { name: "Quitar" }));

      expect(escrituras()).toHaveLength(0);
      expect(screen.getByText("Quitar publicaciones")).toBeInTheDocument();
      expect(screen.getByText(/2 publicaciones dejarán de verse/i)).toBeInTheDocument();

      await usuario.click(screen.getByRole("button", { name: "Quitar" }));

      await waitFor(() => expect(escrituras()).toHaveLength(1));
      expect(cuerpoDe(escrituras()[0])).toEqual({ ids: [1, 2], cambios: { quitar: true } });
    });
  });
});
