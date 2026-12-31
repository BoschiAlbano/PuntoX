/** Cartera (SPEC-CALLE-001 D6, D7, D10, R1, R3, R4, R5). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    perfilProveedor: { findUnique: vi.fn() },
    persona: { count: vi.fn(), findMany: vi.fn() },
    usuario: { count: vi.fn(), findMany: vi.fn() },
    vinculoComercial: { findMany: vi.fn() },
    localidad: { findMany: vi.fn() },
    comprobante: { findMany: vi.fn() },
    zonaVenta: { findFirst: vi.fn() },
    carteraCliente: {
      findFirst: vi.fn(), upsert: vi.fn(), updateMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn(),
    },
  },
}));

const URL_ = "http://localhost:3000/api/portal-proveedor/preventa/cartera";
const cartera = vi.mocked(prisma.carteraCliente);
const contar = vi.mocked(prisma.persona.count);
const listar = (query = "") => GET(new NextRequest(`${URL_}?${query}`));
const patch = (body: unknown) =>
  PATCH(new NextRequest(URL_, { method: "PATCH", body: JSON.stringify(body) }));
const modulo = (ModuloPreventaActivo: boolean) =>
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo } as never);
const juan = {
  Id: 2n, Nombre: "juan", Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } },
};
const persona = (id: number, Cartera: object | null) => ({
  Id: BigInt(id), Nombre: "Almacén Don Pepe", Apellido: "-", Dni: null, Direccion: "Alsina 150",
  Telefono: null, Localidad: { Id: 4n, Descripcion: "Bahía Blanca" }, Persona_Cliente: { Cartera },
});
const filaCartera = {
  DiasVisita: [4, 1], FrecuenciaSemanas: 2, FechaReferencia: new Date("2026-12-07T00:00:00Z"),
  OrdenRuta: 3, Latitud: "-38.7183", Longitud: "-62.2663", HorarioAtencion: null,
  Observaciones: "cierra a la siesta", Preventista: juan, ZonaVenta: { Id: 3n, Nombre: "Centro" },
};

beforeEach(() => {
  vi.resetAllMocks();
  // Lunes 28/12/2026, 10 h de Argentina
  vi.useFakeTimers({ now: new Date("2026-12-28T13:00:00Z"), toFake: ["Date"] });
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 1 } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb(prisma)) as never);
  vi.mocked(prisma.usuario.count).mockResolvedValue(1);
  vi.mocked(prisma.usuario.findMany).mockResolvedValue([juan] as never);
  vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([]);
  vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
  modulo(true);
});
afterEach(() => vi.useRealTimers());

describe("GET cartera", () => {
  it("lista a todos los clientes, tengan o no cartera, en pocas consultas", async () => {
    contar.mockResolvedValue(2);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([persona(10, filaCartera), persona(11, null)] as never);
    vi.mocked(prisma.vinculoComercial.findMany).mockResolvedValue([
      { Id: 50n, Estado: "APROBADO", PersonaClienteId: 10n },
    ] as never);
    const { data } = await (await listar()).json();
    expect(data[0]).toMatchObject({
      id: 10, nombre: "Almacén Don Pepe", enCartera: true, diasVisita: [1, 4], frecuenciaSemanas: 2,
      fechaReferencia: "2026-12-07", latitud: -38.7183, longitud: -62.2663,
      zona: { id: 3, nombre: "Centro" }, preventista: { id: 2, nombre: "Juan Pérez", vigente: true },
      saldo: 0, vinculo: { id: 50, estado: "APROBADO" },
    });
    expect(data[0].linkMaps).toContain("-38.7183%2C-62.2663");
    expect(data[1]).toMatchObject({ id: 11, enCartera: false, zona: null, preventista: null, diasVisita: [], vinculo: null });
    expect(data[1].linkMaps).toContain("Alsina%20150");
    expect(prisma.vinculoComercial.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.comprobante.findMany).toHaveBeenCalledTimes(2);
  });

  it("filtra por zona, preventista, día, localidad y sin asignar, siempre en el comercio", async () => {
    contar.mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
    await listar("zonaId=3&preventistaId=2&dia=1&localidadId=4&sinAsignar=true&q=");
    expect(contar.mock.calls[0][0]?.where).toMatchObject({
      TenantId: 7n, EstaEliminado: false, LocalidadId: 4n,
      AND: [
        { Persona_Cliente: { Cartera: { ZonaVentaId: 3n, PreventistaUsuarioId: 2n, DiasVisita: { has: 1 } } } },
        { Persona_Cliente: { OR: [{ Cartera: null }, { Cartera: { PreventistaUsuarioId: null } }] } },
      ],
    });
  });

  it("soloIds devuelve todos los ids, y 400 si pasan el tope", async () => {
    vi.mocked(prisma.persona.findMany).mockResolvedValueOnce([{ Id: 10n }, { Id: 11n }] as never);
    expect(await (await listar("soloIds=true")).json()).toEqual({ ids: [10, 11] });
    vi.mocked(prisma.persona.findMany).mockResolvedValueOnce(Array(2001).fill({ Id: 1n }) as never);
    expect((await listar("soloIds=true")).status).toBe(400);
  });

  it("opciones=localidades devuelve solo las de los clientes del comercio", async () => {
    vi.mocked(prisma.localidad.findMany).mockResolvedValue([{ Id: 4n, Descripcion: "Bahía Blanca" }] as never);
    expect(await (await listar("opciones=localidades")).json()).toEqual({ data: [{ id: 4, nombre: "Bahía Blanca" }] });
    expect(vi.mocked(prisma.localidad.findMany).mock.calls[0][0]?.where?.Persona?.some).toMatchObject({ TenantId: 7n });
    expect(prisma.persona.findMany).not.toHaveBeenCalled();
  });

  it("400 con un día inválido, 404 con un cliente ajeno", async () => {
    expect((await listar("dia=9")).status).toBe(400);
    contar.mockResolvedValue(0);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([]);
    expect((await listar("Id=99")).status).toBe(404);
  });
});

describe("PATCH ASIGNAR", () => {
  const ids = Array.from({ length: 80 }, (_, i) => i + 1);

  it("80 clientes quedan con la zona, su preventista y sus días", async () => {
    contar.mockResolvedValue(80);
    vi.mocked(prisma.zonaVenta.findFirst).mockResolvedValue({ DiasVisita: [4, 1], PreventistaUsuarioId: 2n } as never);
    const res = await patch({ accion: "ASIGNAR", ids, zonaVentaId: 3, frecuenciaSemanas: 1 });
    expect(await res.json()).toEqual({ clientes: 80 });
    const datos = {
      ZonaVentaId: 3n, PreventistaUsuarioId: 2n, DiasVisita: [1, 4], FrecuenciaSemanas: 1,
      FechaReferencia: new Date("2026-12-28T00:00:00Z"),
    };
    expect(cartera.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: datos }));
    const alta = cartera.createMany.mock.calls[0][0]!;
    expect(alta.skipDuplicates).toBe(true);
    expect(alta.data).toHaveLength(80);
    expect((alta.data as object[])[0]).toEqual({ PersonaClienteId: 1n, TenantId: 7n, ...datos });
  });

  it("lo elegido le gana a lo de la zona", async () => {
    contar.mockResolvedValue(1);
    vi.mocked(prisma.zonaVenta.findFirst).mockResolvedValue({ DiasVisita: [1], PreventistaUsuarioId: 2n } as never);
    await patch({ accion: "ASIGNAR", ids: [1], zonaVentaId: 3, preventistaId: 6, diasVisita: [5] });
    expect(cartera.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { ZonaVentaId: 3n, PreventistaUsuarioId: 6n, DiasVisita: [5] } }),
    );
  });

  it("el preventista de la zona que ya no lo es no se asigna", async () => {
    contar.mockResolvedValue(1);
    vi.mocked(prisma.usuario.count).mockResolvedValue(0);
    vi.mocked(prisma.zonaVenta.findFirst).mockResolvedValue({ DiasVisita: [1], PreventistaUsuarioId: 2n } as never);
    expect((await patch({ accion: "ASIGNAR", ids: [1], zonaVentaId: 3 })).status).toBe(200);
    expect(cartera.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { ZonaVentaId: 3n, DiasVisita: [1] } }),
    );
  });

  it("un cliente ajeno, un preventista inválido o una zona desactivada rechazan todo", async () => {
    contar.mockResolvedValueOnce(79);
    expect((await patch({ accion: "ASIGNAR", ids, preventistaId: 2 })).status).toBe(400);
    contar.mockResolvedValue(80);
    vi.mocked(prisma.usuario.count).mockResolvedValueOnce(0);
    expect((await patch({ accion: "ASIGNAR", ids, preventistaId: 2 })).status).toBe(400);
    vi.mocked(prisma.zonaVenta.findFirst).mockResolvedValue(null);
    expect((await patch({ accion: "ASIGNAR", ids, zonaVentaId: 3 })).status).toBe(400);
    expect(cartera.updateMany).not.toHaveBeenCalled();
    expect(cartera.createMany).not.toHaveBeenCalled();
  });

  it.each([
    { accion: "ASIGNAR", ids: [1] },
    { accion: "ASIGNAR", ids: [], preventistaId: 2 },
    { accion: "ASIGNAR", ids: [1], frecuenciaSemanas: 3 },
    { accion: "ASIGNAR", ids: Array.from({ length: 2001 }, (_, i) => i + 1), preventistaId: 2 },
    { accion: "OTRA", ids: [1] },
  ])("400 con un pedido inválido (%#)", async (body) => {
    expect((await patch(body)).status).toBe(400);
  });
});

describe("PATCH QUITAR", () => {
  it("borra solo la cartera", async () => {
    contar.mockResolvedValue(2);
    cartera.updateMany.mockResolvedValue({ count: 1 });
    cartera.deleteMany.mockResolvedValue({ count: 1 });
    expect(await (await patch({ accion: "QUITAR", ids: [1, 2] })).json()).toEqual({ clientes: 2 });
    const deEstos = { TenantId: 7n, PersonaClienteId: { in: [1n, 2n] } };
    expect(cartera.deleteMany).toHaveBeenCalledWith({ where: { ...deEstos, AltaRevisada: true } });
    // Un alta de la calle sin revisar no se borra: quedaría como revisada (SPEC-CALLE-004)
    expect(cartera.updateMany.mock.calls[0][0]).toMatchObject({
      where: { ...deEstos, AltaRevisada: false }, data: { PreventistaUsuarioId: null },
    });
  });
});

describe("PATCH de un cliente", () => {
  const cliente = {
    id: 10, zonaVentaId: 3, preventistaId: 2, diasVisita: [3], frecuenciaSemanas: 2,
    latitud: -38.7183, longitud: -62.2663, horarioAtencion: "", observaciones: " cierra a la siesta ",
  };

  it("guarda; sin fecha de referencia, propone la próxima visita", async () => {
    contar.mockResolvedValue(1);
    cartera.findFirst.mockResolvedValue({ PreventistaUsuarioId: 2n, ZonaVentaId: 3n } as never);
    expect((await patch(cliente)).status).toBe(200);
    const { create, update } = cartera.upsert.mock.calls[0][0];
    expect(update).toEqual({
      PreventistaUsuarioId: 2n, ZonaVentaId: 3n, DiasVisita: [3], FrecuenciaSemanas: 2,
      FechaReferencia: new Date("2026-12-30T00:00:00Z"), Latitud: -38.7183, Longitud: -62.2663,
      HorarioAtencion: null, Observaciones: "cierra a la siesta",
    });
    expect(create).toMatchObject({ PersonaClienteId: 10n, TenantId: 7n });
    // No cambió: puede quedar aunque ya no sea preventista
    expect(prisma.usuario.count).not.toHaveBeenCalled();
  });

  it("al cambiar de preventista pierde el lugar en la ruta", async () => {
    contar.mockResolvedValue(1);
    cartera.findFirst.mockResolvedValue({ PreventistaUsuarioId: 5n, ZonaVentaId: 3n } as never);
    await patch(cliente);
    expect(cartera.upsert.mock.calls[0][0].update).toMatchObject({ OrdenRuta: null });
  });

  it("400 con un preventista inválido o un cliente ajeno", async () => {
    contar.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    cartera.findFirst.mockResolvedValue(null);
    vi.mocked(prisma.usuario.count).mockResolvedValue(0);
    expect((await patch(cliente)).status).toBe(400);
    expect((await patch(cliente)).status).toBe(400);
    expect(cartera.upsert).not.toHaveBeenCalled();
  });

  it.each([
    { latitud: 91 }, { longitud: -181 }, { longitud: null }, { diasVisita: [0] }, { frecuenciaSemanas: 3 },
    { fechaReferencia: "2026-02-30" }, { observaciones: "x".repeat(501) }, { tenantId: 9 },
  ])("400 con %o", async (cambio) => {
    expect((await patch({ ...cliente, ...cambio })).status).toBe(400);
  });
});

it("403 con el módulo apagado (R1)", async () => {
  modulo(false);
  expect((await listar()).status).toBe(403);
  expect((await patch({ accion: "QUITAR", ids: [1] })).status).toBe(403);
  expect(cartera.deleteMany).not.toHaveBeenCalled();
});
