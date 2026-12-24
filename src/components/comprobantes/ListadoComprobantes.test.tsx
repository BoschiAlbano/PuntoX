/**
 * Listado general de comprobantes (SPEC-FISC-004 T7 y T8): filtros en la dirección, contadores,
 * acciones por estado y permiso, selección y comercio sin ARCA.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQueryClient } from "@/test/render";
import { direccion, irA } from "@/test/urlSimulada";
import type { FilaListado } from "@/lib/comprobantes/listado";

vi.mock("next/navigation", async () => (await import("@/test/urlSimulada")).navegacion);
vi.mock("@/store/useUserStore", () => ({ useUserStore: vi.fn() }));

import { useUserStore } from "@/store/useUserStore";
import ComprobantesPantalla from "./ComprobantesPantalla";

const fila = (Id: number, cambios: Partial<FilaListado> = {}): FilaListado => ({
  Id,
  fecha: new Date().toISOString(),
  numero: Id,
  tipoComprobante: 2,
  total: 1000,
  sucursal: "Central",
  usuario: "Ana",
  cliente: { id: 1, nombre: "Pérez Juan" },
  pago: "cobrado",
  estadoVisible: "No",
  puntoVenta: null,
  cbteNumero: null,
  fechaFiscal: null,
  motivoRechazo: null,
  ...cambios,
});

const FILAS: FilaListado[] = [
  fila(1, { estadoVisible: "Sí", puntoVenta: 3, cbteNumero: 125 }),
  fila(2),
  fila(3, { estadoVisible: "Rechazada", motivoRechazo: "10016: fecha inválida" }),
  fila(4, { estadoVisible: "Por verificar" }),
  fila(5, { estadoVisible: "Inconsistente" }),
  fila(6, { estadoVisible: "Pendiente" }),
  fila(7, { estadoVisible: "Procesando" }),
];
const PREVIA = {
  comprobantesIds: [2], total: 2, elegibles: 1, fueraDePlazo: 0,
  excluidos: [{ comprobanteId: 1, motivo: "Ya está autorizado" }], noEncontrados: 0,
};

let pedidos: { url: string; body?: any; method: string }[] = [];
function servidor({ filas = FILAS, total = filas.length, arcaActiva = true } = {}) {
  pedidos = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    pedidos.push({ url, method: init?.method ?? "GET", body: init?.body && JSON.parse(String(init.body)) });
    const responder = (body: unknown) => ({ ok: true, json: async () => body });
    if (url.startsWith("/api/comprobantes/resumen"))
      return responder({
        porEstado: {
          Sí: 1, No: 20, Pendiente: 1, Procesando: 1, Rechazada: 1,
          "Por verificar": 0, Inconsistente: 1, "No aplica": 0,
        },
        total: 25,
        arcaActiva,
        usuarios: [{ id: 9, nombre: "Ana" }],
      });
    if (url.startsWith("/api/comprobantes?"))
      return responder({
        data: filas, arcaActiva,
        pagination: { total, page: 1, limit: 20, totalPages: Math.ceil(total / 20) },
      });
    if (url === "/api/facturacion/lotes/previa") return responder(PREVIA);
    return responder({ data: [], pagination: { totalPages: 1 } });
  });
}
const listados = () => pedidos.filter((p) => p.url.startsWith("/api/comprobantes?"));

function conPermisos(permissions: string[], cambios: Record<string, unknown> = {}) {
  vi.mocked(useUserStore).mockReturnValue({
    isAdministrador: false, isSuperAdmin: false, permissions,
    branches: [{ Id: "1", Nombre: "Central" }, { Id: "2", Nombre: "Norte" }],
    ...cambios,
  } as any);
}

/** HeroUI pisa el nombre accesible de la fila con el de su primera celda: se busca por el atributo. */
const buscarFila = (id: number) =>
  waitFor(() => {
    const encontrada = document.querySelector<HTMLElement>(`[role="row"][aria-label="Fila ${id}"]`);
    if (!encontrada) throw new Error(`No hay fila ${id}`);
    return encontrada;
  });
