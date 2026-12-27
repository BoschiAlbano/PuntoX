import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { bloquearComunicados, enviarComunicado, retirarComunicado } from "@/lib/comunicados/envio";
import { DELETE, GET, PATCH, POST } from "./route";

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comunicados/envio", () => ({
  bloquearComunicados: vi.fn(),
  enviarComunicado: vi.fn(),
  retirarComunicado: vi.fn(),
}));

const storage = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({
    storage: {
      from: (bucket: string) => ({
        remove: storage.remove,
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${bucket}/${p}` } }),
      }),
    },
  }),
}));

vi.mock("@/DB/prisma", () => {
  const db: any = {
    tenant: { findUnique: vi.fn() },
    comunicadoProveedor: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    comunicadoDestinatario: { groupBy: vi.fn() },
    publicacionArticulo: { count: vi.fn() },
    articulo: { findMany: vi.fn() },
    localidad: { count: vi.fn(), findMany: vi.fn() },
    zonaReparto: { count: vi.fn(), findMany: vi.fn() },
    listaPrecio: { count: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn(),
  };
  db.$transaction = vi.fn((fn: any) => fn(db));
  return { default: db };
});

const db = prisma as any;
const URL_BASE = "http://localhost/api/portal-proveedor/comunicados";
const pedir = (method: string, body?: unknown, query = "") =>
  new NextRequest(`${URL_BASE}${query}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const patch = (body: object) => PATCH(pedir("PATCH", { id: 5, ...body }));

const BORRADOR = {
  tipo: "AVISO",
  titulo: "No hay reparto",
  mensaje: "El lunes 8 no salimos",
  audiencia: "SEGUIDORES",
};
/** Lo que hay guardado cuando se busca el comunicado 5. */
const guardado = (o: object = {}) =>
  db.comunicadoProveedor.findFirst.mockResolvedValue({
    Estado: "BORRADOR",
    Automatico: false,
    ImagenPath: null,
    ...o,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T01:00:00Z")); // 26/12 a las 22:00 en Argentina
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 3 } as any);
  db.tenant.findUnique.mockResolvedValue({ Plan: { LimiteComunicadosDiarios: 3 } });
  db.comunicadoProveedor.count.mockResolvedValue(0);
  db.comunicadoProveedor.create.mockResolvedValue({ Id: 5n, Estado: "BORRADOR" });
  db.comunicadoProveedor.updateMany.mockResolvedValue({ count: 1 });
  db.comunicadoProveedor.deleteMany.mockResolvedValue({ count: 1 });
  storage.remove.mockResolvedValue({ error: null });
  vi.mocked(enviarComunicado).mockResolvedValue({ alcanzados: 34, pendientes: 0 });
  guardado();
});
afterEach(() => vi.useRealTimers());

describe("POST comunicados", () => {
  it("crea un borrador en el comercio de la sesión", async () => {
    const res = await POST(pedir("POST", BORRADOR));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 5, estado: "BORRADOR" });
    expect(db.comunicadoProveedor.create.mock.calls[0][0].data).toEqual({
      TenantId: 7n,
      UsuarioCreadorId: 3n,
      Tipo: "AVISO",
      Titulo: "No hay reparto",
      Mensaje: "El lunes 8 no salimos",
      ImagenPath: null,
      ArticuloIds: [],
      Audiencia: "SEGUIDORES",
      AudienciaRefIds: [],
    });
  });

  it.each([
    ["REPOSICION a mano", { tipo: "REPOSICION" }],
    ["VISITA a mano", { tipo: "VISITA" }],
    ["PIDIERON_AVISO a mano", { audiencia: "PIDIERON_AVISO" }],
    ["zonas sin elegir", { audiencia: "ZONAS" }],
    ["refs que sobran", { audienciaRefIds: [1] }],
    ["título de 81", { titulo: "a".repeat(81) }],
    ["mensaje vacío", { mensaje: "  " }],
    ["mensaje de 1001", { mensaje: "a".repeat(1001) }],
    ["21 artículos", { articuloIds: Array.from({ length: 21 }, (_, i) => i + 1) }],
    ["artículos repetidos", { articuloIds: [1, "1"] }],
    ["201 localidades", { audiencia: "LOCALIDADES", audienciaRefIds: Array.from({ length: 201 }, (_, i) => i + 1) }],
    ["comercio en el body", { TenantId: 9 }],
    ["imagen de otro comercio", { imagenPath: "8/foto.webp" }],
    ["imagen con prefijo parecido", { imagenPath: "77/foto.webp" }],
    ["imagen con ..", { imagenPath: "7/../8/foto.webp" }],
  ])("rechaza %s", async (_n, cambio) => {
    expect((await POST(pedir("POST", { ...BORRADOR, ...cambio }))).status).toBe(400);
    expect(db.comunicadoProveedor.create).not.toHaveBeenCalled();
  });

  it("artículos: exige que todos tengan publicación vigente del proveedor", async () => {
    db.publicacionArticulo.count.mockResolvedValue(1);
    expect((await POST(pedir("POST", { ...BORRADOR, articuloIds: [1, 2] }))).status).toBe(400);
    expect(db.publicacionArticulo.count.mock.calls[0][0].where).toEqual({
      TenantId: 7n,
      ArticuloId: { in: [1n, 2n] },
      EstaEliminado: false,
      Visibilidad: { not: "PAUSADA" },
      Articulo: { EstaEliminado: false },
    });
    db.publicacionArticulo.count.mockResolvedValue(2);
    expect((await POST(pedir("POST", { ...BORRADOR, articuloIds: [1, 2] }))).status).toBe(201);
  });

  it.each([
    ["ZONAS", "zonaReparto", { TenantId: 7n }],
    ["LISTA_PRECIO", "listaPrecio", { TenantId: 7n }],
    ["LOCALIDADES", "localidad", {}],
  ])("%s: 400 si alguna no existe para el proveedor", async (audiencia, modelo, extra) => {
    db[modelo].count.mockResolvedValue(1);
    const body = { ...BORRADOR, audiencia, audienciaRefIds: [1, 2] };
    expect((await POST(pedir("POST", body))).status).toBe(400);
    expect(db[modelo].count.mock.calls[0][0].where).toEqual({
      Id: { in: [1n, 2n] },
      EstaEliminado: false,
      ...extra,
    });
    db[modelo].count.mockResolvedValue(2);
    expect((await POST(pedir("POST", body))).status).toBe(201);
  });
});

describe("PATCH comunicados: transiciones", () => {
  const EDITAR = { accion: "EDITAR", ...BORRADOR };
  const PROGRAMAR = { accion: "PROGRAMAR", fecha: "2026-12-28" };
  const CANCELAR = { accion: "CANCELAR" };

  it.each([
    ["EDITAR", EDITAR, "BORRADOR", "BORRADOR"],
    ["EDITAR", EDITAR, "PROGRAMADO", "PROGRAMADO"],
    ["PROGRAMAR", PROGRAMAR, "BORRADOR", "PROGRAMADO"],
    ["PROGRAMAR", PROGRAMAR, "PROGRAMADO", "PROGRAMADO"],
    ["CANCELAR", CANCELAR, "PROGRAMADO", "BORRADOR"],
  ])("%s", async (_n, body, desde, hasta) => {
    guardado({ Estado: desde });
    const res = await patch(body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 5, estado: hasta });
    expect(bloquearComunicados).toHaveBeenCalledWith(db, 7n);
    expect(db.comunicadoProveedor.updateMany.mock.calls[0][0].where).toEqual({
      Id: 5n,
      TenantId: 7n,
      Estado: desde,
      Automatico: false,
    });
  });

  it.each([
    [EDITAR, "ENVIADO"],
    [EDITAR, "RETIRADO"],
    [PROGRAMAR, "ENVIADO"],
    [PROGRAMAR, "RETIRADO"],
    [CANCELAR, "BORRADOR"],
    [CANCELAR, "ENVIADO"],
    [CANCELAR, "RETIRADO"],
  ])("409: %j desde %s", async (body, Estado) => {
    guardado({ Estado });
    expect((await patch(body)).status).toBe(409);
    expect(db.comunicadoProveedor.updateMany).not.toHaveBeenCalled();
  });

  it.each([[EDITAR], [PROGRAMAR], [CANCELAR], [{ accion: "ENVIAR" }]])(
    "%j: 404 ajeno, 409 automático",
    async (body) => {
      db.comunicadoProveedor.findFirst.mockResolvedValue(null);
      expect((await patch(body)).status).toBe(404);
      expect(db.comunicadoProveedor.findFirst.mock.calls[0][0].where).toEqual({ Id: 5n, TenantId: 7n });
      guardado({ Estado: "PROGRAMADO", Automatico: true });
      expect((await patch(body)).status).toBe(409);
      expect(enviarComunicado).not.toHaveBeenCalled();
    }
  );

  it("409 si cambió de estado mientras tanto", async () => {
    db.comunicadoProveedor.updateMany.mockResolvedValue({ count: 0 });
    expect((await patch(EDITAR)).status).toBe(409);
  });

  it("ENVIAR y RETIRAR usan el servicio de envío", async () => {
    const ids = { proveedorTenantId: 7n, comunicadoId: 5n };
    expect(await (await patch({ accion: "ENVIAR" })).json()).toEqual({
      id: 5,
      estado: "ENVIADO",
      alcanzados: 34,
      pendientes: 0,
    });
    expect(enviarComunicado).toHaveBeenCalledWith(ids);
    expect(await (await patch({ accion: "RETIRAR" })).json()).toEqual({ id: 5, estado: "RETIRADO" });
    expect(retirarComunicado).toHaveBeenCalledWith(ids);
  });

  it("rechaza una acción desconocida", async () => {
    expect((await patch({ accion: "REENVIAR" })).status).toBe(400);
  });
});

