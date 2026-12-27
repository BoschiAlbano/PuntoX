/**
 * Novedades de la tienda (SPEC-PROV-012, D11).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import Novedades from "./Novedades";
import { NOVEDADES_SIN_LEER_QUERY_KEY, pedirNovedadesSinLeer } from "./claves-novedades";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const { nav, sesion } = vi.hoisted(() => ({
  nav: { query: "", push: vi.fn(), replace: vi.fn() },
  sesion: { roles: [], permissions: [] as string[] },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/compras/marketplace/novedades",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

const novedad = (extra: Record<string, unknown> = {}) => ({
  id: 5,
  proveedor: { id: 100, nombre: "Distribuidora Norte", logo: null },
  tipo: "AVISO",
  titulo: "No hay reparto el lunes",
  mensaje: "Volvemos el martes",
  imagenUrl: null,
  fecha: "2026-12-26T11:00:00.000Z",
  leida: false,
  cantidadArticulos: 1,
  ...extra,
});

const articulo = {
  relacion: "NO_CLIENTE",
  publicacionId: 9,
  proveedor: { id: 100, nombre: "Distribuidora Norte" },
  descripcion: "Yerba 1 kg",
  descripcionLarga: null,
  foto: null,
  marca: "",
  rubro: "",
  categoria: null,
  unidadVenta: { nombre: "Caja", unidades: 10 },
  motivoSinReferencia: "OCULTOS",
  stock: { tipo: "SIN_STOCK", texto: "Sin stock" },
};

const detalle = (extra: Record<string, unknown> = {}) =>
  novedad({ articulos: [articulo], articulosOcultos: 0, esCliente: false, verTodos: false, ...extra });

const api = (lista: unknown[], elDetalle: () => Promise<unknown> = () => respuestaJson(detalle())) =>
  simularApi((url, init) => {
    if (url.startsWith("/api/marketplace/avisos-reposicion")) return respuestaJson({ publicacionIds: [] });
    if (!url.startsWith("/api/marketplace/novedades")) return undefined;
    if (init?.method === "PATCH") return respuestaJson({ ok: true });
    if (url.includes("soloContador")) return respuestaJson({ sinLeer: 1 });
    if (url.includes("Id=5")) return elDetalle();
    return respuestaJson({
      data: lista,
      pagination: { total: lista.length, page: 1, limit: 12, totalPages: lista.length ? 1 : 0 },
      sinLeer: 1,
      filtros: { proveedores: [{ id: 100, nombre: "Distribuidora Norte" }] },
    });
  });

const acciones = (fetchMock: ReturnType<typeof vi.fn>) =>
  llamadas(fetchMock, "PATCH").map(([, init]) => JSON.parse(String(init?.body)));

describe("Novedades", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    nav.query = "";
    sesion.permissions = ["marketplace:get", "marketplace:set"];
  });

  it("lista lo recibido y abrir una lleva a su URL, sin marcarla leída por listarla", async () => {
    const fetchMock = api([novedad()]);
    renderConQuery(<Novedades />);
    fireEvent.click(await screen.findByRole("button", { name: /no hay reparto el lunes/i }));
    expect(screen.getByText("Sin leer")).toBeInTheDocument();
    expect(nav.push).toHaveBeenCalledWith("/compras/marketplace/novedades?id=5", { scroll: false });
    expect(acciones(fetchMock)).toEqual([]);
  });

  it("'Sin leer' viaja en la consulta", async () => {
    const fetchMock = api([novedad()]);
    renderConQuery(<Novedades />);
    fireEvent.click(await screen.findByRole("switch", { name: "Sin leer (1)" }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("sinLeer=true"))).toBe(true),
    );
  });

  it("vacía invita a explorar proveedores", async () => {
    api([]);
    renderConQuery(<Novedades />);
    expect(await screen.findByText(/todavía no tenés novedades/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explorar proveedores" })).toBeInTheDocument();
  });

  it("?id= abre el detalle, manda LEER una vez y refresca el menú y la campanita", async () => {
    nav.query = "id=5";
    const campanita = vi.fn(async () => 1);
    function MenuYCampanita() {
      useQuery({ queryKey: NOVEDADES_SIN_LEER_QUERY_KEY, queryFn: pedirNovedadesSinLeer });
      useQuery({ queryKey: ["notificaciones"], queryFn: campanita });
      return null;
    }
    const fetchMock = api([]);
    renderConQuery(
      <>
        <MenuYCampanita />
        <Novedades />
      </>,
    );
    expect(await screen.findByText("Volvemos el martes")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("No hay reparto el lunes");
    await waitFor(() => expect(campanita).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("soloContador"))).toHaveLength(2);
    expect(acciones(fetchMock)).toEqual([{ comunicadoId: 5, accion: "LEER" }]);
  });

  it("'Ver' abre el catálogo en ese artículo y cuenta el clic sin esperar; sin stock ofrece el aviso", async () => {
    nav.query = "id=5";
    const fetchMock = api([]);
    renderConQuery(<Novedades />);
    const ver = await screen.findByRole("link", { name: "Ver Yerba 1 kg" });
    expect(ver).toHaveAttribute("href", "/compras/marketplace/productos?proveedor=100&q=Yerba+1+kg");
    expect(screen.getByRole("button", { name: "Avisame cuando haya Yerba 1 kg" })).toBeInTheDocument();

    ver.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(ver);
    expect(acciones(fetchMock)).toContainEqual({ comunicadoId: 5, accion: "CLIC" });
    expect(llamadas(fetchMock, "PATCH").at(-1)?.[1]?.keepalive).toBe(true);
  });

  it("un artículo en promoción muestra los dos precios, la marca y la vigencia (SPEC-PROV-013)", async () => {
    nav.query = "id=5";
    const deCliente = {
      ...articulo,
      relacion: "CLIENTE",
      precio: 10000,
      promocion: { nombre: "Semana", precio: 8000, porcentaje: 20, fechaHasta: "2026-12-13", maximoPorPedido: null },
      promoCantidad: [],
    };
    const publico = { ...articulo, publicacionId: 10, descripcion: "Fideos", enPromocion: true };
    const conPrecio = {
      ...publico,
      publicacionId: 11,
      motivoSinReferencia: undefined,
      precioReferencia: 5000,
      precioPromocion: 4000,
    };
    api([], () => respuestaJson(detalle({ articulos: [deCliente, publico, conPrecio] })));
    renderConQuery(<Novedades />);
    const promos = await screen.findAllByTestId("promocion-novedad");
    expect(promos.map((p) => p.textContent)).toEqual([
      "Precio de lista: $10.000Precio con promoción: $8.000Promo -20 %Hasta el 13/12",
      "En promoción",
      "Precio de lista: $5.000Precio con promoción: $4.000En promoción",
    ]);
    expect(screen.getAllByText(/\$10\.000/)).toHaveLength(1);
    expect(screen.getByText(/el precio lo ven los clientes/i)).toBeInTheDocument();
  });

  it("si no es cliente y hay artículos ocultos, ofrece pedir ser cliente", async () => {
    nav.query = "id=5";
    api([], () => respuestaJson(detalle({ articulosOcultos: 2 })));
    renderConQuery(<Novedades />);
    expect(await screen.findByRole("button", { name: "Pedí ser cliente para ver el resto" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/100?solicitar=1",
    );
  });

  it("si es cliente dice que algunos ya no están, y con verTodos enlaza el catálogo", async () => {
    nav.query = "id=5";
    api([], () => respuestaJson(detalle({ articulosOcultos: 2, esCliente: true, verTodos: true })));
    renderConQuery(<Novedades />);
    expect(await screen.findByText(/algunos productos ya no están disponibles/i)).toBeInTheDocument();
    expect(screen.queryByText(/pedí ser cliente/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Ver todos los nuevos" })).toHaveAttribute(
      "href",
      "/compras/marketplace/productos?proveedor=100&orden=nuevos",
    );
  });

  it("sin marketplace:set lee, pero no ofrece pedir ser cliente ni avisos", async () => {
    nav.query = "id=5";
    sesion.permissions = ["marketplace:get"];
    const fetchMock = api([], () => respuestaJson(detalle({ articulosOcultos: 2 })));
    renderConQuery(<Novedades />);
    await screen.findByRole("link", { name: "Ver Yerba 1 kg" });
    expect(screen.queryByRole("button", { name: /pedí ser cliente|avisame/i })).toBeNull();
    await waitFor(() => expect(acciones(fetchMock)).toEqual([{ comunicadoId: 5, accion: "LEER" }]));
  });

  it("una retirada dice que ya no está, y cerrar limpia la URL", async () => {
    nav.query = "id=5";
    api([], () => respuestaError(404, "No encontramos esta novedad", undefined, "NOT_FOUND"));
    renderConQuery(<Novedades />);
    expect(await screen.findByText("Esta novedad ya no está disponible.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /close|cerrar/i }));
    expect(nav.replace).toHaveBeenCalledWith("/compras/marketplace/novedades", { scroll: false });
  });
});
