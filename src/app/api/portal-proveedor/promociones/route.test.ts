import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { DELETE, GET, PATCH, POST } from "./route";

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const db: any = {
    promocionProveedor: {
      fields: { TopeUnidadesTotal: "REF_TOPE" },
      findUniqueOrThrow: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    promocionProveedorArticulo: { createMany: vi.fn(), deleteMany: vi.fn() },
    detallePedidoB2B: { count: vi.fn() },
    publicacionArticulo: { count: vi.fn() },
    localidad: { count: vi.fn(), findMany: vi.fn() },
    zonaReparto: { count: vi.fn(), findMany: vi.fn() },
    listaPrecio: { count: vi.fn(), findMany: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
  };
  db.$transaction = vi.fn((fn: any) => fn(db));
  return { default: db };
});

const db = prisma as any;
const pedir = (method: string, body?: unknown, query = "") =>
  new NextRequest(`http://localhost/api/portal-proveedor/promociones${query}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const crear = (o: object = {}) => POST(pedir("POST", { ...PROMO, ...o }));
const editar = (o: object = {}) => PATCH(pedir("PATCH", { ...PROMO, Id: 5, accion: "EDITAR", ...o }));
const accion = (a: string) => PATCH(pedir("PATCH", { Id: 5, accion: a }));
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);

// Hoy es 26/12 en Argentina, aunque en UTC ya sea 27/12
const HOY = "2026-12-26";
const PROMO = {
  nombre: "Semana de la galletita",
  tipo: "PORCENTAJE",
  porcentaje: 20,
  articulos: [{ articuloId: 1 }, { articuloId: 2 }],
  fechaDesde: "2026-12-28",
  fechaHasta: "2027-01-03",
  audiencia: "ZONAS",
  audienciaRefIds: [30, 31],
  topePorPedido: 10,
  topeTotal: 500,
};

/** Lo guardado de la promoción 5. */
let fila: any;
const guardada = (o: object = {}) => {
  fila = {
    Id: 5n,
    Nombre: PROMO.nombre,
    Tipo: "PORCENTAJE",
    Porcentaje: "20.00",
    FechaDesde: dia("2026-12-28"),
    FechaHasta: dia("2027-01-03"),
    EstaActiva: true,
    TopeUnidadesPorPedido: "10",
    TopeUnidadesTotal: "500",
    UnidadesUsadas: "0",
    ComunicadoId: null,
    Comunicado: null,
    Audiencia: "ZONAS",
    AudienciaRefIds: [31n, 30n],
    FechaCreacion: new Date("2026-12-20T12:00:00Z"),
    Articulos: [2n, 1n].map((id) => ({
      ArticuloId: id,
      PrecioEspecial: null,
      Articulo: { Descripcion: `Art ${id}`, Foto: null },
    })),
    ...o,
  };
};
const empezada = (o: object = {}) => guardada({ FechaDesde: dia("2026-12-20"), ...o });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T01:00:00Z"));
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 3 } as any);
  guardada();
  const contarIds = (campo: string) => async ({ where }: any) => where[campo].in.length;
  db.publicacionArticulo.count.mockImplementation(contarIds("ArticuloId"));
  for (const m of ["localidad", "zonaReparto", "listaPrecio"]) {
    db[m].count.mockImplementation(contarIds("Id"));
    db[m].findMany.mockResolvedValue([]);
  }
  db.$queryRaw.mockResolvedValue([{ Id: 5n }]);
  db.detallePedidoB2B.count.mockResolvedValue(0);
  db.promocionProveedor.findUniqueOrThrow.mockImplementation(async () => fila);
  db.promocionProveedor.create.mockImplementation(async ({ data }: any) => ({
    ...data, Id: 9n, EstaActiva: true, UnidadesUsadas: 0, ComunicadoId: null,
  }));
  db.promocionProveedor.update.mockImplementation(async ({ data }: any) => ({ ...fila, ...data }));
});
afterEach(() => vi.useRealTimers());

describe("permisos", () => {
  it("pide comunicados y comercio proveedor en cada método", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No", 403));
    const res = await Promise.all([GET(pedir("GET")), crear(), editar(), DELETE(pedir("DELETE", undefined, "?Id=5"))]);
    expect(res.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    const pedidos = vi.mocked(getAuthContext).mock.calls.map(([p]: any) => [p.permission, p.tipoComercio]);
    expect(pedidos).toEqual([
      ["comunicados:get", "PROVEEDOR"],
      ["comunicados:set", "PROVEEDOR"],
      ["comunicados:set", "PROVEEDOR"],
      ["comunicados:set", "PROVEEDOR"],
    ]);
  });
});

describe("POST", () => {
  it("crea con el comercio y el usuario de la sesión", async () => {
    const res = await crear();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ Id: 9, estado: "PROGRAMADA", aviso: null });
    const { data } = db.promocionProveedor.create.mock.calls[0][0];
    expect(data).toMatchObject({
      TenantId: 7n, UsuarioCreadorId: 3n, Porcentaje: 20, AudienciaRefIds: [30n, 31n],
      FechaDesde: dia("2026-12-28"), TopeUnidadesTotal: 500,
    });
    expect(db.promocionProveedorArticulo.createMany).toHaveBeenCalledWith({
      data: [1n, 2n].map((ArticuloId) => ({ TenantId: 7n, ArticuloId, PrecioEspecial: null, PromocionId: 9n })),
    });
  });

  it("con precio especial guarda el de cada artículo", async () => {
    const res = await crear({
      tipo: "PRECIO_ESPECIAL", porcentaje: null, articulos: [{ articuloId: 1, precioEspecial: 3800.5 }],
    });
    expect(res.status).toBe(201);
    expect(db.promocionProveedorArticulo.createMany.mock.calls[0][0].data[0].PrecioEspecial).toBe(3800.5);
  });

  it.each([
    ["hoy", { fechaDesde: HOY }],
    ["dentro de 90 días", { fechaDesde: "2027-03-26", fechaHasta: "2027-03-26" }],
    ["para todos y sin topes", { audiencia: "CLIENTES", audienciaRefIds: [], topePorPedido: undefined, topeTotal: undefined }],
    ["12,35 %", { porcentaje: 12.35 }],
    ["200 artículos", { articulos: Array.from({ length: 200 }, (_, i) => ({ articuloId: i + 1 })) }],
  ])("acepta: %s", async (_n, cambio) => {
    expect((await crear(cambio)).status).toBe(201);
  });

  it.each([
    ["sin nombre", { nombre: " " }],
    ["nombre de 81", { nombre: "a".repeat(81) }],
    ["porcentaje 0,5", { porcentaje: 0.5 }],
    ["porcentaje 91", { porcentaje: 91 }],
    ["porcentaje con 3 decimales", { porcentaje: 10.125 }],
    ["sin porcentaje", { porcentaje: null }],
    ["porcentaje con precio especial", { articulos: [{ articuloId: 1, precioEspecial: 100 }] }],
    ["precio especial con porcentaje", { tipo: "PRECIO_ESPECIAL", articulos: [{ articuloId: 1, precioEspecial: 100 }] }],
    ["precio especial en 0", { tipo: "PRECIO_ESPECIAL", porcentaje: null, articulos: [{ articuloId: 1, precioEspecial: 0 }] }],
    ["un artículo sin precio especial", {
      tipo: "PRECIO_ESPECIAL", porcentaje: null, articulos: [{ articuloId: 1, precioEspecial: 5 }, { articuloId: 2 }],
    }],
    ["sin artículos", { articulos: [] }],
    ["artículos repetidos", { articulos: [{ articuloId: 1 }, { articuloId: "1" }] }],
    ["201 artículos", { articulos: Array.from({ length: 201 }, (_, i) => ({ articuloId: i + 1 })) }],
    ["empieza ayer", { fechaDesde: "2026-12-25" }],
    ["empieza en 91 días", { fechaDesde: "2027-03-27", fechaHasta: "2027-03-28" }],
    ["termina antes de empezar", { fechaHasta: "2026-12-27" }],
    ["fecha que no existe", { fechaHasta: "2027-02-30" }],
    ["audiencia de seguidores", { audiencia: "SEGUIDORES", audienciaRefIds: [] }],
    ["zonas sin elegir", { audienciaRefIds: [] }],
    ["clientes con refs", { audiencia: "CLIENTES" }],
    ["tope 0", { topeTotal: 0 }],
    ["tope con decimales", { topePorPedido: 1.5 }],
    ["un tenant en el cuerpo", { TenantId: 8 }],
  ])("400: %s", async (_n, cambio) => {
    expect((await crear(cambio)).status).toBe(400);
    expect(db.promocionProveedor.create).not.toHaveBeenCalled();
  });

  it("400 con un artículo ajeno, pausado o quitado", async () => {
    db.publicacionArticulo.count.mockResolvedValue(1);
    expect((await crear()).status).toBe(400);
    expect(db.publicacionArticulo.count.mock.calls[0][0].where).toEqual({
      TenantId: 7n, ArticuloId: { in: [1n, 2n] }, EstaEliminado: false,
      Visibilidad: { not: "PAUSADA" }, Articulo: { EstaEliminado: false },
    });
    expect(db.promocionProveedor.create).not.toHaveBeenCalled();
  });

  it("400 con una zona ajena", async () => {
    db.zonaReparto.count.mockResolvedValue(1);
    expect((await crear()).status).toBe(400);
    expect(db.zonaReparto.count.mock.calls[0][0].where.TenantId).toBe(7n);
  });
});

describe("PATCH EDITAR", () => {
  const datosGuardados = () => db.promocionProveedor.update.mock.calls[0][0].data;

  it("bloquea la fila propia antes de leerla", async () => {
    expect((await editar()).status).toBe(200);
    const [sql, ...valores] = db.$queryRaw.mock.calls[0];
    expect(sql.join("?")).toMatch(/"TenantId" = \?[^]*FOR UPDATE/);
    expect(valores).toEqual([5n, 7n]);
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.promocionProveedor.findUniqueOrThrow.mock.invocationCallOrder[0],
    );
  });

  it("404 si es ajena o está borrada", async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await editar()).status).toBe(404);
    expect(db.promocionProveedor.update).not.toHaveBeenCalled();
  });

  it("sin empezar cambia todo y reemplaza los artículos", async () => {
    const res = await editar({ nombre: "Otro", fechaDesde: HOY, articulos: [{ articuloId: 3 }] });
    expect(await res.json()).toEqual({ Id: 5, estado: "VIGENTE", aviso: null });
    expect(datosGuardados()).toMatchObject({ Nombre: "Otro", FechaDesde: dia(HOY) });
    expect(datosGuardados()).not.toHaveProperty("UnidadesUsadas");
    expect(db.promocionProveedorArticulo.deleteMany).toHaveBeenCalledWith({
      where: { PromocionId: 5n, TenantId: 7n },
    });
    expect(db.promocionProveedorArticulo.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it("empezada: guarda solo el último día y los topes, aunque un artículo ya no esté publicado", async () => {
    empezada({ UnidadesUsadas: "120" });
    db.publicacionArticulo.count.mockResolvedValue(0);
    const res = await editar({
      fechaDesde: "2026-12-20", fechaHasta: HOY, topePorPedido: null, topeTotal: 120,
    });
    expect(await res.json()).toEqual({ Id: 5, estado: "AGOTADA", aviso: null });
    expect(datosGuardados()).toEqual({
      FechaHasta: dia(HOY), TopeUnidadesPorPedido: null, TopeUnidadesTotal: 120,
    });
    expect(db.promocionProveedorArticulo.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["nombre", { nombre: "Otro" }],
    ["porcentaje", { porcentaje: 25 }],
    ["inicio", { fechaDesde: "2026-12-21" }],
    ["artículos", { articulos: [{ articuloId: 1 }, { articuloId: 3 }] }],
    ["zonas", { audienciaRefIds: [30] }],
    ["audiencia", { audiencia: "CLIENTES", audienciaRefIds: [] }],
    ["tipo", {
      tipo: "PRECIO_ESPECIAL", porcentaje: null,
      articulos: [{ articuloId: 1, precioEspecial: 5 }, { articuloId: 2, precioEspecial: 5 }],
    }],
  ])("empezada: 409 al cambiar %s", async (_n, cambio) => {
    empezada();
    expect((await editar({ fechaDesde: "2026-12-20", ...cambio })).status).toBe(409);
    expect(db.promocionProveedor.update).not.toHaveBeenCalled();
  });

  it("empezada: 409 al cambiar un precio especial", async () => {
    empezada({
      Tipo: "PRECIO_ESPECIAL", Porcentaje: null,
      Articulos: [{ ArticuloId: 1n, PrecioEspecial: "3800.00" }],
    });
    const con = (precioEspecial: number) => editar({
      fechaDesde: "2026-12-20", tipo: "PRECIO_ESPECIAL", porcentaje: null,
      articulos: [{ articuloId: 1, precioEspecial }],
    });
    expect((await con(3800)).status).toBe(200);
    expect((await con(3700)).status).toBe(409);
  });

  it("empezada: 400 si termina antes de hoy", async () => {
    empezada();
    expect((await editar({ fechaDesde: "2026-12-20", fechaHasta: "2026-12-25" })).status).toBe(400);
  });

  it("409 si el tope total queda por debajo de lo usado", async () => {
    empezada({ UnidadesUsadas: "120" });
    const res = await editar({ fechaDesde: "2026-12-20", topeTotal: 119 });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("120");
  });
});

describe("PATCH PAUSAR, REANUDAR y TERMINAR", () => {
  it("pausa y reanuda", async () => {
    empezada();
    expect(await (await accion("PAUSAR")).json()).toEqual({ Id: 5, estado: "PAUSADA", aviso: null });
    empezada({ EstaActiva: false });
    expect(await (await accion("REANUDAR")).json()).toEqual({ Id: 5, estado: "VIGENTE", aviso: null });
    expect(db.promocionProveedor.update.mock.calls.map(([a]: any) => a.data)).toEqual([
      { EstaActiva: false }, { EstaActiva: true },
    ]);
  });

  it("terminar hoy la deja vigente hasta la noche", async () => {
    empezada();
    expect(await (await accion("TERMINAR")).json()).toEqual({ Id: 5, estado: "VIGENTE", aviso: null });
    expect(db.promocionProveedor.update.mock.calls[0][0].data).toEqual({ FechaHasta: dia(HOY) });
  });

  it("409 al terminar una que no empezó, y sugiere pausar o borrar", async () => {
    const res = await accion("TERMINAR");
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/pausarla o borrarla/);
    expect(db.promocionProveedor.update).not.toHaveBeenCalled();
  });

  it("una terminada no se modifica", async () => {
    empezada({ FechaHasta: dia("2026-12-25") });
    const res = [await accion("PAUSAR"), await accion("REANUDAR"), await accion("TERMINAR"),
      await editar({ fechaDesde: "2026-12-20" })];
    expect(res.map((r) => r.status)).toEqual([409, 409, 409, 409]);
    expect(db.promocionProveedor.update).not.toHaveBeenCalled();
  });

  it("400 con una acción desconocida", async () => {
    expect((await accion("BORRAR")).status).toBe(400);
  });
});

describe("DELETE", () => {
  const borrar = (q = "?Id=5") => DELETE(pedir("DELETE", undefined, q));

  it("sin pedidos hace la baja lógica", async () => {
    const res = await borrar();
    expect(await res.json()).toEqual({ success: true, Id: 5 });
    expect(db.promocionProveedor.update.mock.calls[0][0]).toMatchObject({
      where: { Id: 5n, TenantId: 7n }, data: { EstaEliminado: true },
    });
  });

  it("con pedidos, 409 que ofrece pausar o terminar", async () => {
    db.detallePedidoB2B.count.mockResolvedValue(1);
    const res = await borrar();
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/pausarla o terminarla/);
    expect(db.promocionProveedor.update).not.toHaveBeenCalled();
  });

  it("404 si es ajena; 400 sin Id o con uno inválido", async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await borrar()).status).toBe(404);
    expect((await borrar("")).status).toBe(400);
    expect((await borrar("?Id=x")).status).toBe(400);
  });
});

describe("GET", () => {
  beforeEach(() => {
    db.promocionProveedor.count.mockResolvedValue(1);
    db.promocionProveedor.findMany.mockImplementation(async () => [fila]);
    db.zonaReparto.findMany.mockResolvedValue([{ Id: 30n, Nombre: "Centro" }, { Id: 31n, Nombre: "Sur" }]);
    db.$queryRaw.mockResolvedValue([{ PromocionId: 5n, Unidades: "40", Pedidos: 4, Descontado: "8000.00" }]);
  });
  const listar = (q = "") => GET(pedir("GET", undefined, q));
  const consulta = () => db.promocionProveedor.findMany.mock.calls[0][0];

  it("lista con estado, artículos, audiencia y resultados", async () => {
    empezada({
      UnidadesUsadas: "50", ComunicadoId: 77n,
      Comunicado: { Id: 77n, Estado: "PROGRAMADO", FechaProgramada: dia("2026-12-28"), FechaEnvio: null },
    });
    const body = await (await listar("?q=galle&page=2&limit=10&sortBy=nombre&sortOrder=asc")).json();
    expect(body.data).toEqual([{
      Id: 5, nombre: PROMO.nombre, tipo: "PORCENTAJE", porcentaje: 20,
      fechaDesde: "2026-12-20", fechaHasta: "2027-01-03", estado: "VIGENTE", empezada: true, estaActiva: true,
      audiencia: "ZONAS", audienciaRefs: [{ id: 31, nombre: "Sur" }, { id: 30, nombre: "Centro" }],
      articulos: [
        { id: 2, descripcion: "Art 2", foto: null, precioEspecial: null },
        { id: 1, descripcion: "Art 1", foto: null, precioEspecial: null },
      ],
      topePorPedido: 10, topeTotal: 500, comunicadoId: 77,
      aviso: { comunicadoId: 77, estado: "PROGRAMADO", fecha: "2026-12-28" }, fechaCreacion: "2026-12-20T12:00:00.000Z",
      resultados: { unidades: 40, pedidos: 4, importeDescontado: 8000, unidadesUsadas: 50 },
    }]);
    expect(consulta()).toMatchObject({
      where: { TenantId: 7n, EstaEliminado: false, Nombre: { contains: "galle", mode: "insensitive" } },
      orderBy: [{ Nombre: "asc" }, { Id: "desc" }], skip: 10, take: 10,
    });
  });

  const hoy = dia(HOY);
  const conUnidades = [{ TopeUnidadesTotal: null }, { UnidadesUsadas: { lt: "REF_TOPE" } }];
  it.each([
    ["TERMINADA", { FechaHasta: { lt: hoy } }],
    ["PAUSADA", { FechaHasta: { gte: hoy }, EstaActiva: false }],
    ["AGOTADA", { FechaHasta: { gte: hoy }, EstaActiva: true, UnidadesUsadas: { gte: "REF_TOPE" } }],
    ["PROGRAMADA", { FechaHasta: { gte: hoy }, EstaActiva: true, FechaDesde: { gt: hoy }, OR: conUnidades }],
    ["VIGENTE", { FechaHasta: { gte: hoy }, EstaActiva: true, FechaDesde: { lte: hoy }, OR: conUnidades }],
  ])("filtra %s en la base, también en el total", async (estado, esperado) => {
    expect((await listar(`?estado=${estado}`)).status).toBe(200);
    const where = { TenantId: 7n, EstaEliminado: false, ...esperado };
    expect(consulta().where).toEqual(where);
    expect(db.promocionProveedor.count).toHaveBeenCalledWith({ where });
  });

  it("400 con un estado o un orden que no existe", async () => {
    expect((await listar("?estado=X")).status).toBe(400);
    expect((await listar("?sortBy=TenantId")).status).toBe(400);
  });

  it("?Id= devuelve la propia, y 404 si es ajena", async () => {
    guardada({ Tenant: { ListasPrecios: [] }, Articulos: [] });
    db.promocionProveedor.findFirst.mockResolvedValueOnce(fila).mockResolvedValueOnce(null);
    expect(await (await listar("?Id=5")).json()).toMatchObject({ Id: 5, estado: "PROGRAMADA" });
    expect((await listar("?Id=5")).status).toBe(404);
    expect(db.promocionProveedor.findFirst.mock.calls[0][0].where).toEqual({
      Id: 5n, TenantId: 7n, EstaEliminado: false,
    });
  });

  describe("?Id= con el precio de lista", () => {
    const publicacion = (o: object = {}) => ({
      TenantId: 7n, EstaEliminado: false, Visibilidad: "SOLO_CLIENTES", NombreUnidadVenta: "Caja", ...o,
    });
    const articulo = (id: bigint, Publicacion: object | null, o: object = {}) => ({
      ArticuloId: id,
      PrecioEspecial: null,
      Articulo: {
        Descripcion: `Art ${id}`, Foto: null, EstaEliminado: false, Publicacion,
        Precios: [
          { ListaPrecioId: 1n, PrecioFinal: "9000.00" },
          { ListaPrecioId: 2n, PrecioFinal: "10000.50" },
        ],
        ...o,
      },
    });
    const lista = (Id: bigint, Nombre: string, PorDefecto = false) => ({ Id, Nombre, PorDefecto, EstaEliminado: false });
    const leer = async (Articulos: object[], ListasPrecios = [lista(1n, "Costo"), lista(2n, "Mayorista", true)]) => {
      guardada({ Articulos, Tenant: { ListasPrecios } });
      db.promocionProveedor.findFirst.mockResolvedValue(fila);
      return (await listar("?Id=5")).json();
    };

    it("usa la lista por defecto y dice la unidad y si está publicado", async () => {
      const body = await leer([
        articulo(2n, publicacion()),
        articulo(1n, publicacion({ Visibilidad: "PAUSADA" })),
        articulo(3n, null, { Precios: [] }),
        articulo(4n, publicacion({ EstaEliminado: true })),
        articulo(6n, publicacion(), { EstaEliminado: true }),
        articulo(8n, publicacion({ TenantId: 8n })),
      ]);
      expect(body.listaPrecio).toEqual({ id: 2, nombre: "Mayorista" });
      expect(body.articulos[0]).toEqual({
        id: 2, descripcion: "Art 2", foto: null, precioEspecial: null,
        precioLista: 10000.5, nombreUnidadVenta: "Caja", publicado: true,
      });
      expect(body.articulos.map((a: any) => a.publicado)).toEqual([true, false, false, false, false, false]);
      expect(body.articulos[2]).toMatchObject({ precioLista: null, nombreUnidadVenta: null });
      expect(body).not.toHaveProperty("Tenant");
    });

    it("sin listas, sin precio", async () => {
      const body = await leer([articulo(2n, publicacion())], []);
      expect(body.listaPrecio).toBeNull();
      expect(body.articulos[0].precioLista).toBeNull();
    });

    it("sale de la misma consulta, con los precios filtrados por comercio", async () => {
      await leer([articulo(2n, publicacion())]);
      expect(db.promocionProveedor.findFirst).toHaveBeenCalledTimes(1);
      expect(db.listaPrecio.findMany).not.toHaveBeenCalled();
      const { select } = db.promocionProveedor.findFirst.mock.calls[0][0];
      expect(select.Articulos.select.Articulo.select.Precios.where).toEqual({
        TenantId: 7n, ListaPrecio: { TenantId: 7n, EstaEliminado: false },
      });
    });

    it("el listado no lo pide", async () => {
      await listar();
      expect(consulta().select).not.toHaveProperty("Tenant");
      expect(consulta().select.Articulos.select.Articulo.select).toEqual({ Descripcion: true, Foto: true });
    });
  });
});
