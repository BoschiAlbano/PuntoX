/** Ruta de hoy, pedidos previos y búsqueda en la cartera (SPEC-CALLE-002 D2, D3, D12). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, leerRuta, listarCartera, estados } = vi.hoisted(() => ({
  db: { visita: { findMany: vi.fn(), groupBy: vi.fn() }, pedidoB2B: { findMany: vi.fn() } },
  leerRuta: vi.fn(),
  listarCartera: vi.fn(),
  estados: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/preventa/cartera", () => ({ leerRuta, listarCartera }));
vi.mock("@/lib/cuentaCorriente", () => ({ estadoDeClientes: estados, hoyArgentina: () => "2026-12-28" }));

import type { ContextoCalle } from "./contexto";
import { buscarEnMiCartera, pedidosPreviosDe, rutaDeHoy } from "./ruta";

const ctx: ContextoCalle = {
  tenantId: 5n, usuarioId: 9n, deposito: { id: 3n, nombre: "Casa Central" }, isAdministrador: false, permissions: [],
};
const cliente = (id: number) => ({
  id, nombre: `Cliente ${id}`, direccion: `Calle ${id}`, localidad: { id: 1, nombre: "Tucumán" },
  horarioAtencion: null, linkMaps: "x", telefono: null,
});
const visita = (id: number, Resultado: string) => ({
  PersonaClienteId: BigInt(id), Resultado,
  PersonaCliente: { Persona: { Nombre: `Cliente ${id}`, Apellido: "", Direccion: `Calle ${id}` } },
});
const pedido = (id: number, clienteId: number, fecha: string) => ({
  Id: BigInt(id), PersonaClienteId: BigInt(clienteId), NumeroPedido: id, Estado: "PENDIENTE", Total: "1500.50",
  FechaCreacion: new Date(fecha),
});

beforeEach(() => {
  vi.clearAllMocks();
  leerRuta.mockResolvedValue({ preventista: { nombre: "Juan" }, clientesEnCartera: 10, clientes: [cliente(1), cliente(2), cliente(3)] });
  db.visita.findMany.mockResolvedValue([]);
  db.visita.groupBy.mockResolvedValue([]);
  db.pedidoB2B.findMany.mockResolvedValue([]);
  estados.mockResolvedValue(new Map([["2", { vencido: 900 }]]));
});
afterEach(() => vi.useRealTimers());

describe("rutaDeHoy (D2)", () => {
  it("en el orden de la ruta, con estado, avance, pedido previo y vencido", async () => {
    db.visita.findMany.mockResolvedValue([visita(1, "CERRADO"), visita(8, "CON_PEDIDO")]);
    db.pedidoB2B.findMany.mockResolvedValue([pedido(50, 3, "2026-12-27T12:00:00Z")]);
    const r = await rutaDeHoy(ctx);
    expect(r).toMatchObject({ visitados: 1, total: 3, clientesEnCartera: 10 });
    expect(r.clientes.map((c) => [c.id, c.estado, c.pedidoPrevio, c.vencido])).toEqual([
      [1, "CERRADO", false, 0],
      [2, "POR_VISITAR", false, 900],
      [3, "POR_VISITAR", true, 0],
    ]);
    // La visita fuera de ruta va aparte y no suma al avance
    expect(r.fueraDeRuta).toEqual([
      { id: 8, nombre: "Cliente 8", direccion: "Calle 8", estado: "CON_PEDIDO" },
    ]);
  });

  it("solo lee lo del usuario de la sesión", async () => {
    await rutaDeHoy(ctx);
    expect(leerRuta).toHaveBeenCalledWith(5n, 9, "2026-12-28");
    expect(db.visita.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 5n, PreventistaUsuarioId: 9n });
  });

  it("hace las mismas consultas con 3 clientes que con 200", async () => {
    const consultas = () =>
      [leerRuta, estados, db.visita.findMany, db.visita.groupBy, db.pedidoB2B.findMany].map((f) => f.mock.calls.length);
    await rutaDeHoy(ctx);
    const con3 = consultas();
    vi.clearAllMocks();
    leerRuta.mockResolvedValue({
      preventista: { nombre: "Juan" }, clientesEnCartera: 200, clientes: Array.from({ length: 200 }, (_, i) => cliente(i + 1)),
    });
    await rutaDeHoy(ctx);
    expect(consultas()).toEqual(con3);
  });
});

describe("pedidosPreviosDe (D12)", () => {
  it("solo los del Marketplace sin facturar, posteriores a la última visita", async () => {
    db.pedidoB2B.findMany.mockResolvedValue([
      pedido(52, 1, "2026-12-26T12:00:00Z"),
      pedido(51, 1, "2026-12-20T12:00:00Z"),
      pedido(50, 2, "2026-12-01T12:00:00Z"),
    ]);
    db.visita.groupBy.mockResolvedValue([{ PersonaClienteId: 1n, _max: { FechaHora: new Date("2026-12-21T12:00:00Z") } }]);
    const r = await pedidosPreviosDe(db as never, 5n, [1n, 2n], "2026-12-28");
    expect(r.get(1)?.map((p) => p.id)).toEqual([52]);
    expect(r.get(2)?.map((p) => p.id)).toEqual([50]); // nunca visitado
    expect(r.get(1)?.[0].total).toBe(1500.5);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where).toMatchObject({
      ProveedorTenantId: 5n, Origen: "MARKETPLACE", ComprobanteVentaId: null,
      Estado: { in: ["EN_REVISION", "PENDIENTE"] },
    });
  });

  it("la visita de hoy no lo esconde: se le puede seguir agregando", async () => {
    await pedidosPreviosDe(db as never, 5n, [1n], "2026-12-28");
    expect(db.visita.groupBy.mock.calls[0][0].where.Fecha).toEqual({ lt: new Date("2026-12-28T00:00:00.000Z") });
  });
});

describe("buscarEnMiCartera (D3)", () => {
  it("siempre filtra por el usuario de la sesión", async () => {
    listarCartera.mockResolvedValue({ total: 1, filas: [{ ...cliente(4), vencido: 0 }] });
    const r = await buscarEnMiCartera(ctx, { q: "pepe", page: 2, limit: 20 });
    expect(listarCartera).toHaveBeenCalledWith(5n, { q: "pepe", page: 2, limit: 20, preventistaId: 9 });
    expect(r.filas[0]).toMatchObject({ id: 4, estado: "POR_VISITAR" });
  });
});