describe("PATCH PROGRAMAR", () => {
  const programar = (fecha: string) => patch({ accion: "PROGRAMAR", fecha });

  // Hoy es 26/12 en Argentina, aunque en UTC ya sea 27
  it.each([
    ["2026-12-26", 400],
    ["2026-12-27", 200],
    ["2027-03-26", 200],
    ["2027-03-27", 400],
    ["2027-02-30", 400],
  ])("%s responde %i", async (fecha, status) => {
    expect((await programar(fecha)).status).toBe(status);
  });

  it("guarda el día y controla el cupo de ese día sin contarse a sí mismo", async () => {
    await programar("2026-12-28");
    expect(db.comunicadoProveedor.updateMany.mock.calls[0][0].data).toEqual({
      Estado: "PROGRAMADO",
      FechaProgramada: new Date("2026-12-28T00:00:00Z"),
    });
    const { where } = db.comunicadoProveedor.count.mock.calls[0][0];
    expect(where.Id).toEqual({ not: 5n });
    expect(where.OR[1].FechaProgramada).toEqual(new Date("2026-12-28T00:00:00Z"));
  });

  it("429 si ese día no tiene cupo", async () => {
    db.comunicadoProveedor.count.mockResolvedValue(3);
    const res = await programar("2026-12-28");
    expect(res.status).toBe(429);
    expect((await res.json()).error.message).toBe("Ya tenés 3 comunicados para ese día. Elegí otro");
    expect(db.comunicadoProveedor.updateMany).not.toHaveBeenCalled();
  });
});

