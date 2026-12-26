/**
 * Superadmin › Base de artículos (SPEC-ART-001 T7).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PanelArticulosBase from "./PanelArticulosBase";

const entrada = (extra: object = {}) => ({
  Id: 1, CodigoBarra: "4006381333931", CodigoValido: true, Descripcion: "Oreo", Marca: null, Contenido: "118 g",
  Categoria: { Id: 3, Nombre: "Golosinas", EstaEliminado: false }, IvaPorcentaje: 21, TipoVenta: "UNIDAD",
  UnidadMedida: "Un", ImageUrl: null, Estado: "SIN_REVISAR",
  Origen: { Fuente: "USUARIO", Comercio: "Kiosco Sol", Usuario: "caro", Fecha: "2026-12-26T12:00:00Z" },
  RevisadoEn: null, RevisadoPor: null, ...extra,
});
let pedidos: { url: string; metodo: string; body: any }[];

beforeEach(() => {
  pedidos = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    pedidos.push({ url, metodo, body: init?.body ? JSON.parse(init.body as string) : null });
    const datos = url.startsWith("/api/admin/categorias") ? { data: [{ Id: 3, Nombre: "Golosinas", EstaEliminado: false }] }
      : url.startsWith("/api/ivas") ? { data: [{ Id: 2, Porcentaje: "21", EstaEliminado: false }] }
      : metodo === "PATCH" ? { actualizadas: 1, pendientes: [{ Id: 2, CodigoBarra: "9", Descripcion: "Pepitos", motivos: ["falta el IVA"] }] }
      : {
          data: [entrada(), entrada({ Id: 2, Descripcion: "Pepitos", CodigoValido: false })],
          pagination: { page: 1, total: 2, totalPages: 1 },
          contadores: { SIN_REVISAR: 2, REVISADO: 7, OCULTO: 0, DATOS_FALTANTES: 5, CODIGO_INVALIDO: 1 },
        };
    return { ok: true, json: async () => datos };
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PanelArticulosBase />
    </QueryClientProvider>,
  );
});
const escrituras = () => pedidos.filter((p) => p.metodo !== "GET");

describe("Base de artículos", () => {
  it("muestra origen, lo que falta y el código inválido, y los contadores filtran", async () => {
    expect((await screen.findAllByText(/Kiosco Sol · caro/)).length).toBe(2);
    expect(screen.getAllByText("Falta: marca, foto").length).toBe(2);
    expect(within(screen.getByRole("list", { name: "Artículos de la base" })).getAllByText("Código inválido")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /5\s*Con datos faltantes/ }));
    await waitFor(() => expect(pedidos.at(-1)!.url).toContain("filtro=DATOS_FALTANTES"));
  });

  it("aprobar en grupo informa las que quedaron y por qué", async () => {
    fireEvent.click(await screen.findByText("Elegir los de esta página"));
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar" }));
    expect(await screen.findByText("Quedó 1 sin aprobar")).toBeInTheDocument();
    expect(screen.getByText("Pepitos: falta el IVA")).toBeInTheDocument();
    expect(escrituras()[0].body).toEqual({ Ids: [1, 2], accion: "APROBAR" });
  });

  it("al editar envía solo lo que cambió", async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Editar Oreo" }));
    fireEvent.change(await screen.findByLabelText("Marca"), { target: { value: "Oreo" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(escrituras()).toHaveLength(1));
    expect(escrituras()[0]).toMatchObject({ metodo: "PATCH", body: { Id: 1, Marca: "Oreo" } });
    expect(Object.keys(escrituras()[0].body)).toHaveLength(2);
  });

  it("eliminar avisa que el código puede volver a entrar", async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Oreo" }));
    expect(await screen.findByText(/puede entrar de nuevo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(escrituras()[0]).toMatchObject({ metodo: "DELETE", url: "/api/admin/articulos-base?Id=1" }));
  });
});
