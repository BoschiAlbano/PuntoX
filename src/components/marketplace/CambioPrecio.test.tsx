/**
 * Cambios de precio programados en el catálogo, el carrito y las novedades (SPEC-PREC-001: D10, D11, Q9, C5, C11).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { RenglonCarritoValidadoDto } from "@/hooks/useMarketplace";
import { textoCambioPrecio } from "./CambioPrecio";
import { FilaCarrito } from "./carrito/FilaCarrito";
import { DetalleNovedadModal } from "./DetalleNovedadModal";
import { renglonValidado } from "./fixtures-pedidos";
import { TarjetaCatalogo, type ItemTarjetaCatalogo } from "./TarjetaCatalogo";
import { llamadas, renderConQuery, respuestaJson, simularApi } from "./test-utils";

const { sesion } = vi.hoisted(() => ({ sesion: { roles: [], permissions: [] as string[] } }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const sube = { fecha: "2026-12-07", precio: 10800, sube: true };
const baja = { fecha: "2026-12-07", precio: 9000.5, sube: false };
const aviso = () => screen.getByTestId("aviso-cambio-precio");

describe("textos", () => {
  it("sube, baja y con promoción", () => {
    expect(textoCambioPrecio(sube)).toBe("Sube el 07/12 a $10.800");
    expect(textoCambioPrecio(baja)).toBe("Baja el 07/12 a $9.000,50");
    expect(textoCambioPrecio(sube, true)).toBe("El precio de lista sube el 07/12 a $10.800");
    expect(textoCambioPrecio(baja, true)).toBe("El precio de lista baja el 07/12 a $9.000,50");
  });
});

describe("TarjetaCatalogo", () => {
  const promocion = { nombre: "Semana", precio: 8000, porcentaje: 20, fechaHasta: "2026-12-13", maximoPorPedido: null };
  const item = (extra: Partial<ItemTarjetaCatalogo>): ItemTarjetaCatalogo => ({
    descripcion: "Coca-Cola",
    foto: null,
    marca: "",
    unidadVenta: { nombre: "Caja", unidades: 12 },
    cantidadMinima: 1,
    multiploVenta: 1,
    precio: 10000,
    precioPorUnidad: 833.33,
    precioSinIva: null,
    stock: { tipo: "DISPONIBLE", texto: "Disponible" },
    ...extra,
  });

  it("avisa el cambio; con promoción aclara que es el de lista", () => {
    const { rerender } = render(<TarjetaCatalogo item={item({ cambioPrecio: sube })} />);
    expect(aviso()).toHaveTextContent(/^Sube el 07\/12 a \$10\.800$/);
    rerender(<TarjetaCatalogo item={item({ cambioPrecio: sube, promocion })} />);
    expect(aviso()).toHaveTextContent(/^El precio de lista sube el 07\/12 a \$10\.800$/);
    // La promoción por cantidad no cambia el precio que se ve en la tarjeta
    rerender(<TarjetaCatalogo item={item({ cambioPrecio: baja, promoCantidad: [{ cantidad: 6, porcentaje: 10 }] })} />);
    expect(aviso()).toHaveTextContent(/^Baja el/);
  });

  it("sin cambio, o sin la clave, no muestra nada", () => {
    const { rerender } = render(<TarjetaCatalogo item={item({ cambioPrecio: null })} />);
    expect(screen.queryByTestId("aviso-cambio-precio")).toBeNull();
    rerender(<TarjetaCatalogo item={item({})} />);
    expect(screen.queryByTestId("aviso-cambio-precio")).toBeNull();
  });
});

describe("FilaCarrito", () => {
  const fila = (extra: Partial<RenglonCarritoValidadoDto>) => (
    <FilaCarrito articuloId={5} cantidad={2} validado={renglonValidado(5, extra)} onCantidad={vi.fn()} onQuitar={vi.fn()} />
  );
  const tramo = { cantidad: 2, precioUnitario: 9000, subtotal: 18000, promocion: null, porcentaje: null };

  it("avisa el cambio a precio de lista", () => {
    render(fila({ cambioPrecio: sube, tramos: [tramo] }));
    expect(aviso()).toHaveTextContent(/^Sube el 07\/12 a \$10\.800$/);
  });

  it("con promoción del proveedor o por cantidad dice 'El precio de lista'", () => {
    const { rerender } = render(
      fila({
        cambioPrecio: sube,
        tramos: [{ ...tramo, promocion: "Semana" }],
        promocion: { nombre: "Semana", hasta: "2026-12-13", topePorPedido: null },
      }),
    );
    expect(aviso()).toHaveTextContent(/^El precio de lista sube/);
    rerender(fila({ cambioPrecio: baja, tramos: [{ ...tramo, porcentaje: 10 }] }));
    expect(aviso()).toHaveTextContent(/^El precio de lista baja/);
  });

  it("sin cambio no muestra nada", () => {
    render(fila({ cambioPrecio: null }));
    expect(screen.queryByTestId("aviso-cambio-precio")).toBeNull();
  });
});

describe("DetalleNovedadModal: cambio de precio", () => {
  const enlazado = {
    relacion: "NO_CLIENTE",
    publicacionId: 9,
    proveedor: { id: 100, nombre: "Distribuidora Norte" },
    descripcion: "Yerba 1 kg",
    foto: null,
    unidadVenta: { nombre: "Caja", unidades: 10 },
    precioReferencia: 5000,
    enPromocion: true,
    precioPromocion: 4000,
    stock: { tipo: "DISPONIBLE", texto: "Disponible" },
  };
  const renglon = (publicacionId: number, extra: Record<string, unknown> = {}) => ({
    publicacionId,
    descripcion: `Artículo ${publicacionId}`,
    foto: null,
    unidadVenta: { nombre: "Caja", unidades: 12 },
    precioAnterior: 10000,
    precioNuevo: 10800,
    sube: true,
    ...extra,
  });
  const tabla = (data: unknown[], total = data.length, page = 1) => ({
    data,
    pagination: { total, page, limit: 10, totalPages: Math.ceil(total / 10) },
  });
  const detalle = (cambioPrecio: unknown, extra: Record<string, unknown> = {}) => ({
    id: 5,
    proveedor: { id: 100, nombre: "Distribuidora Norte", logo: null },
    tipo: "CAMBIO_PRECIO",
    titulo: "Nuevos precios",
    mensaje: "Actualizamos los precios",
    imagenUrl: null,
    fecha: "2026-12-01T11:00:00.000Z",
    leida: false,
    cantidadArticulos: 1,
    articulos: [enlazado],
    articulosOcultos: 0,
    esCliente: true,
    verTodos: false,
    cambioPrecio,
    ...extra,
  });
  const abrir = (responder: (page: number) => unknown) => {
    const fetchMock = simularApi((url, init) => {
      if (!url.startsWith("/api/marketplace/novedades")) return undefined;
      if (init?.method === "PATCH") return respuestaJson({ ok: true });
      return respuestaJson(responder(Number(new URL(url, "http://x").searchParams.get("page"))));
    });
    renderConQuery(<DetalleNovedadModal id={5} onCerrar={vi.fn()} />);
    return fetchMock;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    sesion.permissions = ["marketplace:get", "marketplace:set"];
  });

  it("el cliente ve la tabla con los dos precios, y no la lista de enlazados", async () => {
    const articulos = tabla([renglon(1), renglon(2, { precioNuevo: 9000, sube: false })]);
    const fetchMock = abrir(() => detalle({ fecha: "2026-12-07", estado: "PROGRAMADO", articulos }));
    const t = await screen.findByRole("table", { name: "Cambios de precio" });
    expect(screen.getByText("Desde el lunes 07/12")).toBeInTheDocument();
    expect(within(t).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Producto",
      "Precio de antes",
      "Precio nuevo",
    ]);
    const [primera, segunda] = screen.getAllByTestId("fila-cambio-precio");
    expect(primera).toHaveTextContent(/\$10\.000.*\$10\.800Sube/);
    expect(segunda).toHaveTextContent(/\$10\.000.*\$9\.000Baja/);
    expect(screen.queryByTestId("articulo-novedad")).toBeNull();

    const ver = within(primera).getByRole("link", { name: "Ver Artículo 1" });
    expect(ver.getAttribute("href")).toContain("proveedor=100&q=Art");
    ver.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(ver);
    expect(llamadas(fetchMock, "PATCH").map(([, init]) => JSON.parse(String(init?.body)))).toContainEqual({
      comunicadoId: 5,
      accion: "CLIC",
    });
  });

  it("pagina la tabla y marca leída una sola vez", async () => {
    const fetchMock = abrir((page) =>
      detalle({ fecha: "2026-12-07", estado: "PROGRAMADO", articulos: tabla([renglon(page)], 12, page) }),
    );
    await screen.findByText("Artículo 1");
    fireEvent.click(screen.getByRole("button", { name: /pagination item 2/i }));
    expect(await screen.findByText("Artículo 2")).toBeInTheDocument();
    expect(screen.queryByText("Artículo 1")).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("?Id=5&page=2&limit=10"))).toBe(true);
    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
  });

  it("aplicado: 'Ya rige desde el…'", async () => {
    abrir(() => detalle({ fecha: "2026-12-07", estado: "APLICADO", articulos: tabla([renglon(1)]) }));
    expect(await screen.findByText("Ya rige desde el 07/12")).toBeInTheDocument();
  });

  it("cancelado: lo avisa y no presenta el precio como nuevo", async () => {
    abrir(() => detalle({ fecha: "2026-12-07", estado: "CANCELADO", articulos: tabla([renglon(1)]) }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este cambio se canceló");
    expect(screen.queryByText(/desde el/i)).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Precio cancelado" })).toBeInTheDocument();
    expect(screen.getByText("$10.800").tagName).toBe("DEL");
    expect(screen.queryByText("Sube")).toBeNull();
  });

  it("tabla vacía: lo explica", async () => {
    abrir(() => detalle({ fecha: "2026-12-07", estado: "PROGRAMADO", articulos: tabla([]) }));
    expect(await screen.findByText(/ninguno de los productos .* cambia de precio en tu lista/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("quien no es cliente la ve sin importes y puede pedir ser cliente", async () => {
    abrir(() => detalle({ fecha: "2026-12-07", estado: "PROGRAMADO", articulos: null }, { esCliente: false }));
    expect(await screen.findByText("Desde el lunes 07/12")).toBeInTheDocument();
    expect(screen.getByTestId("articulo-novedad")).toHaveTextContent("Yerba 1 kg");
    expect(screen.getByRole("dialog").textContent).not.toContain("$");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: "Pedí ser cliente para ver los precios" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/100?solicitar=1",
    );
  });

  it("un comunicado manual se muestra como siempre", async () => {
    abrir(() => detalle(null, { esCliente: false }));
    expect(await screen.findByTestId("articulo-novedad")).toHaveTextContent("$5.000");
    expect(screen.queryByTestId("estado-cambio-precio")).toBeNull();
    expect(screen.queryByRole("button", { name: /pedí ser cliente/i })).toBeNull();
  });
});
