/**
 * Catálogo general: ítems de clientes (con carrito) y de no clientes (sin carrito), filtros y
 * aviso de localidad (SPEC-PROV-011, D12, F4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import CatalogoGeneral from "./CatalogoGeneral";
import { useCarritoB2BStore } from "@/store/useCarritoB2BStore";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { addToast, sesion, nav } = vi.hoisted(() => ({
  addToast: vi.fn(),
  nav: { query: "" },
  sesion: { user: { Id: 7 }, tenant: { Id: 1 }, roles: [], permissions: [] as string[] },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const cliente = (id: number) => ({
  relacion: "CLIENTE",
  publicacionId: id,
  articuloId: id + 1000,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  descripcion: `Artículo ${id}`,
  descripcionLarga: null,
  foto: null,
  codigoBarra: `779${id}`,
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
});

const noCliente = (id: number, extra: Record<string, unknown> = {}) => ({
  relacion: "NO_CLIENTE",
  publicacionId: id,
  proveedor: { id: 300, nombre: "Mayorista Centro" },
  descripcion: `Producto público ${id}`,
  descripcionLarga: null,
  foto: null,
  marca: "Taragüí",
  rubro: "Almacén",
  categoria: { id: 2, nombre: "Almacén" },
  unidadVenta: { nombre: "Caja", unidades: 10 },
  stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  ...extra,
});

const respuesta = (data: unknown[], extra: Record<string, unknown> = {}) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 24, totalPages: 1 },
  filtros: {
    proveedores: [
      { id: 100, nombre: "Distribuidora Norte", relacion: "CLIENTE" },
      { id: 300, nombre: "Mayorista Centro", relacion: "NO_CLIENTE" },
    ],
    categorias: [{ id: 2, nombre: "Almacén" }],
  },
  zonaDisponible: true,
  ...extra,
});

const ruta = (cuerpo: unknown) => (url: string) =>
  url.startsWith("/api/marketplace/productos") ? respuestaJson(cuerpo) : undefined;

describe("CatalogoGeneral", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    nav.query = "";
    sesion.permissions = [];
    localStorage.clear();
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("muestra la tarjeta de cliente con carrito y la de no cliente sin carrito", async () => {
    simularApi(ruta(respuesta([cliente(1), noCliente(2)])));
    renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");

    expect(screen.getAllByTestId("tarjeta-catalogo")).toHaveLength(1);
    expect(screen.getAllByTestId("tarjeta-producto-publico")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /agregar artículo 1 al carrito/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /agregar producto público 2/i })).not.toBeInTheDocument();
    expect(screen.getByText("Precio no disponible")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /solicitar ser cliente de mayorista centro/i })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/300?desde=catalogo",
    );
  });

  it("agregar un ítem de cliente suma al carrito del proveedor (flujo de siempre)", async () => {
    simularApi(ruta(respuesta([cliente(1)])));
    renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");
    fireEvent.click(screen.getByRole("button", { name: /agregar artículo 1 al carrito/i }));
    expect(useCarritoB2BStore.getState().porCuenta["1:7"]).toEqual([
      { proveedorId: 100, articuloId: 1001, cantidad: 1 },
    ]);
  });

  it("muestra el precio de referencia rotulado cuando el proveedor lo publica", async () => {
    simularApi(ruta(respuesta([noCliente(2, { precioReferencia: 9000 })])));
    renderConQuery(<CatalogoGeneral />);
    expect(await screen.findByTestId("precio-referencia")).toHaveTextContent("Precio de referencia");
  });

  it("sin localidad deshabilita 'Entregan en mi zona' y avisa cómo cargarla (F4)", async () => {
    simularApi(ruta(respuesta([noCliente(2)], { zonaDisponible: false })));
    renderConQuery(<CatalogoGeneral />);
    expect(await screen.findByTestId("aviso-sin-localidad")).toHaveTextContent(/cargá la localidad/i);
    expect(screen.getByRole("switch", { name: /entregan en mi zona/i })).toBeDisabled();
  });

  it("con localidad, 'Entregan en mi zona' y 'Solo mis proveedores' viajan en la consulta", async () => {
    const fetchMock = simularApi(ruta(respuesta([cliente(1)])));
    renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");
    fireEvent.click(screen.getByRole("switch", { name: /entregan en mi zona/i }));
    fireEvent.click(screen.getByRole("switch", { name: /solo mis proveedores/i }));
    await vi.waitFor(() => {
      const urls = fetchMock.mock.calls.map(([u]) => String(u));
      expect(urls.some((u) => u.includes("entreganEnMiZona=true") && u.includes("soloMisProveedores=true"))).toBe(true);
    });
  });

  it("'En promoción' viaja en la consulta y '?enPromocion=true' lo abre activado (SPEC-PROV-013)", async () => {
    const fetchMock = simularApi(ruta(respuesta([cliente(1)])));
    const { unmount } = renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("enPromocion");
    fireEvent.click(screen.getByRole("switch", { name: "En promoción" }));
    await vi.waitFor(() => expect(String(fetchMock.mock.lastCall?.[0])).toContain("enPromocion=true"));
    unmount();

    fetchMock.mockClear();
    nav.query = "proveedor=100&enPromocion=true";
    renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");
    expect(screen.getByRole("switch", { name: "En promoción" })).toBeChecked();
    expect(String(fetchMock.mock.calls[0][0])).toContain("enPromocion=true");
  });

  it("pide 24 por página y orden A-Z por defecto", async () => {
    const fetchMock = simularApi(ruta(respuesta([cliente(1)])));
    renderConQuery(<CatalogoGeneral />);
    await screen.findByText("Artículo 1");
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("limit=24");
    expect(url).toContain("orden=az");
  });

  describe("link de una novedad y seguir al filtrar (SPEC-PROV-012)", () => {
    const perfil = (url: string) =>
      url === "/api/marketplace/proveedores/300"
        ? respuestaJson({ id: 300, nombre: "Mayorista Centro", perfil: null, seguimiento: null })
        : undefined;

    it("abre filtrado por proveedor, texto y orden, y deja seguirlo", async () => {
      nav.query = "proveedor=300&q=Yerba&orden=nuevos";
      sesion.permissions = ["marketplace:set"];
      const fetchMock = simularApi(ruta(respuesta([noCliente(2)])), perfil);
      renderConQuery(<CatalogoGeneral />);
      expect(await screen.findByRole("button", { name: "Seguir a Mayorista Centro" })).toBeInTheDocument();
      const url = String(fetchMock.mock.calls.find(([u]) => String(u).includes("/productos"))?.[0]);
      expect(url).toContain("q=Yerba");
      expect(url).toContain("proveedorId=300");
      expect(url).toContain("orden=nuevos");
    });

    it("sin filtrar por un proveedor, o sin marketplace:set, no ofrece seguir ni lo consulta", async () => {
      sesion.permissions = ["marketplace:set"];
      const fetchMock = simularApi(ruta(respuesta([noCliente(2)])), perfil);
      const { unmount } = renderConQuery(<CatalogoGeneral />);
      await screen.findByText("Producto público 2");
      unmount();
      nav.query = "proveedor=300";
      sesion.permissions = [];
      renderConQuery(<CatalogoGeneral />);
      await screen.findByText("Producto público 2");
      expect(screen.queryByTestId("seguir-filtrado")).toBeNull();
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/proveedores/"))).toBe(false);
    });
  });

  it("vacío: avisa que no hay productos", async () => {
    simularApi(ruta(respuesta([])));
    renderConQuery(<CatalogoGeneral />);
    expect(await screen.findByText(/no encontramos productos/i)).toBeInTheDocument();
  });

  it("ante un 429 avisa y no rompe", async () => {
    simularApi((url) =>
      url.startsWith("/api/marketplace/productos")
        ? respuestaError(429, "Demasiadas consultas", undefined, "TOO_MANY_REQUESTS")
        : undefined,
    );
    renderConQuery(<CatalogoGeneral />);
    expect(await screen.findByText(/muchas consultas seguidas/i)).toBeInTheDocument();
  });
});
