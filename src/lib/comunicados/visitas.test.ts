/** Aviso de visita (SPEC-CALLE-002 D11, PD11, corrección 13). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  db: {
    tenant: { findMany: vi.fn() },
    carteraCliente: { findMany: vi.fn() },
    vinculoComercial: { findMany: vi.fn() },
    comunicadoDestinatario: { findMany: vi.fn() },
    comunicadoProveedor: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  audiencia: vi.fn(),
  guardar: vi.fn(),
  notificar: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: m.db }));
vi.mock("./audiencia", () => ({ resolverAudiencia: m.audiencia }));
vi.mock("./envio", () => ({
  bloquearComunicados: vi.fn(), guardarDestinatarios: m.guardar, notificarPendientes: m.notificar, OPCIONES_TX: {},
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  nombrePublicoProveedor: async () => ({ nombre: "Distribuidora Norte" }),
}));
vi.mock("@/lib/preventa/preventistas", async (original) => ({
  ...(await original<object>()),
  preventistasDelComercio: async () => [{ id: 2, nombre: "Juan" }, { id: 3, nombre: "Ana" }],
}));

import { enviarAvisosDeVisita } from "./visitas";

const AHORA = new Date("2026-12-28T11:00:00Z"); // lunes, 8 h: mañana es martes
const correr = () => enviarAvisosDeVisita({ ahora: AHORA, hasta: new Date(Date.now() + 60_000) });
const enCartera = (cliente: bigint, preventista: bigint, DiasVisita = [2]) => ({
  PersonaClienteId: cliente, PreventistaUsuarioId: preventista, DiasVisita, FrecuenciaSemanas: 1,
  FechaReferencia: new Date("2026-12-01T00:00:00Z"),
});
/** Tiendas ya avisadas, en memoria: lo que guarda una corrida lo ve la siguiente. */
let avisadas: bigint[];

beforeEach(() => {
  vi.resetAllMocks();
  avisadas = [];
  m.db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(m.db));
  m.db.tenant.findMany.mockResolvedValue([{ Id: 5n, EstaActivo: true, FechaVencimiento: null }]);
  m.db.carteraCliente.findMany.mockResolvedValue([enCartera(20n, 2n), enCartera(21n, 2n), enCartera(22n, 3n), enCartera(23n, 2n, [3])]);
  m.db.vinculoComercial.findMany.mockResolvedValue(
    [20n, 21n, 22n, 23n].map((c) => ({ TiendaTenantId: c * 10n, PersonaClienteId: c })),
  );
  m.db.comunicadoDestinatario.findMany.mockImplementation(async () => avisadas.map((TiendaTenantId) => ({ TiendaTenantId })));
  let id = 0n;
  m.db.comunicadoProveedor.create.mockImplementation(async () => ({ Id: ++id }));
  m.guardar.mockImplementation(async (_tx, _id, tiendas: bigint[]) => void avisadas.push(...tiendas));
  m.notificar.mockResolvedValue({ notificados: 1, pendientes: 0 });
  m.audiencia.mockResolvedValue([200n, 210n, 220n, 230n].map((tiendaTenantId) => ({ tiendaTenantId, esCliente: true })));
});

describe("enviarAvisosDeVisita", () => {
  it("un comunicado por preventista, solo a la ruta de mañana y sin usar el cupo", async () => {
    expect(await correr()).toEqual({ comunicados: 2, tiendas: 3, errores: 0 });
    expect(m.guardar.mock.calls.map((c) => c[2])).toEqual([[200n, 210n], [220n]]);
    expect(m.db.comunicadoProveedor.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 5n, Tipo: "VISITA", Automatico: true, Estado: "ENVIADO", Titulo: "Mañana pasa Juan",
      Mensaje: "Mañana pasa Juan de Distribuidora Norte. Si querés, dejá tu pedido armado.",
    });
  });

  it("correrla dos veces no repite avisos", async () => {
    await correr();
    expect(await correr()).toEqual({ comunicados: 0, tiendas: 0, errores: 0 });
  });

  it("no le llega a quien silenció las visitas", async () => {
    m.audiencia.mockResolvedValue([{ tiendaTenantId: 210n, esCliente: true }]);
    await correr();
    expect(m.audiencia.mock.calls[0][1]).toMatchObject({ tipo: "VISITA", audiencia: "CLIENTES" });
    expect(m.guardar.mock.calls.map((c) => c[2])).toEqual([[210n]]);
  });

  it("solo mira proveedores con el módulo y el aviso prendidos, y la suscripción al día", async () => {
    m.db.tenant.findMany.mockResolvedValue([{ Id: 5n, EstaActivo: true, FechaVencimiento: new Date("2026-10-01T00:00:00Z") }]);
    expect((await correr()).comunicados).toBe(0);
    expect(m.db.tenant.findMany.mock.calls[0][0].where).toMatchObject({
      Tipo: "PROVEEDOR", PerfilProveedor: { ModuloPreventaActivo: true, AvisarVisita: true },
    });
    expect(m.db.carteraCliente.findMany).not.toHaveBeenCalled();
  });

  it("si un proveedor falla, los demás salen igual", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.db.tenant.findMany.mockResolvedValue([5n, 6n].map((Id) => ({ Id, EstaActivo: true, FechaVencimiento: null })));
    m.db.carteraCliente.findMany.mockRejectedValueOnce(new Error("base"));
    expect(await correr()).toMatchObject({ comunicados: 2, errores: 1 });
  });
});
