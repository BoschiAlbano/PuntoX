/**
 * Tablas de cartera y zonas de venta (SPEC-CALLE-001 D5, D10).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CarteraCRUD } from "./CarteraCRUD";
import { dibujar, simularApi } from "./pruebas";
import { ZonasVentaCRUD } from "./ZonasVentaCRUD";

const { sesion } = vi.hoisted(() => ({ sesion: { permisos: [] as string[], query: "" } }));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ roles: [{ Tipo: "EMPLEADO" }], permissions: sesion.permisos }),
}));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => "ARS" }));
vi.mock("@/components/mapa/Mapa", () => ({ Mapa: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/portal-proveedor/preventa/cartera",
  useSearchParams: () => new URLSearchParams(sesion.query),
}));

const pagination = { total: 2, page: 1, limit: 10, totalPages: 1 };
const cliente = (id: number, nombre: string, extra = {}) => ({
  id, nombre, documento: "30-71234567-1", direccion: "Alsina 150", telefono: null,
  localidad: { id: 4, nombre: "Bahía Blanca" }, enCartera: true, diasVisita: [1], frecuenciaSemanas: 1,
  fechaReferencia: "2026-12-28", ordenRuta: null, latitud: null, longitud: null, linkMaps: "https://maps",
  horarioAtencion: null, observaciones: null, zona: { id: 7, nombre: "Centro" },
  preventista: { id: 2, nombre: "Juan", vigente: true }, saldo: 0, vencido: 0, vinculo: null, ...extra,
});
const respuestas = {
  "opciones=localidades": { data: [{ id: 4, nombre: "Bahía Blanca" }] },
  "soloIds=true": { ids: [10, 11, 12] },
  "/preventistas": { deposito: null, data: [{ id: 2, nombre: "Juan", clientes: 2, tieneAccesoDeposito: true }] },
  "/zonas": { data: [{ id: 7, nombre: "Centro" }], pagination },
  "PATCH /cartera": { clientes: 1 },
  "/cartera": {
    data: [
      cliente(10, "Don Pepe", { vencido: 500 }),
      cliente(11, "Kiosco", { documento: null, vinculo: { id: 1, estado: "APROBADO" } }),
    ],
    pagination,
  },
};
const pedidas = (f: ReturnType<typeof simularApi>["fetchMock"]) => f.mock.calls.map(([url]) => String(url));

/** La tabla que se ve: la pantalla dibuja además una copia para imprimir. */
const tabla = async (texto: string) => {
  await waitFor(() => within(screen.getByRole("grid")).getByText(texto));
  return within(screen.getByRole("grid"));
};

beforeEach(() => {
  sesion.permisos = ["preventa:get", "preventa:set", "vinculos:set"];
  sesion.query = "";
});
afterEach(() => vi.unstubAllGlobals());

describe("CarteraCRUD", { timeout: 15000 }, () => {
  it("ofrece invitar solo a quien no tiene tienda, y muestra lo vencido", async () => {
    simularApi(respuestas);
    dibujar(<CarteraCRUD />);
    expect(await screen.findByRole("button", { name: "Invitar a PuntoX a Don Pepe" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invitar a PuntoX a Kiosco" })).toBeNull();
    expect((await tabla("Don Pepe")).getByText("Vinculada")).toBeInTheDocument();
    expect((await tabla("Don Pepe")).getByText(/Vencido:/)).toHaveTextContent("500");
  });

  it("solo lectura: sin editar, sin selección y sin invitar", async () => {
    sesion.permisos = ["preventa:get"];
    simularApi(respuestas);
    dibujar(<CarteraCRUD />);
    await tabla("Don Pepe");
    expect(screen.queryByRole("button", { name: /Editar|Invitar/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("abre filtrada desde el panel y el filtro viaja a la API", async () => {
    sesion.query = "sinAsignar=true";
    const { fetchMock } = simularApi(respuestas);
    dibujar(<CarteraCRUD />);
    await tabla("Don Pepe");
    expect(pedidas(fetchMock).some((u) => u.includes("sinAsignar=true"))).toBe(true);
    await userEvent.setup().click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(pedidas(fetchMock).at(-1)).not.toContain("sinAsignar"));
  });

  it("quitar pide confirmación y dice qué se borra", async () => {
    const user = userEvent.setup();
    const { enviados } = simularApi(respuestas);
    dibujar(<CarteraCRUD />);
    await tabla("Don Pepe");
    await user.click(screen.getAllByRole("checkbox")[1]);
    await user.click(screen.getAllByRole("button", { name: /^más opciones/i })[0]);
    await user.click(await screen.findByRole("menuitem", { name: "Quitar de la cartera", hidden: true }));
    const dialogo = await screen.findByRole("dialog", { name: /Quitar 1 cliente/ });
    expect(dialogo).toHaveTextContent(/ubicación, horario y observaciones/);
    expect(enviados).toHaveLength(0);
    await user.click(within(dialogo).getByRole("button", { name: "Quitar de la cartera" }));
    await waitFor(() => expect(enviados[0]?.cuerpo).toEqual({ accion: "QUITAR", ids: [10] }));
  });
});

describe("ZonasVentaCRUD", { timeout: 15000 }, () => {
  const zona = {
    id: 7, nombre: "Centro", diasVisita: [1, 4], preventista: { id: 2, nombre: "Juan", vigente: false },
    zonaReparto: { id: 9, nombre: "R", diasReparto: [2, 5] }, cantidadClientes: 80, estaEliminado: false,
  };
  const datos = { ...respuestas, "/zonas": { data: [zona], pagination }, "PATCH /zonas": { id: 7, estaEliminado: true } };

  it("muestra que el preventista ya no lo es y qué pasa al desactivar", async () => {
    const user = userEvent.setup();
    simularApi(datos);
    dibujar(<ZonasVentaCRUD />);
    const vista = await tabla("80 clientes");
    expect(vista.getByText(/Juan \(ya no es preventista\)/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Desactivar Centro" }));
    expect(await screen.findByText(/Sus 80 clientes conservan el preventista/)).toBeInTheDocument();
  });

  it("solo lectura: sin crear, editar ni desactivar", async () => {
    sesion.permisos = ["preventa:get"];
    simularApi(datos);
    dibujar(<ZonasVentaCRUD />);
    await tabla("80 clientes");
    expect(screen.queryByRole("button", { name: /Nueva zona|Editar|Desactivar/ })).toBeNull();
  });
});
