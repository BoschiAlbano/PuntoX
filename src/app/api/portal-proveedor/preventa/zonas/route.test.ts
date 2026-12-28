/** Zonas de venta (SPEC-CALLE-001 D5, D7, PQ5, R1, R3, R5). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { DELETE, GET, PATCH, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    perfilProveedor: { findUnique: vi.fn() },
    usuario: { findMany: vi.fn(), count: vi.fn() },
    zonaReparto: { count: vi.fn() },
    zonaVenta: {
      findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(),
      create: vi.fn(), update: vi.fn(), deleteMany: vi.fn(),
    },
    carteraCliente: { count: vi.fn(), updateMany: vi.fn() },
  },
}));

const URL_ = "http://localhost:3000/api/portal-proveedor/preventa/zonas";
const juan = {
  Id: 2n,
  Nombre: "juan",
  Persona_Empleado: { Persona: { Nombre: "Juan", Apellido: "Pérez" } },
};
const zonaDb = (extra = {}) => ({
  Id: 3n,
  Nombre: "Centro",
  DiasVisita: [4, 1],
  EstaEliminado: false,
  Preventista: juan,
  ZonaReparto: { Id: 9n, Nombre: "Reparto centro", DiasReparto: [5, 2] },
  _count: { Clientes: 80 },
  ...extra,
});
/** Lo que se lee antes de editar. */
const previa = (extra = {}) => ({
  Nombre: "Centro",
  EstaEliminado: false,
  DiasVisita: [1, 4],
  PreventistaUsuarioId: 2n,
  ZonaRepartoId: 9n,
  ...extra,
});
const body = { nombre: "Centro", diasVisita: [4, 1], preventistaId: 2, zonaRepartoId: 9 };
const enviar = (metodo: typeof POST, method: string, datos: unknown) =>
  metodo(new NextRequest(URL_, { method, body: JSON.stringify(datos) }));
const borrar = (query: string) => DELETE(new NextRequest(`${URL_}?${query}`, { method: "DELETE" }));
const db = {
  first: vi.mocked(prisma.zonaVenta.findFirst),
  update: vi.mocked(prisma.zonaVenta.update),
  clientes: vi.mocked(prisma.carteraCliente.updateMany),
};
const modulo = (ModuloPreventaActivo: boolean) =>
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 1 } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb(prisma)) as never);
  vi.mocked(prisma.usuario.findMany).mockResolvedValue([juan] as never);
  vi.mocked(prisma.usuario.count).mockResolvedValue(1);
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(1);
  db.clientes.mockResolvedValue({ count: 0 });
  modulo(true);
});

describe("GET zonas de venta", () => {
  it("muestra el preventista, los días y los días de entrega de la zona de reparto", async () => {
    vi.mocked(prisma.zonaVenta.count).mockResolvedValue(1);
    vi.mocked(prisma.zonaVenta.findMany).mockResolvedValue([zonaDb()] as never);
    const json = await (await GET(new NextRequest(`${URL_}?q=cen`))).json();
    expect(json.data).toEqual([
      {
        id: 3, nombre: "Centro", diasVisita: [1, 4],
        preventista: { id: 2, nombre: "Juan Pérez", vigente: true },
        zonaReparto: { id: 9, nombre: "Reparto centro", diasReparto: [2, 5] },
        cantidadClientes: 80, estaEliminado: false,
      },
    ]);
    expect(vi.mocked(prisma.zonaVenta.findMany).mock.calls[0][0]?.where).toMatchObject({
      TenantId: 7n, EstaEliminado: false,
    });
  });

  it("marca al preventista que ya no lo es", async () => {
    db.first.mockResolvedValue(zonaDb() as never);
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([]);
    const json = await (await GET(new NextRequest(`${URL_}?Id=3`))).json();
    expect(json.preventista).toEqual({ id: 2, nombre: "Juan Pérez", vigente: false });
  });

  it("una zona de otro comercio, 404", async () => {
    db.first.mockResolvedValue(null);
    expect((await GET(new NextRequest(`${URL_}?Id=3`))).status).toBe(404);
  });
});

describe("POST zona de venta", () => {
  it("la crea en el comercio de la sesión, con los días ordenados", async () => {
    db.first.mockResolvedValueOnce(null).mockResolvedValueOnce(zonaDb() as never);
    vi.mocked(prisma.zonaVenta.create).mockResolvedValue({ Id: 3n } as never);
    expect((await enviar(POST, "POST", body)).status).toBe(201);
    expect(vi.mocked(prisma.zonaVenta.create).mock.calls[0][0].data).toEqual({
      TenantId: 7n, Nombre: "Centro", DiasVisita: [1, 4], PreventistaUsuarioId: 2n, ZonaRepartoId: 9n,
    });
  });

  it("409 con el nombre de otra zona activa", async () => {
    db.first.mockResolvedValueOnce({ Id: 8n } as never);
    expect((await enviar(POST, "POST", body)).status).toBe(409);
  });

  it("400 con un preventista inválido o una zona de reparto ajena", async () => {
    db.first.mockResolvedValue(null);
    vi.mocked(prisma.usuario.count).mockResolvedValueOnce(0);
    expect((await enviar(POST, "POST", body)).status).toBe(400);
    vi.mocked(prisma.zonaReparto.count).mockResolvedValueOnce(0);
    expect((await enviar(POST, "POST", body)).status).toBe(400);
    expect(prisma.zonaVenta.create).not.toHaveBeenCalled();
  });

  it.each([
    { diasVisita: [] }, { diasVisita: [8] }, { diasVisita: [1, 1] }, { nombre: " " }, { tenantId: 9 },
  ])("400 con %o", async (cambio) => {
    expect((await enviar(POST, "POST", { ...body, ...cambio })).status).toBe(400);
  });
});