describe("imagen anterior", () => {
  const editar = (imagenPath: string | null) => patch({ accion: "EDITAR", ...BORRADOR, imagenPath });
  beforeEach(() => guardado({ ImagenPath: "7/vieja.webp" }));

  it.each([["7/nueva.webp"], [null]])("al pasar a %s la borra después de guardar", async (nueva) => {
    storage.remove.mockImplementation(async () => {
      expect(db.comunicadoProveedor.updateMany).toHaveBeenCalled();
      return { error: null };
    });
    expect((await editar(nueva)).status).toBe(200);
    expect(storage.remove).toHaveBeenCalledWith(["7/vieja.webp"]);
  });

  it("no la borra si sigue igual, si la usa otro comunicado o si la edición falla", async () => {
    await editar("7/vieja.webp");
    db.comunicadoProveedor.count.mockResolvedValue(1);
    await editar(null);
    db.comunicadoProveedor.count.mockResolvedValue(0);
    db.comunicadoProveedor.updateMany.mockResolvedValue({ count: 0 });
    await editar(null);
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it("una falla del storage no rompe la edición", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    storage.remove.mockRejectedValue(new Error("caído"));
    expect((await editar(null)).status).toBe(200);
    consola.mockRestore();
  });
});

describe("DELETE comunicados", () => {
  const borrar = (query = "?Id=5") => DELETE(pedir("DELETE", undefined, query));

  it("borra un borrador y su imagen", async () => {
    guardado({ ImagenPath: "7/foto.webp" });
    expect((await borrar()).status).toBe(200);
    expect(db.comunicadoProveedor.deleteMany.mock.calls[0][0].where).toEqual({
      Id: 5n,
      TenantId: 7n,
      Estado: "BORRADOR",
      Automatico: false,
    });
    expect(storage.remove).toHaveBeenCalledWith(["7/foto.webp"]);
  });

  it.each(["PROGRAMADO", "ENVIADO", "RETIRADO"])("409 si está %s", async (Estado) => {
    guardado({ Estado });
    expect((await borrar()).status).toBe(409);
    expect(db.comunicadoProveedor.deleteMany).not.toHaveBeenCalled();
  });

  it("404 ajeno y 400 sin Id", async () => {
    db.comunicadoProveedor.findFirst.mockResolvedValue(null);
    expect((await borrar()).status).toBe(404);
    expect((await borrar("")).status).toBe(400);
  });
});

describe("GET comunicados", () => {
  const fila = (o: object = {}) => ({
    Id: 5n,
    Tipo: "AVISO",
    Titulo: "Hola",
    Mensaje: "Texto",
    ImagenPath: "7/foto.webp",
    ArticuloIds: [2n, 1n],
    Audiencia: "ZONAS",
    AudienciaRefIds: [4n],
    Estado: "PROGRAMADO",
    FechaProgramada: new Date("2026-12-28T00:00:00Z"),
    FechaEnvio: null,
    Automatico: false,
    Promocion: null,
    ...o,
  });
  const esperado = {
    id: 5,
    tipo: "AVISO",
    titulo: "Hola",
    mensaje: "Texto",
    imagenUrl: "https://x/comunicados/7/foto.webp",
    imagenPath: "7/foto.webp",
    articulos: [
      { id: 2, descripcion: "Yerba", foto: null },
      { id: 1, descripcion: "Azúcar", foto: "a.webp" },
    ],
    audiencia: "ZONAS",
    audienciaRefs: [{ id: 4, nombre: "Centro" }],
    estado: "PROGRAMADO",
    fechaProgramada: "2026-12-28",
    fechaEnvio: null,
    automatico: false,
    dePromocion: false,
    metricas: null,
  };
  beforeEach(() => {
    db.articulo.findMany.mockResolvedValue([
      { Id: 1n, Descripcion: "Azúcar", Foto: "a.webp" },
      { Id: 2n, Descripcion: "Yerba", Foto: null },
    ]);
    db.zonaReparto.findMany.mockResolvedValue([{ Id: 4n, Nombre: "Centro" }]);
    db.comunicadoDestinatario.groupBy.mockResolvedValue([]);
    db.$queryRaw.mockResolvedValue([]);
  });

  it("lista con filtros, métricas en una sola tanda y cupo de hoy", async () => {
    const envio = { Estado: "ENVIADO", FechaEnvio: new Date("2026-12-26T12:00:00Z") };
    db.comunicadoProveedor.findMany.mockResolvedValue([fila(), fila({ Id: 6n, ...envio }), fila({ Id: 8n, ...envio })]);
    db.comunicadoProveedor.count.mockImplementation(async ({ where }: any) => (where.OR ? 1 : 13));
    const res = await GET(pedir("GET", undefined, "?q=ho&estado=ENVIADO&tipo=REPOSICION&page=2&limit=10"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data[0]).toEqual(esperado);
    expect(json.data[1].metricas).toEqual({ alcanzados: 0, leidos: 0, clics: 0, pedidos: 0 });
    expect(json.pagination).toMatchObject({ total: 13, page: 2, limit: 10, totalPages: 2 });
    expect(json.cupo).toEqual({ limite: 3, usados: 1, quedan: 2 });
    expect(db.comunicadoProveedor.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        TenantId: 7n,
        Estado: "ENVIADO",
        Tipo: "REPOSICION",
        Titulo: { contains: "ho", mode: "insensitive" },
      },
      skip: 10,
      take: 10,
    });
    expect(db.comunicadoDestinatario.groupBy).toHaveBeenCalledTimes(1);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    for (const m of [db.articulo, db.zonaReparto]) {
      expect(m.findMany).toHaveBeenCalledTimes(1);
      expect(m.findMany.mock.calls[0][0].where.TenantId).toBe(7n);
    }
  });

  it("?Id= devuelve el comunicado con el cupo; 404 si es ajeno", async () => {
    db.comunicadoProveedor.findFirst.mockResolvedValue(fila());
    const res = await GET(pedir("GET", undefined, "?Id=5"));
    expect(await res.json()).toEqual({ ...esperado, cupo: { limite: 3, usados: 0, quedan: 3 } });
    db.comunicadoProveedor.findFirst.mockResolvedValue(null);
    expect((await GET(pedir("GET", undefined, "?Id=5"))).status).toBe(404);
  });

  it("dice si es el aviso de una promoción por su relación, no por el tipo", async () => {
    const leer = async (o: object) => {
      db.comunicadoProveedor.findFirst.mockResolvedValue(fila(o));
      return (await (await GET(pedir("GET", undefined, "?Id=5"))).json()).dePromocion;
    };
    expect(await leer({ Tipo: "PROMOCION" })).toBe(false);
    expect(await leer({ Tipo: "AVISO", Promocion: { Id: 9n } })).toBe(true);
  });

  it.each(["?estado=OTRO", "?tipo=OTRO", "?Id=abc"])("400 con %s", async (query) => {
    expect((await GET(pedir("GET", undefined, query))).status).toBe(400);
  });
});

it("pide el permiso de cada método, solo a proveedores", async () => {
  await GET(pedir("GET", undefined, "?Id=x"));
  await POST(pedir("POST", {}));
  await PATCH(pedir("PATCH", {}));
  await DELETE(pedir("DELETE"));
  expect(vi.mocked(getAuthContext).mock.calls.map(([o]) => [o.permission, o.tipoComercio])).toEqual([
    ["comunicados:get", "PROVEEDOR"],
    ["comunicados:set", "PROVEEDOR"],
    ["comunicados:set", "PROVEEDOR"],
    ["comunicados:set", "PROVEEDOR"],
  ]);
});
