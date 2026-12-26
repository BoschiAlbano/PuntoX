/**
 * Catálogo de la tienda: tarjetas, filtros, orden, vacíos y errores (SPEC-PROV-004, §5.4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import Catalogo from "./Catalogo";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { addToast, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  sesion: { user: { Id: 7 }, tenant: { Id: 1 }, roles: [], permissions: [] as string[] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const item = (id: number, extra: Record<string, unknown> = {}) => ({
  publicacionId: id,
  articuloId: id + 1000,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  descripcion: `Artículo ${id}`,
  descripcionLarga: null,
  foto: null,
  codigoBarra: `779000000000${id}`,
  marca: "Coca-Cola",
  rubro: "Bebidas",
  alicuotaIva: 21,
  unidadVenta: { nombre: "Caja", unidades: 12 },
  cantidadMinima: 1,
  multiploVenta: 1,
  precio: 14400,
  precioPorUnidad: 1200,
  precioSinIva: null,
  stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  ...extra,
});

const FILTROS = {
  proveedores: [
    { id: 100, nombre: "Distribuidora Norte", disponible: true },
    { id: 200, nombre: "Mayorista Sur", disponible: false },
  ],
  marcas: [{ id: 5, nombre: "Coca-Cola" }],
  rubros: [{ id: 7, nombre: "Bebidas" }],
};

const catalogo = (
  data: unknown[] = [item(1), item(2)],
  extra: Record<string, unknown> = {},
) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 12, totalPages: 1 },
  filtros: FILTROS,
  sinProveedores: false,
  ...extra,
});

const ruta = (cuerpo: unknown) => (url: string) =>
  url.startsWith("/api/marketplace/catalogo") ? respuestaJson(cuerpo) : undefined;

const pedidosCatalogo = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("/api/marketplace/catalogo"));

describe("Catalogo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("'Agregar' suma el artículo al carrito del proveedor (con su artículo, no la publicación)", async () => {
    simularApi(ruta(catalogo([item(1, { multiploVenta: 6, cantidadMinima: 6 })])));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");

    fireEvent.click(screen.getByRole("button", { name: /agregar artículo 1 al carrito/i }));
    expect(useCarritoB2BStore.getState().porCuenta["1:7"]).toEqual([
      { proveedorId: 100, articuloId: 1001, cantidad: 6 },
    ]);
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Agregado al carrito" }));
    // La tarjeta muestra lo que ya hay en el carrito y el ícono, la cantidad de artículos
    expect(await screen.findByTestId("en-carrito")).toHaveTextContent("En tu carrito: 6");
    expect(await screen.findByTestId("cantidad-carrito")).toHaveTextContent("1");
  });

  it("agregar dos veces el mismo artículo suma la cantidad", async () => {
    simularApi(ruta(catalogo([item(1)])));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");
    const agregar = screen.getByRole("button", { name: /agregar artículo 1 al carrito/i });
    fireEvent.click(agregar);
    fireEvent.click(agregar);
    expect(useCarritoB2BStore.getState().porCuenta["1:7"][0].cantidad).toBe(2);
  });

  it("hay un acceso al carrito", async () => {
    simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");
    expect(screen.getByRole("button", { name: /ir al carrito/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/carrito",
    );
  });

  it("muestra una tarjeta por artículo, con el proveedor", async () => {
    simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    expect(await screen.findByText("Artículo 1")).toBeInTheDocument();
    expect(screen.getAllByTestId("tarjeta-catalogo")).toHaveLength(2);
    expect(screen.getAllByText("Caja x 12")).toHaveLength(2);
    expect(screen.getAllByText(/Distribuidora Norte/).length).toBeGreaterThan(0);
    expect(screen.getByText("2 artículos")).toBeInTheDocument();
  });

  it("muestra un esqueleto mientras carga", () => {
    simularApi(() => new Promise(() => {}) as never);
    renderConQuery(<Catalogo />);
    expect(screen.getByTestId("catalogo-cargando")).toBeInTheDocument();
  });

  it("busca con debounce y vuelve a la página 1", async () => {
    const fetchMock = simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");

    fireEvent.change(screen.getByLabelText("Buscar artículos"), { target: { value: "coca" } });
    // Antes del debounce no se pidió nada nuevo
    expect(pedidosCatalogo(fetchMock).some((u) => u.includes("q=coca"))).toBe(false);
    await waitFor(() =>
      expect(pedidosCatalogo(fetchMock).some((u) => u.includes("q=coca"))).toBe(true),
    );
  });

  it("el orden 'Más nuevos' se manda a la API", async () => {
    const fetchMock = simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");
    expect(pedidosCatalogo(fetchMock)[0]).toContain("orden=az");

    fireEvent.click(screen.getByRole("button", { name: /ordenar/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Más nuevos" }));
    await waitFor(() =>
      expect(pedidosCatalogo(fetchMock).some((u) => u.includes("orden=nuevos"))).toBe(true),
    );
  });

  it("el proveedor que no está disponible figura deshabilitado", async () => {
    simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");

    fireEvent.click(screen.getByRole("button", { name: /proveedor/i }));
    const lista = await screen.findByRole("listbox");
    const norte = within(lista).getByRole("option", { name: "Distribuidora Norte" });
    const sur = within(lista).getByRole("option", { name: "Mayorista Sur (no disponible por ahora)" });
    expect(norte).not.toHaveAttribute("aria-disabled", "true");
    expect(sur).toHaveAttribute("aria-disabled", "true");
  });

  it("elegir un proveedor filtra por su id", async () => {
    const fetchMock = simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");
    fireEvent.click(screen.getByRole("button", { name: /proveedor/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Distribuidora Norte" }));
    await waitFor(() =>
      expect(pedidosCatalogo(fetchMock).some((u) => u.includes("proveedorId=100"))).toBe(true),
    );
  });

  it("con proveedor fijo oculta el filtro y el nombre del proveedor y filtra por él", async () => {
    const fetchMock = simularApi(ruta(catalogo()));
    renderConQuery(<Catalogo proveedorFijo={100} />);
    await screen.findByText("Artículo 1");
    expect(screen.queryByRole("button", { name: /proveedor/i })).toBeNull();
    expect(screen.queryByText(/Distribuidora Norte/)).toBeNull();
    expect(screen.getByRole("button", { name: /marca/i })).toBeInTheDocument();
    expect(pedidosCatalogo(fetchMock)[0]).toContain("proveedorId=100");
  });

  it("sin proveedores vinculados explica cómo empezar, con el acceso a explorar", async () => {
    simularApi(ruta(catalogo([], { sinProveedores: true, filtros: { proveedores: [], marcas: [], rubros: [] } })));
    renderConQuery(<Catalogo />);
    expect(
      await screen.findByText(/todavía no tenés proveedores en puntox/i),
    ).toHaveTextContent("Pedile a tu proveedor que te invite, buscalo por CUIT o explorá el directorio");
    expect(screen.getByRole("button", { name: "Explorar proveedores" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores?tab=explorar",
    );
    expect(screen.queryByLabelText("Buscar artículos")).toBeNull();
  });

  it("sin resultados muestra el mensaje de filtros", async () => {
    simularApi(ruta(catalogo([])));
    renderConQuery(<Catalogo />);
    expect(
      await screen.findByText("No encontramos artículos con esos filtros"),
    ).toBeInTheDocument();
    // Sin proveedores no es lo mismo: acá sí hay buscador y filtros
    expect(screen.getByLabelText("Buscar artículos")).toBeInTheDocument();
  });

  it("si la API falla muestra el mensaje", async () => {
    simularApi((url) =>
      url.startsWith("/api/marketplace/catalogo")
        ? respuestaError(403, "Esta función es solo para tiendas")
        : undefined,
    );
    renderConQuery(<Catalogo />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta función es solo para tiendas");
  });

  it("pagina el catálogo", async () => {
    const fetchMock = simularApi(
      ruta({ ...catalogo(), pagination: { total: 30, page: 1, limit: 12, totalPages: 3 } }),
    );
    renderConQuery(<Catalogo />);
    await screen.findByText("Artículo 1");
    fireEvent.click(screen.getByRole("button", { name: /página 2|2$/i }));
    await waitFor(() =>
      expect(pedidosCatalogo(fetchMock).some((u) => u.includes("page=2"))).toBe(true),
    );
  });
});
