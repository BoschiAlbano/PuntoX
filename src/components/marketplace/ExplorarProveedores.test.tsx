/**
 * "Explorar proveedores": directorio, filtros, aviso de localidad y límite de consultas
 * (SPEC-PROV-011, D9, D10, F4).
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import ExplorarProveedores, { AVISO_SIN_LOCALIDAD } from "./ExplorarProveedores";
import { renderConQuery, respuestaError, respuestaJson, simularApi } from "./test-utils";

const proveedor = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  nombre: `Proveedor ${id}`,
  logo: null,
  localidad: "Córdoba",
  descripcion: `Descripción ${id}`,
  estadoVinculo: null,
  montoMinimo: 50000,
  diasEntregaFueraZona: 5,
  repartoEnTuZona: false,
  diasReparto: null,
  ...extra,
});

const lista = (data: unknown[], extra: Record<string, unknown> = {}) => ({
  data,
  pagination: { total: data.length, page: 1, limit: 12, totalPages: 1 },
  zonaDisponible: true,
  aviso: null,
  ...extra,
});

const rutaLista = (respuesta: (url: string) => Promise<unknown>) => (url: string) =>
  url.startsWith("/api/marketplace/proveedores?") ? respuesta(url) : undefined;

/** Sin categorías: la ruta no existe y el filtro no se muestra. */
const sinCategorias = (url: string) =>
  url.startsWith("/api/marketplace/categorias")
    ? respuestaError(404, "No encontrado", undefined, "NOT_FOUND")
    : undefined;

const conCategorias = (url: string) =>
  url.startsWith("/api/marketplace/categorias")
    ? respuestaJson({ data: [{ id: 3, nombre: "Bebidas" }] })
    : undefined;

describe("ExplorarProveedores", () => {
  it("lista los proveedores con zona, mínimo y estado del vínculo", async () => {
    simularApi(
      rutaLista(() =>
        respuestaJson(
          lista([
            proveedor(1, { repartoEnTuZona: true, diasReparto: "martes y viernes" }),
            proveedor(2, { estadoVinculo: "APROBADO", montoMinimo: 0 }),
          ]),
        ),
      ),
      sinCategorias,
    );
    renderConQuery(<ExplorarProveedores />);

    expect(await screen.findByText("Proveedor 1")).toBeInTheDocument();
    expect(screen.getByText("Reparte en tu zona: martes y viernes")).toBeInTheDocument();
    expect(screen.getByText(/Mínimo \$\s?50\.000/)).toBeInTheDocument();
    expect(screen.getByText("Fuera de tu zona: entrega en 5 días")).toBeInTheDocument();
    expect(screen.getByText("Sin mínimo")).toBeInTheDocument();
    expect(screen.getByText("Vinculado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver a Proveedor 1" })).toHaveAttribute(
      "href",
      "/compras/marketplace/proveedores/1",
    );
  });

  it("sin resultados muestra el mensaje vacío", async () => {
    simularApi(rutaLista(() => respuestaJson(lista([]))), sinCategorias);
    renderConQuery(<ExplorarProveedores />);
    expect(await screen.findByText(/no encontramos proveedores con esos filtros/i)).toBeInTheDocument();
  });

  it("sin localidad deshabilita 'Entregan en mi zona' y muestra cómo cargarla", async () => {
    simularApi(
      rutaLista(() => respuestaJson(lista([proveedor(1)], { zonaDisponible: false }))),
      sinCategorias,
    );
    renderConQuery(<ExplorarProveedores />);
    await screen.findByText("Proveedor 1");
    expect(await screen.findByTestId("aviso-sin-localidad")).toHaveTextContent(AVISO_SIN_LOCALIDAD);
    expect(screen.getByRole("switch", { name: /entregan en mi zona/i })).toBeDisabled();
  });

  it("con localidad el filtro de zona está habilitado y pide soloMiZona al activarlo", async () => {
    const fetchMock = simularApi(rutaLista(() => respuestaJson(lista([proveedor(1)]))), sinCategorias);
    renderConQuery(<ExplorarProveedores />);
    await screen.findByText("Proveedor 1");
    expect(screen.queryByTestId("aviso-sin-localidad")).toBeNull();

    const interruptor = screen.getByRole("switch", { name: /entregan en mi zona/i });
    expect(interruptor).toBeEnabled();
    fireEvent.click(interruptor);

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).includes("soloMiZona=true")),
      ).toBe(true),
    );
  });

  it("el texto se envía recién con 2 letras o más", async () => {
    const fetchMock = simularApi(rutaLista(() => respuestaJson(lista([proveedor(1)]))), sinCategorias);
    renderConQuery(<ExplorarProveedores />);
    await screen.findByText("Proveedor 1");

    const buscador = screen.getByLabelText("Buscar proveedor");
    fireEvent.change(buscador, { target: { value: "n" } });
    expect(await screen.findByText("Escribí al menos 2 letras.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 450));
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("q="))).toBe(false);

    fireEvent.change(buscador, { target: { value: "no" } });
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("q=no"))).toBe(true),
    );
  });

  it("muestra el filtro de categoría cuando hay categorías", async () => {
    simularApi(rutaLista(() => respuestaJson(lista([proveedor(1)]))), conCategorias);
    renderConQuery(<ExplorarProveedores />);
    await screen.findByText("Proveedor 1");
    expect(await screen.findByLabelText("Filtrar por categoría")).toBeInTheDocument();
  });

  it("ante un 429 avisa y conserva la lista que se veía", async () => {
    let llamadasLista = 0;
    simularApi(
      rutaLista(() => {
        llamadasLista += 1;
        return llamadasLista === 1
          ? respuestaJson(lista([proveedor(1)]))
          : respuestaError(429, "Demasiadas consultas al Marketplace", undefined, "RATE_LIMIT");
      }),
      sinCategorias,
    );
    renderConQuery(<ExplorarProveedores />);
    await screen.findByText("Proveedor 1");

    fireEvent.click(screen.getByRole("switch", { name: /entregan en mi zona/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/muchas consultas/i);
    expect(screen.getByText("Proveedor 1")).toBeInTheDocument();
  });

  it("otro error muestra el mensaje de la API", async () => {
    simularApi(
      rutaLista(() => respuestaError(500, "Falló el servidor", undefined, "INTERNAL")),
      sinCategorias,
    );
    renderConQuery(<ExplorarProveedores />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Falló el servidor");
  });
});
