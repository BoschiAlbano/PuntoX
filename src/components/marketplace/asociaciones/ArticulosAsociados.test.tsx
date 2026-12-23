/**
 * "Artículos asociados" de la tienda: lista, filtro por proveedor, editar y borrar (SPEC-PROV-009, D13, R5).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import ArticulosAsociados, { textoFactor } from "./ArticulosAsociados";
import { leerFactor } from "./EditarAsociacionModal";
import { llamadas, renderConQuery, respuestaError, respuestaJson, simularApi } from "../test-utils";

const { addToast, sesion } = vi.hoisted(() => ({
  addToast: vi.fn(),
  sesion: {
    user: { Id: 7 },
    tenant: { Id: 1 },
    roles: [] as Array<{ Tipo: string }>,
    permissions: ["marketplace:set"] as string[],
  },
}));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("@/store/useUserStore", () => ({ useUserStore: () => sesion }));

// Tabla de prueba: una fila por asociación, con búsqueda, orden y página
vi.mock("@/components/shared/GenericTable", () => ({
  default: (props: any) => (
    <div data-testid="generic-table">
      <input
        aria-label="buscar"
        value={props.search}
        onChange={(e) => props.onSearchChange(e.target.value)}
      />
      <p>{props.emptyText}</p>
      {props.extraRightContent}
      <button onClick={() => props.onSortChange({ column: "factor", direction: "ascending" })}>
        ordenar-factor
      </button>
      {props.data.map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
}));

// Buscador de artículos de prueba: un botón que "elige" un artículo
vi.mock("@/components/portal-proveedor/pedidos/BuscadorArticulo", () => ({
  BuscadorArticulo: ({ onElegir }: any) => (
    <button onClick={() => onElegir({ id: 88, descripcion: "Pepsi 500 ml", codigoBarra: "7790000000011" })}>
      elegir-pepsi
    </button>
  ),
}));

const asociacion = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  proveedorTenantId: 100,
  proveedor: "Distribuidora Norte S.R.L.",
  articuloProveedorId: 500 + id,
  codigoProveedor: 1200 + id,
  descripcionProveedor: `Gaseosa 500 ml ${id}`,
  articulo: { id: 10 + id, codigo: 30 + id, descripcion: `Coca-Cola 500 ml ${id}`, codigoBarra: "779", estaEliminado: false },
  factor: 12,
  fechaActualizacion: "2026-12-05T15:00:00.000Z",
  ...extra,
});

const lista = (data: unknown[]) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 10, totalPages: 1 },
});

const rutaAsociaciones = (cuerpo: unknown) => (url: string, init?: RequestInit) =>
  url.startsWith("/api/marketplace/asociaciones?") && !init?.method ? respuestaJson(cuerpo) : undefined;

const VINCULOS = {
  data: [
    { id: 1, estado: "APROBADO", proveedor: { tenantId: 100, razonSocial: "Norte S.R.L.", nombreFantasia: "Distribuidora Norte" } },
    { id: 2, estado: "APROBADO", proveedor: { tenantId: 200, razonSocial: "Sur S.A.", nombreFantasia: null } },
  ],
};
const rutaVinculos = (url: string) =>
  url.startsWith("/api/marketplace/vinculos") ? respuestaJson(VINCULOS) : undefined;

const urlsDeAsociaciones = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .map(([url, init]) => ({ url: String(url), metodo: init?.method }))
    .filter((c) => c.url.startsWith("/api/marketplace/asociaciones?") && !c.metodo)
    .map((c) => c.url);

describe("ArticulosAsociados", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion.permissions = ["marketplace:set"];
    sesion.roles = [];
  });

  it("muestra el artículo del proveedor con su código, el tuyo, el factor y la fecha", async () => {
    simularApi(rutaAsociaciones(lista([asociacion(1)])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);

    const fila = await screen.findByTestId("fila-1");
    const proveedor = within(fila).getByTestId("celda-1-proveedor");
    expect(proveedor).toHaveTextContent("Gaseosa 500 ml 1");
    expect(proveedor).toHaveTextContent("Código 1201");
    expect(proveedor).toHaveTextContent("Distribuidora Norte S.R.L.");
    expect(within(fila).getByTestId("celda-1-articulo")).toHaveTextContent("Coca-Cola 500 ml 1");
    expect(within(fila).getByTestId("celda-1-factor")).toHaveTextContent("12");
    expect(within(fila).getByTestId("celda-1-fecha")).toHaveTextContent("05/12/2026");
  });

  it("marca el artículo de la tienda dado de baja", async () => {
    simularApi(
      rutaAsociaciones(
        lista([asociacion(1, { articulo: { id: 11, codigo: 31, descripcion: "Vieja", codigoBarra: "1", estaEliminado: true } })]),
      ),
      rutaVinculos,
    );
    renderConQuery(<ArticulosAsociados />);

    expect(await screen.findByTestId("celda-1-articulo")).toHaveTextContent("Dado de baja");
  });

  it("filtra por proveedor, busca y ordena en el servidor", async () => {
    const fetchMock = simularApi(rutaAsociaciones(lista([asociacion(1)])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);
    await screen.findByTestId("fila-1");
    expect(urlsDeAsociaciones(fetchMock)[0]).toContain("sortBy=fecha");
    expect(urlsDeAsociaciones(fetchMock)[0]).toContain("sortOrder=desc");
    expect(urlsDeAsociaciones(fetchMock)[0]).not.toContain("proveedorTenantId");

    fireEvent.click(screen.getByRole("button", { name: /filtrar por proveedor/i }));
    fireEvent.click(await screen.findByRole("option", { name: "Distribuidora Norte" }));
    await waitFor(() =>
      expect(urlsDeAsociaciones(fetchMock).some((u) => u.includes("proveedorTenantId=100"))).toBe(true),
    );

    fireEvent.change(screen.getByLabelText("buscar"), { target: { value: "gaseosa" } });
    await waitFor(() => expect(urlsDeAsociaciones(fetchMock).some((u) => u.includes("q=gaseosa"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "ordenar-factor" }));
    await waitFor(() =>
      expect(
        urlsDeAsociaciones(fetchMock).some((u) => u.includes("sortBy=factor") && u.includes("sortOrder=asc")),
      ).toBe(true),
    );
  });

  it("editar el factor manda solo el factor", async () => {
    const fetchMock = simularApi(
      rutaAsociaciones(lista([asociacion(1)])),
      rutaVinculos,
      (url, init) =>
        url === "/api/marketplace/asociaciones" && init?.method === "PATCH"
          ? respuestaJson({ id: 1 })
          : undefined,
    );
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /editar la asociación de gaseosa 500 ml 1/i }));
    const modal = await screen.findByRole("dialog");
    expect(within(modal).getByText("Gaseosa 500 ml 1", { exact: false })).toBeInTheDocument();
    expect(within(modal).getByTestId("articulo-actual")).toHaveTextContent("Coca-Cola 500 ml 1");
    // Sin cambios no se puede guardar
    expect(within(modal).getByRole("button", { name: "Guardar" })).toBeDisabled();

    fireEvent.change(within(modal).getByLabelText("Factor"), { target: { value: "6" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(String(llamadas(fetchMock, "PATCH")[0][1]?.body))).toEqual({ Id: 1, factor: 6 });
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Asociación guardada" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("editar el artículo manda el artículo elegido y el factor si cambió", async () => {
    const fetchMock = simularApi(
      rutaAsociaciones(lista([asociacion(1)])),
      rutaVinculos,
      (url, init) =>
        url === "/api/marketplace/asociaciones" && init?.method === "PATCH"
          ? respuestaJson({ id: 1 })
          : undefined,
    );
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /editar la asociación/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: "elegir-pepsi" }));
    expect(within(modal).getByTestId("articulo-actual")).toHaveTextContent("Pepsi 500 ml");
    fireEvent.change(within(modal).getByLabelText("Factor"), { target: { value: "1,5" } });
    fireEvent.click(within(modal).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(llamadas(fetchMock, "PATCH")).toHaveLength(1));
    expect(JSON.parse(String(llamadas(fetchMock, "PATCH")[0][1]?.body))).toEqual({
      Id: 1,
      articuloId: 88,
      factor: 1.5,
    });
  });

  it("un factor inválido no se puede guardar", async () => {
    simularApi(rutaAsociaciones(lista([asociacion(1)])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /editar la asociación/i }));
    const modal = await screen.findByRole("dialog");
    for (const invalido of ["0", "-2", "abc", "4,5355"]) {
      fireEvent.change(within(modal).getByLabelText("Factor"), { target: { value: invalido } });
      expect(within(modal).getByRole("button", { name: "Guardar" })).toBeDisabled();
    }
  });

  it("si el servidor rechaza el artículo (R5) muestra el mensaje en un aviso", async () => {
    simularApi(
      rutaAsociaciones(lista([asociacion(1)])),
      rutaVinculos,
      (url, init) =>
        url === "/api/marketplace/asociaciones" && init?.method === "PATCH"
          ? respuestaError(400, "El artículo es un combo")
          : undefined,
    );
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /editar la asociación/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: "elegir-pepsi" }));
    fireEvent.click(within(modal).getByRole("button", { name: "Guardar" }));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "No se pudo guardar la asociación",
          description: "El artículo es un combo",
          color: "danger",
        }),
      ),
    );
  });

  it("borrar pide confirmación y manda el borrado", async () => {
    const fetchMock = simularApi(
      rutaAsociaciones(lista([asociacion(1)])),
      rutaVinculos,
      (url, init) =>
        url === "/api/marketplace/asociaciones?Id=1" && init?.method === "DELETE"
          ? respuestaJson({ ok: true })
          : undefined,
    );
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /borrar la asociación de gaseosa 500 ml 1/i }));
    const modal = await screen.findByRole("dialog");
    expect(within(modal).getByText(/te vamos a volver a preguntar/i)).toBeInTheDocument();
    // Todavía no se mandó nada
    expect(llamadas(fetchMock, "DELETE")).toHaveLength(0);

    fireEvent.click(within(modal).getByRole("button", { name: "Borrar asociación" }));
    await waitFor(() => expect(llamadas(fetchMock, "DELETE")).toHaveLength(1));
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Asociación borrada" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("'Volver' en el borrado no borra nada", async () => {
    const fetchMock = simularApi(rutaAsociaciones(lista([asociacion(1)])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);

    fireEvent.click(await screen.findByRole("button", { name: /borrar la asociación/i }));
    const modal = await screen.findByRole("dialog");
    fireEvent.click(within(modal).getByRole("button", { name: "Volver" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(llamadas(fetchMock, "DELETE")).toHaveLength(0);
  });

  it("sin permiso para escribir no se puede editar ni borrar", async () => {
    sesion.permissions = [];
    simularApi(rutaAsociaciones(lista([asociacion(1)])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);

    await screen.findByTestId("fila-1");
    expect(screen.getByRole("button", { name: /editar la asociación/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /borrar la asociación/i })).toBeDisabled();
  });

  it("sin asociaciones explica cómo se crean", async () => {
    simularApi(rutaAsociaciones(lista([])), rutaVinculos);
    renderConQuery(<ArticulosAsociados />);

    expect(await screen.findByText(/se crean solos cuando confirmás la recepción/i)).toBeInTheDocument();
  });

  it("si falla la carga muestra el mensaje", async () => {
    simularApi(
      (url, init) =>
        url.startsWith("/api/marketplace/asociaciones?") && !init?.method
          ? respuestaError(500, "No se pudieron cargar los artículos asociados")
          : undefined,
      rutaVinculos,
    );
    renderConQuery(<ArticulosAsociados />);

    expect(await screen.findByText("No se pudieron cargar los artículos asociados")).toBeInTheDocument();
  });
});

describe("textoFactor y leerFactor", () => {
  it("el factor se escribe sin ceros de más y con coma", () => {
    expect(textoFactor(12)).toBe("12");
    expect(textoFactor(0.5)).toBe("0,5");
    expect(textoFactor(2.25)).toBe("2,25");
    expect(textoFactor(4.535)).toBe("4,535");
  });

  it("acepta coma o punto, mayor que 0 y hasta 3 decimales", () => {
    expect(leerFactor("12")).toBe(12);
    expect(leerFactor("1,5")).toBe(1.5);
    expect(leerFactor("0.07")).toBe(0.07);
    expect(Number.isNaN(leerFactor("0"))).toBe(true);
    expect(Number.isNaN(leerFactor("-1"))).toBe(true);
    expect(leerFactor("4,535")).toBe(4.535);
    expect(leerFactor("1,1")).toBe(1.1);
    expect(leerFactor("100000,001")).toBe(100000.001);
    expect(Number.isNaN(leerFactor("4,5355"))).toBe(true);
    expect(Number.isNaN(leerFactor(""))).toBe(true);
  });
});