describe("PATCH zona de venta", () => {
  it("cambiar el preventista y los días no toca a los clientes, y avisa cuántos son", async () => {
    db.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(previa({ PreventistaUsuarioId: 5n }) as never)
      .mockResolvedValueOnce(zonaDb({ DiasVisita: [2] }) as never);
    vi.mocked(prisma.carteraCliente.count).mockResolvedValue(77);
    const res = await enviar(PATCH, "PATCH", { id: 3, ...body, diasVisita: [2] });
    expect((await res.json()).cambios).toEqual({
      preventista: true, dias: true, diasAnteriores: [1, 4], clientesConDiasPropios: 3,
    });
    expect(db.clientes).not.toHaveBeenCalled();
  });

  it("sin cambios de preventista ni de días, no hay nada que preguntar", async () => {
    db.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(previa() as never)
      .mockResolvedValueOnce(zonaDb() as never);
    const json = await (await enviar(PATCH, "PATCH", { id: 3, ...body, nombre: "Centro 2" })).json();
    expect(json.cambios).toMatchObject({ preventista: false, dias: false, clientesConDiasPropios: 0 });
    // Un preventista que ya no lo es no impide editar lo demás
    expect(prisma.usuario.count).not.toHaveBeenCalled();
  });

  it("409 si está desactivada y 404 si es ajena", async () => {
    db.first.mockResolvedValueOnce(null).mockResolvedValueOnce(previa({ EstaEliminado: true }) as never);
    expect((await enviar(PATCH, "PATCH", { id: 3, ...body })).status).toBe(409);
    db.first.mockResolvedValue(null);
    expect((await enviar(PATCH, "PATCH", { id: 3, ...body })).status).toBe(404);
    expect(db.update).not.toHaveBeenCalled();
  });
});

describe("PATCH REASIGNAR_CLIENTES", () => {
  const accion = { id: 3, accion: "REASIGNAR_CLIENTES", preventista: false, dias: false };

  it("pasa los clientes al preventista de la zona", async () => {
    db.first.mockResolvedValue(previa() as never);
    db.clientes.mockResolvedValue({ count: 80 });
    const res = await enviar(PATCH, "PATCH", { ...accion, preventista: true });
    expect(await res.json()).toEqual({ conPreventista: 80, conDias: 0 });
    expect(db.clientes).toHaveBeenCalledWith({
      where: { TenantId: 7n, ZonaVentaId: 3n },
      data: { PreventistaUsuarioId: 2n },
    });
  });

  it("los días, solo a quienes tenían los de la zona, salvo que se incluyan todos", async () => {
    db.first.mockResolvedValue(previa({ DiasVisita: [2] }) as never);
    await enviar(PATCH, "PATCH", { ...accion, dias: true, diasAnteriores: [4, 1] });
    expect(db.clientes).toHaveBeenLastCalledWith({
      where: { TenantId: 7n, ZonaVentaId: 3n, DiasVisita: { equals: [1, 4] } },
      data: { DiasVisita: [2] },
    });
    await enviar(PATCH, "PATCH", { ...accion, dias: true, incluirDiasPropios: true });
    expect(db.clientes).toHaveBeenLastCalledWith({
      where: { TenantId: 7n, ZonaVentaId: 3n },
      data: { DiasVisita: [2] },
    });
  });

  it("400 sin nada para pasar, sin los días anteriores o sin preventista en la zona", async () => {
    expect((await enviar(PATCH, "PATCH", accion)).status).toBe(400);
    expect((await enviar(PATCH, "PATCH", { ...accion, dias: true })).status).toBe(400);
    db.first.mockResolvedValue(previa({ PreventistaUsuarioId: null }) as never);
    expect((await enviar(PATCH, "PATCH", { ...accion, preventista: true })).status).toBe(400);
    expect(db.clientes).not.toHaveBeenCalled();
  });
});

describe("DELETE zona de venta", () => {
  it("alterna la baja, y al reactivar controla el nombre", async () => {
    db.first.mockResolvedValueOnce(previa() as never);
    expect(await (await borrar("Id=3")).json()).toEqual({ success: true, id: 3, estaEliminado: true });
    db.first.mockResolvedValueOnce(previa({ EstaEliminado: true }) as never).mockResolvedValueOnce({ Id: 8n } as never);
    expect((await borrar("Id=3")).status).toBe(409);
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it("definitivo: 400 si está activa y 409 si tiene clientes", async () => {
    db.first.mockResolvedValueOnce(previa() as never);
    expect((await borrar("Id=3&permanente=true")).status).toBe(400);
    db.first.mockResolvedValue(previa({ EstaEliminado: true }) as never);
    vi.mocked(prisma.zonaVenta.deleteMany).mockRejectedValueOnce(
      Object.assign(new Error("fk"), { code: "P2003" }),
    );
    expect((await borrar("Id=3&permanente=true")).status).toBe(409);
    vi.mocked(prisma.zonaVenta.deleteMany).mockResolvedValue({ count: 1 });
    expect((await borrar("Id=3&permanente=true")).status).toBe(200);
  });
});

it("todas responden 403 con el módulo apagado (R1)", async () => {
  modulo(false);
  const respuestas = await Promise.all([
    GET(new NextRequest(URL_)), enviar(POST, "POST", body), enviar(PATCH, "PATCH", { id: 3, ...body }), borrar("Id=3"),
  ]);
  expect(respuestas.map((r) => r.status)).toEqual([403, 403, 403, 403]);
});