const accionesDe = async (id: number) =>
  within(await buscarFila(id))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"))
    .filter((n) => !["Ver detalle", "Imprimir"].includes(n ?? ""));

describe("Pantalla Comprobantes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    irA("/comprobantes");
    conPermisos(["comprobantes:get", "comprobantes:set"]);
    servidor();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("cada fila ofrece solo las acciones de su estado", async () => {
    renderWithQueryClient(<ComprobantesPantalla />);
    expect(await accionesDe(1)).toEqual([]);
    expect(await accionesDe(2)).toEqual(["Autorizar"]);
    expect(await accionesDe(3)).toEqual(["Autorizar"]);
    expect(await accionesDe(4)).toEqual(["Verificar en ARCA", "Recuperar autorización"]);
    expect(await accionesDe(5)).toEqual(["Verificar en ARCA"]);
    expect(await accionesDe(6)).toEqual([]);
    expect(await accionesDe(7)).toEqual([]);
    expect(within(await buscarFila(1)).getByText("ARCA 0003-00000125")).toBeInTheDocument();
    expect(within(await buscarFila(3)).getByText("10016: fecha inválida")).toBeInTheDocument();
  });

  it("con solo comprobantes:get puede verificar y no autorizar ni recuperar", async () => {
    conPermisos(["comprobantes:get"]);
    renderWithQueryClient(<ComprobantesPantalla />);
    expect(await accionesDe(2)).toEqual([]);
    expect(await accionesDe(4)).toEqual(["Verificar en ARCA"]);
  });

  it("`No` es gris y su filtro no se destaca; uno rechazado sí", async () => {
    renderWithQueryClient(<ComprobantesPantalla />);
    expect(within(await buscarFila(2)).getByTestId("estado-fiscal-chip").className).toContain("#F1F5F9");
    const filtros = await screen.findByRole("group", { name: "Filtrar por estado fiscal" });
    expect(within(filtros).getByRole("button", { name: "No autorizados (20)" }).className).toContain("bg-white");
    expect(within(filtros).getByRole("button", { name: "Rechazados (1)" }).className).toContain("#FF6100");
    // En cero no se destaca
    expect(within(filtros).getByRole("button", { name: "Por verificar (0)" }).className).not.toContain("#FF6100");
  });

  it("comercio sin ARCA: nada fiscal a la vista", async () => {
    servidor({ arcaActiva: false, filas: [fila(1, { estadoVisible: "No aplica" }), fila(2, { estadoVisible: "No aplica" })] });
    irA("/comprobantes?vista=actividad");
    renderWithQueryClient(<ComprobantesPantalla />);
    await buscarFila(1);
    expect(screen.queryByTestId("estado-fiscal-chip")).toBeNull();
    expect(screen.queryByText("Actividad fiscal")).toBeNull();
    expect(screen.queryByRole("group", { name: "Filtrar por estado fiscal" })).toBeNull();
    expect(screen.queryByText(/ARCA|Autorizada/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Más filtros" }));
    expect(screen.getByLabelText("Fecha comercial desde")).toBeInTheDocument();
    expect(screen.queryByLabelText("Fecha fiscal desde")).toBeNull();
  });

  it("los filtros quedan en la dirección, viajan a la API y vuelven a la primera página", async () => {
    irA("/comprobantes?cajaId=7&page=3");
    renderWithQueryClient(<ComprobantesPantalla />);
    await buscarFila(1);
    expect(listados()[0].url).toContain("cajaId=7");
    expect(listados()[0].url).toContain("page=3");

    await userEvent.click(await screen.findByRole("button", { name: "Rechazados (1)" }));
    expect(direccion()).toBe("/comprobantes?cajaId=7&estado=rechazada");
    await waitFor(() => expect(listados().at(-1)!.url).toBe("/api/comprobantes?estado=rechazada&cajaId=7"));

    await userEvent.selectOptions(screen.getByLabelText("Sucursal"), "2");
    expect(direccion()).toContain("sucursalId=2");
    await userEvent.click(screen.getByRole("button", { name: /Caja #7/ }));
    expect(direccion()).not.toContain("cajaId");
    await userEvent.click(screen.getByRole("button", { name: "Limpiar" }));
    expect(direccion()).toBe("/comprobantes");
  });

  it("la búsqueda pasa a la dirección después de una pausa", async () => {
    renderWithQueryClient(<ComprobantesPantalla />);
    await buscarFila(1);
    fireEvent.change(screen.getAllByPlaceholderText("N.º, cliente, CUIT o CAE")[0], { target: { value: "perez" } });
    expect(direccion()).toBe("/comprobantes");
    await waitFor(() => expect(direccion()).toBe("/comprobantes?q=perez"), { timeout: 3000 });
  });

  it("lo seleccionado va al pre-resumen por id y cambiar un filtro reinicia la selección", async () => {
    renderWithQueryClient(<ComprobantesPantalla />);
    for (const id of [1, 2]) await userEvent.click(within(await buscarFila(id)).getByRole("checkbox"));
    const region = await screen.findByRole("region", { name: "Acciones sobre la selección" });
    expect(within(region).getByText("2 seleccionados")).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "Autorizar en lote" }));
    await waitFor(() =>
      expect(pedidos.find((p) => p.url === "/api/facturacion/lotes/previa")?.body).toEqual({
        accion: "autorizar", comprobantesIds: [1, 2],
      }),
    );
    irA("/comprobantes?estado=no");
    await waitFor(() => expect(screen.queryByText("2 seleccionados")).toBeNull());
  });

  it("con la página entera marcada ofrece todos los del filtro y manda el filtro, no los ids", async () => {
    servidor({ total: 60 });
    irA("/comprobantes?estado=no");
    renderWithQueryClient(<ComprobantesPantalla />);
    await buscarFila(1);
    await userEvent.click(screen.getAllByRole("checkbox")[0]);
    await userEvent.click(await screen.findByRole("button", { name: "Seleccionar los 60 del filtro" }));
    expect(screen.getByText("60 seleccionados")).toBeInTheDocument();
    const region = screen.getByRole("region", { name: "Acciones sobre la selección" });
    await userEvent.click(within(region).getByRole("button", { name: "Verificar en ARCA" }));
    await waitFor(() =>
      expect(pedidos.find((p) => p.url === "/api/facturacion/lotes/previa")?.body).toEqual({
        accion: "verificar", filtros: { estado: "no" },
      }),
    );
  });

  it("autorizar una factura fuera de plazo pasa por el pre-resumen en vez de enviarla", async () => {
    servidor({ filas: [fila(8, { fecha: "2026-01-05T15:00:00.000Z" }), fila(9)] });
    renderWithQueryClient(<ComprobantesPantalla />);
    await userEvent.click(within(await buscarFila(8)).getByRole("button", { name: "Autorizar" }));
    await waitFor(() => expect(pedidos.some((p) => p.url === "/api/facturacion/lotes/previa")).toBe(true));
    expect(pedidos.some((p) => p.url.includes("/reprocesar"))).toBe(false);
  });

  it("autorizar una factura en plazo la envía y refresca el listado", async () => {
    renderWithQueryClient(<ComprobantesPantalla />);
    const antes = (await buscarFila(2)) && listados().length;
    await userEvent.click(within(await buscarFila(2)).getByRole("button", { name: "Autorizar" }));
    await waitFor(() =>
      expect(pedidos).toContainEqual(
        expect.objectContaining({ url: "/api/facturacion/electronica/2/reprocesar", method: "POST" }),
      ),
    );
    await waitFor(() => expect(listados().length).toBeGreaterThan(antes));
  });
});
