/**
 * Publicaciones del proveedor (SPEC-PROV-004, T04): GET, POST, PATCH y DELETE.
 * Mocks: getAuthContext (respeta `tipoComercio`) y prisma; handleError real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { MOTIVOS } from "@/lib/marketplace";
import { whereArticuloConCategoriaValida } from "@/lib/marketplace/categorias";
import { bloquearArticulos, conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";
import { MENSAJE_CAMBIO_EN_CURSO, RUTA_CATEGORIAS } from "@/lib/marketplace/categorias";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
// Los locks se prueban en categoriasLocks.test.ts: acá el wrapper corre la función sobre el mock de prisma
vi.mock("@/lib/marketplace/categoriasLocks", () => ({
  conLocksDeCategorias: vi.fn(),
  bloquearArticulos: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    perfilProveedor: { findUnique: vi.fn() },
    listaPrecio: { findMany: vi.fn() },
    vinculoComercial: { findMany: vi.fn() },
    articulo: { findMany: vi.fn() },
    rubro: { findMany: vi.fn() },
    publicacionArticulo: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

type Mocks<K extends string> = Record<K, ReturnType<typeof vi.fn>>;
const db = prisma as unknown as {
  perfilProveedor: Mocks<"findUnique">;
  listaPrecio: Mocks<"findMany">;
  vinculoComercial: Mocks<"findMany">;
  articulo: Mocks<"findMany">;
  rubro: Mocks<"findMany">;
  publicacionArticulo: Mocks<"count" | "findMany" | "findFirst" | "createMany" | "updateMany" | "update">;
  $transaction: ReturnType<typeof vi.fn>;
};

const TENANT = 7;
const T = 7n;
const DEPOSITO = 3n;

/** Sesión del mock: devuelve el contexto y respeta el tipo de comercio pedido. */
function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (opciones?: { tipoComercio?: TipoComercio }) => {
    if (opciones?.tipoComercio && opciones.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: TENANT, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

const URL_BASE = "http://localhost/api/portal-proveedor/publicaciones";
const get = (qs = "") => new NextRequest(`${URL_BASE}${qs}`);
const enviar = (method: "POST" | "PATCH", body: unknown) =>
  new NextRequest(URL_BASE, { method, body: JSON.stringify(body) });
const del = (qs = "") => new NextRequest(`${URL_BASE}${qs}`, { method: "DELETE" });

const LISTA_GENERAL = { Id: 1n, Nombre: "General", PorDefecto: true, EstaEliminado: false };
const LISTA_MAYORISTA = { Id: 2n, Nombre: "Mayorista", PorDefecto: false, EstaEliminado: false };

/** Contexto típico: perfil con depósito, dos listas y un cliente con la lista Mayorista. */
function contextoNormal() {
  db.perfilProveedor.findUnique.mockResolvedValue({ DepositoPedidosId: DEPOSITO });
  db.listaPrecio.findMany.mockResolvedValue([LISTA_GENERAL, LISTA_MAYORISTA]);
  db.vinculoComercial.findMany.mockResolvedValue([{ PersonaCliente: { ListaPrecioId: 2n } }]);
}

/** Publicación tal como la devuelve el `select` de GET. */
function publicacion(extra: Record<string, unknown> = {}, articulo: Record<string, unknown> = {}) {
  return {
    Id: 11n,
    Visibilidad: "SOLO_CLIENTES",
    NombreUnidadVenta: "Caja",
    UnidadesPorBulto: 12,
    CantidadMinima: 2,
    MultiploVenta: 2,
    MostrarStock: "RANGO",
    PermitePedirSinStock: false,
    DescripcionLarga: null,
    FechaPublicacion: new Date("2026-12-10T12:00:00Z"),
    EstaEliminado: false,
    Articulo: {
      Id: 100n,
      Codigo: 5,
      CodigoBarra: "7790001",
      Descripcion: "Coca-Cola 500 ml",
      Foto: "https://img/coca.png",
      DescuentaStock: true,
      EstaEliminado: false,
      TipoVenta: "UNIDAD",
      EsCombo: false,
      Marca: { Descripcion: "Coca-Cola" },
      Rubro: { Descripcion: "Bebidas" },
      Precios: [
        { ListaPrecioId: 1n, PrecioFinal: "14400.00" },
        { ListaPrecioId: 2n, PrecioFinal: "13900.00" },
      ],
      ArticuloStock: [{ Stock: "38.00" }],
      ...articulo,
    },
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  sesion();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  db.publicacionArticulo.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(conLocksDeCategorias).mockImplementation((async (_op: unknown, fn: (tx: unknown) => unknown) =>
    fn(prisma)) as never);
});

describe("permisos y tipo de comercio", () => {
  it("GET pide publicaciones:get y tipoComercio PROVEEDOR", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);
    await GET(get());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PUBLICACIONES, tipoComercio: "PROVEEDOR" }),
    );
  });

  it.each([
    ["POST", () => POST(enviar("POST", {}))],
    ["PATCH", () => PATCH(enviar("PATCH", {}))],
    ["DELETE", () => DELETE(del("?Id=1"))],
  ])("%s pide publicaciones:set y tipoComercio PROVEEDOR", async (_m, llamar) => {
    await llamar();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PUBLICACIONES, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("una tienda recibe 403 en los cuatro métodos, sin tocar la base", async () => {
    sesion("TIENDA");
    expect((await GET(get())).status).toBe(403);
    expect((await POST(enviar("POST", {}))).status).toBe(403);
    expect((await PATCH(enviar("PATCH", {}))).status).toBe(403);
    expect((await DELETE(del("?Id=1"))).status).toBe(403);
    expect(db.listaPrecio.findMany).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    expect((await GET(get())).status).toBe(403);
    expect((await POST(enviar("POST", {}))).status).toBe(403);
  });
});

describe("GET /api/portal-proveedor/publicaciones", () => {
  it("lista filtrando por el tenant de la sesión, sin las quitadas y con lo más nuevo primero", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([publicacion()]);

    const res = await GET(get("?limit=5"));
    const json = await res.json();

    expect(res.status).toBe(200);
    const args = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ TenantId: T, EstaEliminado: false });
    expect(args.orderBy).toEqual([{ FechaPublicacion: "desc" }, { Id: "desc" }]);
    expect(args.take).toBe(5);
    expect(json.pagination).toMatchObject({ total: 1, page: 1, limit: 5, totalPages: 1 });
    // el listado y el contexto del proveedor salen siempre del tenant de la sesión
    expect(db.perfilProveedor.findUnique.mock.calls[0][0].where).toEqual({ TenantId: T });
    expect(db.listaPrecio.findMany.mock.calls[0][0].where).toEqual({ TenantId: T, EstaEliminado: false });
    expect(db.vinculoComercial.findMany.mock.calls[0][0].where).toMatchObject({
      ProveedorTenantId: T,
      Estado: { in: ["APROBADO", "SUSPENDIDO"] },
    });
  });

  it("arma la fila: artículo, configuración, disponible del depósito, precio de la lista por defecto y sin avisos", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([publicacion()]);

    const json = await (await GET(get())).json();

    expect(json.data).toEqual([
      {
        id: 11,
        articulo: {
          id: 100,
          codigo: 5,
          codigoBarra: "7790001",
          descripcion: "Coca-Cola 500 ml",
          foto: "https://img/coca.png",
          marca: "Coca-Cola",
          rubro: "Bebidas",
          descuentaStock: true,
          dadoDeBaja: false,
        },
        visibilidad: "SOLO_CLIENTES",
        nombreUnidadVenta: "Caja",
        unidadesPorBulto: 12,
        cantidadMinima: 2,
        multiploVenta: 2,
        mostrarStock: "RANGO",
        permitePedirSinStock: false,
        descripcionLarga: null,
        quitada: false,
        fechaPublicacion: "2026-12-10T12:00:00.000Z",
        disponible: 38,
        precio: 14400,
        lista: { id: 1, nombre: "General" },
        avisos: [],
      },
    ]);
  });

  it("el select pide solo el depósito de pedidos y las listas controladas, y nunca el costo (R6, R1)", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get());

    const { select } = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(select.Articulo.select.ArticuloStock.where).toEqual({ TenantId: T, SucursalId: { in: [DEPOSITO] } });
    expect(select.Articulo.select.Precios.where).toEqual({ ListaPrecioId: { in: [1n, 2n] } });
    expect(select.Articulo.select).not.toHaveProperty("PrecioCosto");
    expect(select.Articulo.select).not.toHaveProperty("Ubicacion");
  });

  it("avisa 'Sin precio en la lista Mayorista' y el artículo dado de baja", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([
      publicacion(
        {},
        { EstaEliminado: true, Precios: [{ ListaPrecioId: 1n, PrecioFinal: "14400.00" }] },
      ),
    ]);

    const json = await (await GET(get())).json();

    expect(json.data[0].articulo.dadoDeBaja).toBe(true);
    expect(json.data[0].avisos).toEqual([
      { tipo: "DADO_DE_BAJA", texto: "Artículo dado de baja" },
      { tipo: "SIN_PRECIO", texto: "Sin precio en la lista Mayorista", listaId: 2 },
    ]);
  });

  it("sin precio en la lista por defecto: precio null y aviso con esa lista", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([
      publicacion({}, { Precios: [{ ListaPrecioId: 2n, PrecioFinal: "13900.00" }] }),
    ]);

    const fila = (await (await GET(get())).json()).data[0];

    expect(fila.precio).toBeNull();
    expect(fila.lista).toEqual({ id: 1, nombre: "General" });
    expect(fila.avisos).toEqual([{ tipo: "SIN_PRECIO", texto: "Sin precio en la lista General", listaId: 1 }]);
  });

  it("sin perfil el disponible es null y no se consulta ninguna sucursal", async () => {
    contextoNormal();
    db.perfilProveedor.findUnique.mockResolvedValue(null);
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([publicacion({}, { ArticuloStock: [] })]);

    const json = await (await GET(get())).json();

    expect(json.data[0].disponible).toBeNull();
    const { select } = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(select.Articulo.select.ArticuloStock.where.SucursalId).toEqual({ in: [] });
  });

  it("sin fila de stock en el depósito el disponible es 0", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([publicacion({}, { ArticuloStock: [] })]);
    expect((await (await GET(get())).json()).data[0].disponible).toBe(0);
  });

  it("sin listas de precios: aviso 'No tenés listas de precios', sin precio ni lista", async () => {
    contextoNormal();
    db.listaPrecio.findMany.mockResolvedValue([]);
    db.vinculoComercial.findMany.mockResolvedValue([]);
    db.publicacionArticulo.count.mockResolvedValue(1);
    db.publicacionArticulo.findMany.mockResolvedValue([publicacion({}, { Precios: [] })]);

    const fila = (await (await GET(get())).json()).data[0];

    expect(fila.precio).toBeNull();
    expect(fila.lista).toBeNull();
    expect(fila.avisos).toEqual([{ tipo: "SIN_LISTAS", texto: "No tenés listas de precios" }]);
  });

  it("la lista del cliente dada de baja no se controla: solo la por defecto", async () => {
    contextoNormal();
    // la lista 9 del cliente no vuelve en la consulta porque está eliminada
    db.vinculoComercial.findMany.mockResolvedValue([{ PersonaCliente: { ListaPrecioId: 9n } }]);
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get());

    const { select } = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(select.Articulo.select.Precios.where).toEqual({ ListaPrecioId: { in: [1n] } });
  });

  it("deduplica las listas: dos clientes con la misma lista y uno con la lista por defecto", async () => {
    contextoNormal();
    db.vinculoComercial.findMany.mockResolvedValue([
      { PersonaCliente: { ListaPrecioId: 2n } },
      { PersonaCliente: { ListaPrecioId: 2n } },
      { PersonaCliente: { ListaPrecioId: 1n } },
      { PersonaCliente: { ListaPrecioId: null } },
    ]);
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get("?aviso=con_avisos"));

    const { where } = db.publicacionArticulo.findMany.mock.calls[0][0];
    // 4 fijos (baja, peso, combo, pública sin categoría) + una condición por cada una de las 2 listas
    expect(where.AND[0].OR).toHaveLength(6);
  });

  it("aviso=con_avisos filtra en la consulta: baja, peso, combo y sin precio por cada lista controlada", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get("?aviso=con_avisos"));

    const { where } = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(where).toEqual({
      TenantId: T,
      EstaEliminado: false,
      AND: [
        {
          OR: [
            { Articulo: { EstaEliminado: true } },
            { Articulo: { TipoVenta: "PESO" } },
            { Articulo: { EsCombo: true } },
            { Visibilidad: "PUBLICA", Articulo: { NOT: whereArticuloConCategoriaValida(T) } },
            { Articulo: { Precios: { none: { ListaPrecioId: 1n } } } },
            { Articulo: { Precios: { none: { ListaPrecioId: 2n } } } },
          ],
        },
      ],
    });
    // el count usa el mismo filtro
    expect(db.publicacionArticulo.count.mock.calls[0][0].where).toEqual(where);
  });

  it("aviso=con_avisos sin listas no agrega condiciones (todas tienen aviso)", async () => {
    contextoNormal();
    db.listaPrecio.findMany.mockResolvedValue([]);
    db.vinculoComercial.findMany.mockResolvedValue([]);
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get("?aviso=con_avisos"));

    expect(db.publicacionArticulo.findMany.mock.calls[0][0].where.AND).toEqual([{}]);
  });

  it("combina búsqueda, visibilidad e incluirQuitadas", async () => {
    contextoNormal();
    db.publicacionArticulo.count.mockResolvedValue(0);
    db.publicacionArticulo.findMany.mockResolvedValue([]);

    await GET(get("?q=coca&visibilidad=PAUSADA&incluirQuitadas=true&page=2&limit=20"));

    const args = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      TenantId: T,
      Visibilidad: "PAUSADA",
      AND: [
        {
          Articulo: {
            OR: [
              { Descripcion: { contains: "coca", mode: "insensitive" } },
              { CodigoBarra: { contains: "coca", mode: "insensitive" } },
            ],
          },
        },
      ],
    });
    expect(args.skip).toBe(20);
    expect(args.take).toBe(20);
  });

  it("un filtro inválido responde 400", async () => {
    contextoNormal();
    const res = await GET(get("?visibilidad=OTRA"));
    expect(res.status).toBe(400);
    expect((await GET(get("?aviso=otro"))).status).toBe(400);
  });

  it("?Id= devuelve esa publicación, buscada con el tenant de la sesión", async () => {
    contextoNormal();
    db.publicacionArticulo.findFirst.mockResolvedValue(publicacion({ EstaEliminado: true }));

    const res = await GET(get("?Id=11"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.publicacionArticulo.findFirst.mock.calls[0][0].where).toEqual({ Id: 11n, TenantId: T });
    expect(json).toMatchObject({ id: 11, quitada: true, precio: 14400, disponible: 38 });
    expect(json.data).toBeUndefined();
  });

  it("?Id= de otro comercio responde 404", async () => {
    contextoNormal();
    db.publicacionArticulo.findFirst.mockResolvedValue(null);
    const res = await GET(get("?Id=999"));
    expect(res.status).toBe(404);
    expect(db.publicacionArticulo.findFirst.mock.calls[0][0].where).toEqual({ Id: 999n, TenantId: T });
  });

  it("?Id= que no es un número responde 400", async () => {
    contextoNormal();
    expect((await GET(get("?Id=abc"))).status).toBe(400);
    expect(db.publicacionArticulo.findFirst).not.toHaveBeenCalled();
  });
});

describe("POST /api/portal-proveedor/publicaciones", () => {
  const art = (id: bigint, extra: Record<string, unknown> = {}) => ({
    Id: id,
    Descripcion: `Artículo ${id}`,
    EstaEliminado: false,
    TipoVenta: "UNIDAD",
    EsCombo: false,
    ...extra,
  });

  const configuracion = {
    nombreUnidadVenta: "Caja",
    unidadesPorBulto: 12,
    cantidadMinima: 2,
    multiploVenta: 2,
  };

  it("publica varios con rechazados (ajeno, peso, combo y baja), buscando artículos del tenant", async () => {
    db.articulo.findMany.mockResolvedValue([
      art(1n),
      art(2n),
      art(3n, { TipoVenta: "PESO" }),
      art(4n, { EsCombo: true }),
      art(5n, { EstaEliminado: true }),
      // el 99 es de otro comercio: no vuelve de la consulta
    ]);
    db.publicacionArticulo.findMany.mockResolvedValue([]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 2 });

    const res = await POST(enviar("POST", { articuloIds: [1, 2, 3, 4, 5, 99], configuracion }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(db.articulo.findMany.mock.calls[0][0].where).toEqual({
      Id: { in: [1n, 2n, 3n, 4n, 5n, 99n] },
      TenantId: T,
    });
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        TenantId: T,
        ArticuloId: 1n,
        Visibilidad: "SOLO_CLIENTES",
        NombreUnidadVenta: "Caja",
        UnidadesPorBulto: 12,
        CantidadMinima: 2,
        MultiploVenta: 2,
        MostrarStock: "RANGO",
        PermitePedirSinStock: false,
        DescripcionLarga: null,
      }),
      expect.objectContaining({ TenantId: T, ArticuloId: 2n }),
    ]);
    expect(json).toEqual({
      publicadas: 2,
      republicadas: 0,
      yaPublicadas: 0,
      rechazadas: [
        { articuloId: 3, descripcion: "Artículo 3", motivo: MOTIVOS.SOLO_UNIDAD },
        { articuloId: 4, descripcion: "Artículo 4", motivo: MOTIVOS.SOLO_UNIDAD },
        { articuloId: 5, descripcion: "Artículo 5", motivo: MOTIVOS.DADO_DE_BAJA },
        { articuloId: 99, descripcion: null, motivo: MOTIVOS.NO_EXISTE },
      ],
    });
  });

  it("usa los valores por defecto si no llega configuración", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

    const res = await POST(enviar("POST", { articuloIds: [1] }));

    expect(res.status).toBe(201);
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data[0]).toMatchObject({
      NombreUnidadVenta: "Unidad",
      UnidadesPorBulto: 1,
      CantidadMinima: 1,
      MultiploVenta: 1,
      Visibilidad: "SOLO_CLIENTES",
    });
  });

  it("los ya publicados se ignoran y se cuentan; no se vuelven a crear ni a tocar", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n), art(2n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([{ ArticuloId: 1n, EstaEliminado: false }]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

    const json = await (await POST(enviar("POST", { articuloIds: [1, 2], configuracion }))).json();

    expect(db.publicacionArticulo.findMany.mock.calls[0][0].where).toEqual({
      ArticuloId: { in: [1n, 2n] },
      TenantId: T,
    });
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data[0]).toMatchObject({ ArticuloId: 2n });
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    expect(json).toMatchObject({ publicadas: 1, republicadas: 0, yaPublicadas: 1, rechazadas: [] });
  });

  it.each([
    [undefined, false],
    [false, false],
    [true, true],
  ])("avisarSeguidores %s marca %s lo nuevo y lo republicado (SPEC-PROV-012 D9)", async (avisarSeguidores, marca) => {
    db.articulo.findMany.mockResolvedValue([art(1n), art(2n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([{ ArticuloId: 1n, EstaEliminado: true }]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

    const res = await POST(enviar("POST", { articuloIds: [1, 2], configuracion, avisarSeguidores }));

    expect(res.status).toBe(201);
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data[0].AvisarNuevoPendiente).toBe(marca);
    expect(db.publicacionArticulo.updateMany.mock.calls[0][0].data.AvisarNuevoPendiente).toBe(marca);
  });

  it("republica las quitadas con la configuración nueva, reutilizando la fila", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n), art(2n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([{ ArticuloId: 1n, EstaEliminado: true }]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });
    db.publicacionArticulo.updateMany.mockResolvedValue({ count: 1 });

    const json = await (
      await POST(
        enviar("POST", {
          articuloIds: [1, 2],
          configuracion: { ...configuracion, visibilidad: "PAUSADA", descripcionLarga: "Pack de 12" },
        }),
      )
    ).json();

    const args = db.publicacionArticulo.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({ ArticuloId: { in: [1n] }, TenantId: T, EstaEliminado: true });
    expect(args.data).toMatchObject({
      Visibilidad: "PAUSADA",
      NombreUnidadVenta: "Caja",
      UnidadesPorBulto: 12,
      CantidadMinima: 2,
      MultiploVenta: 2,
      DescripcionLarga: "Pack de 12",
      EstaEliminado: false,
    });
    expect(args.data.FechaPublicacion).toBeInstanceOf(Date);
    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data).toHaveLength(1);
    expect(json).toMatchObject({ publicadas: 2, republicadas: 1, yaPublicadas: 0 });
  });

  it("un artículo dado de baja con publicación activa se rechaza (gana R4 sobre 'ya publicado')", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n, { EstaEliminado: true })]);
    db.publicacionArticulo.findMany.mockResolvedValue([{ ArticuloId: 1n, EstaEliminado: false }]);

    const json = await (await POST(enviar("POST", { articuloIds: [1] }))).json();

    expect(json).toEqual({
      publicadas: 0,
      republicadas: 0,
      yaPublicadas: 0,
      rechazadas: [{ articuloId: 1, descripcion: "Artículo 1", motivo: MOTIVOS.DADO_DE_BAJA }],
    });
    expect(db.publicacionArticulo.createMany).not.toHaveBeenCalled();
  });

  it("si todos son ajenos no consulta publicaciones ni crea nada", async () => {
    db.articulo.findMany.mockResolvedValue([]);

    const res = await POST(enviar("POST", { articuloIds: [50, 51] }));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.publicadas).toBe(0);
    expect(json.rechazadas).toEqual([
      { articuloId: 50, descripcion: null, motivo: MOTIVOS.NO_EXISTE },
      { articuloId: 51, descripcion: null, motivo: MOTIVOS.NO_EXISTE },
    ]);
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
    expect(db.publicacionArticulo.createMany).not.toHaveBeenCalled();
  });

  it("si otra operación publicó el mismo artículo a la vez, cuenta como ya publicado", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n), art(2n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

    const json = await (await POST(enviar("POST", { articuloIds: [1, 2] }))).json();

    expect(db.publicacionArticulo.createMany.mock.calls[0][0].skipDuplicates).toBe(true);
    expect(json).toMatchObject({ publicadas: 1, yaPublicadas: 1 });
  });

  it("los ids repetidos se publican una sola vez", async () => {
    db.articulo.findMany.mockResolvedValue([art(1n)]);
    db.publicacionArticulo.findMany.mockResolvedValue([]);
    db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

    await POST(enviar("POST", { articuloIds: [1, 1, "1"] }));

    expect(db.publicacionArticulo.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it.each([
    ["mínimo que no es múltiplo", { articuloIds: [1], configuracion: { cantidadMinima: 3, multiploVenta: 2 } }],
    ["sin artículos", { articuloIds: [] }],
    ["sin cuerpo", null],
    ["un tenant en el cuerpo", { articuloIds: [1], tenantId: 99 }],
    ["un tenant en la configuración", { articuloIds: [1], configuracion: { TenantId: 99 } }],
  ])("%s responde 400 sin abrir la transacción", async (_nombre, body) => {
    const res = await POST(enviar("POST", body));
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("el mínimo que no es múltiplo trae el mensaje de R5", async () => {
    const res = await POST(
      enviar("POST", { articuloIds: [1], configuracion: { cantidadMinima: 3, multiploVenta: 2 } }),
    );
    expect(JSON.stringify(await res.json())).toContain("La cantidad mínima tiene que ser múltiplo de 2");
  });
});

describe("PATCH masivo", () => {
  const masivo = (cambios: unknown, ids: unknown = [1, 2, 3]) => PATCH(enviar("PATCH", { ids, cambios }));

  it.each([
    ["pausar", { visibilidad: "PAUSADA" }, { Visibilidad: "PAUSADA" }],
    ["reanudar", { visibilidad: "SOLO_CLIENTES" }, { Visibilidad: "SOLO_CLIENTES" }],
    ["cambiar mínimo y múltiplo", { cantidadMinima: 6, multiploVenta: 3 }, { CantidadMinima: 6, MultiploVenta: 3 }],
    [
      "cambiar unidad",
      { nombreUnidadVenta: "Bulto", unidadesPorBulto: 6 },
      { NombreUnidadVenta: "Bulto", UnidadesPorBulto: 6 },
    ],
    ["quitar", { quitar: true }, { EstaEliminado: true, AvisarNuevoPendiente: false }],
  ])("%s: updateMany filtrado por tenant y solo las activas", async (_nombre, cambios, data) => {
    db.publicacionArticulo.updateMany.mockResolvedValue({ count: 2 });

    const res = await masivo(cambios);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ actualizadas: 2 });
    expect(db.publicacionArticulo.updateMany.mock.calls[0][0]).toEqual({
      where: { Id: { in: [1n, 2n, 3n] }, TenantId: T, EstaEliminado: false },
      data,
    });
  });

  it("las publicaciones de otro comercio no cuentan: actualizadas refleja solo las propias", async () => {
    db.publicacionArticulo.updateMany.mockResolvedValue({ count: 1 });
    const json = await (await masivo({ visibilidad: "PAUSADA" }, [1, 500])).json();
    expect(json).toEqual({ actualizadas: 1 });
    expect(db.publicacionArticulo.updateMany.mock.calls[0][0].where.TenantId).toBe(T);
  });

  it("no actualiza la base de artículos, precios ni stock", async () => {
    await masivo({ quitar: true });
    expect(db.articulo.findMany).not.toHaveBeenCalled();
    expect(db.publicacionArticulo.updateMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sin cambios", {}],
    ["dos cosas a la vez", { visibilidad: "PAUSADA", quitar: true }],
    ["mínimo sin múltiplo", { cantidadMinima: 4 }],
    ["mínimo que no es múltiplo", { cantidadMinima: 3, multiploVenta: 2 }],
    ["unidad sin unidades por bulto", { nombreUnidadVenta: "Caja" }],
    ["quitar en falso", { quitar: false }],
  ])("%s responde 400", async (_nombre, cambios) => {
    const res = await masivo(cambios);
    expect(res.status).toBe(400);
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
  });

  it("sin ids responde 400", async () => {
    expect((await masivo({ quitar: true }, [])).status).toBe(400);
  });
});

describe("PATCH de una publicación", () => {
  const guardada = {
    Id: 11n,
    Visibilidad: "SOLO_CLIENTES",
    NombreUnidadVenta: "Caja",
    UnidadesPorBulto: 12,
    CantidadMinima: 2,
    MultiploVenta: 2,
    MostrarStock: "RANGO",
    PermitePedirSinStock: false,
    DescripcionLarga: null,
    EstaEliminado: false,
  };
  const editar = (campos: Record<string, unknown>) => PATCH(enviar("PATCH", { id: 11, ...campos }));

  beforeEach(() => {
    db.publicacionArticulo.findFirst.mockResolvedValue({ Id: 11n, CantidadMinima: 2, MultiploVenta: 2 });
    db.publicacionArticulo.update.mockResolvedValue(guardada);
  });

  it("edita los campos que llegan y responde lo guardado", async () => {
    db.publicacionArticulo.update.mockResolvedValue({
      ...guardada,
      NombreUnidadVenta: "Bulto",
      MostrarStock: "EXACTO",
      DescripcionLarga: "Pack",
    });

    const res = await editar({ nombreUnidadVenta: "Bulto", mostrarStock: "EXACTO", descripcionLarga: "Pack" });

    expect(res.status).toBe(200);
    expect(db.publicacionArticulo.findFirst.mock.calls[0][0].where).toEqual({ Id: 11n, TenantId: T });
    expect(db.publicacionArticulo.update.mock.calls[0][0]).toMatchObject({
      where: { Id: 11n },
      data: { NombreUnidadVenta: "Bulto", MostrarStock: "EXACTO", DescripcionLarga: "Pack" },
    });
    expect(await res.json()).toEqual({
      id: 11,
      visibilidad: "SOLO_CLIENTES",
      nombreUnidadVenta: "Bulto",
      unidadesPorBulto: 12,
      cantidadMinima: 2,
      multiploVenta: 2,
      mostrarStock: "EXACTO",
      permitePedirSinStock: false,
      descripcionLarga: "Pack",
      quitada: false,
    });
  });

  it("una descripción larga vacía se guarda como null y solo se tocan los campos enviados", async () => {
    await editar({ descripcionLarga: "   " });
    expect(db.publicacionArticulo.update.mock.calls[0][0].data).toEqual({ DescripcionLarga: null });
  });

  it("pausar solo cambia la visibilidad", async () => {
    await editar({ visibilidad: "PAUSADA" });
    expect(db.publicacionArticulo.update.mock.calls[0][0].data).toEqual({ Visibilidad: "PAUSADA" });
  });

  it("una publicación de otro comercio responde 404 y no actualiza", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(null);
    const res = await editar({ visibilidad: "PAUSADA" });
    expect(res.status).toBe(404);
    expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
  });

  it("solo el mínimo se mezcla con el múltiplo guardado: 3 con múltiplo 2 es 400", async () => {
    const res = await editar({ cantidadMinima: 3 });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("La cantidad mínima tiene que ser múltiplo de 2");
    expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
  });

  it("solo el múltiplo se mezcla con el mínimo guardado: múltiplo 4 con mínimo 2 es 400", async () => {
    const res = await editar({ multiploVenta: 4 });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("La cantidad mínima tiene que ser múltiplo de 4");
    expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
  });

  it("solo el mínimo válido contra lo guardado se acepta", async () => {
    const res = await editar({ cantidadMinima: 6 });
    expect(res.status).toBe(200);
    expect(db.publicacionArticulo.update.mock.calls[0][0].data).toEqual({ CantidadMinima: 6 });
  });

  it("mínimo y múltiplo juntos se validan entre sí, sin mirar lo guardado", async () => {
    expect((await editar({ cantidadMinima: 3, multiploVenta: 3 })).status).toBe(200);
    expect((await editar({ cantidadMinima: 3, multiploVenta: 2 })).status).toBe(400);
  });

  it.each([
    ["sin cambios", {}],
    ["id inválido", { id: "abc", visibilidad: "PAUSADA" }],
    ["valor fuera de rango", { unidadesPorBulto: 100001 }],
    ["un tenant en el cuerpo", { TenantId: 99, visibilidad: "PAUSADA" }],
  ])("%s responde 400", async (_nombre, extra) => {
    const res = await PATCH(enviar("PATCH", { id: 11, ...extra }));
    expect(res.status).toBe(400);
    expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/portal-proveedor/publicaciones", () => {
  const conArticulo = (extra: Record<string, unknown> = {}, articulo: Record<string, unknown> = {}) => ({
    Id: 11n,
    ArticuloId: 100n,
    EstaEliminado: false,
    Visibilidad: "SOLO_CLIENTES",
    Articulo: { EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false, RubroId: 20n, ...articulo },
    ...extra,
  });

  it("quita una publicación activa", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(conArticulo());

    const res = await DELETE(del("?Id=11"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, id: 11, quitada: true });
    expect(db.publicacionArticulo.findFirst.mock.calls[0][0].where).toEqual({ Id: 11n, TenantId: T });
    expect(db.publicacionArticulo.updateMany.mock.calls[0][0]).toEqual({
      where: { Id: 11n, TenantId: T, EstaEliminado: false },
      data: { EstaEliminado: true, AvisarNuevoPendiente: false },
    });
  });

  it("quitar no mira si el artículo sigue siendo publicable (un artículo dado de baja se puede quitar)", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(conArticulo({}, { EstaEliminado: true }));
    const res = await DELETE(del("?Id=11"));
    expect(res.status).toBe(200);
    expect((await res.json()).quitada).toBe(true);
  });

  it("vuelve a publicar una quitada con su configuración", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(conArticulo({ EstaEliminado: true }));

    const res = await DELETE(del("?Id=11"));

    expect(await res.json()).toEqual({ success: true, id: 11, quitada: false });
    const args = db.publicacionArticulo.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({ Id: 11n, TenantId: T, EstaEliminado: true, Visibilidad: "SOLO_CLIENTES" });
    expect(args.data).toMatchObject({ EstaEliminado: false });
    expect(args.data.FechaPublicacion).toBeInstanceOf(Date);
    // reponer no suma al aviso de productos nuevos
    expect(args.data).not.toHaveProperty("AvisarNuevoPendiente");
    // solo toca la visibilidad y la configuración si se piden: acá no se pisa nada
    expect(args.data).not.toHaveProperty("Visibilidad");
  });

  it.each([
    ["dado de baja", { EstaEliminado: true }, MOTIVOS.DADO_DE_BAJA],
    ["por peso", { TipoVenta: "PESO" }, MOTIVOS.SOLO_UNIDAD],
    ["combo", { EsCombo: true }, MOTIVOS.SOLO_UNIDAD],
  ])("volver a publicar un artículo %s responde 400 con el motivo", async (_nombre, articulo, motivo) => {
    db.publicacionArticulo.findFirst.mockResolvedValue(conArticulo({ EstaEliminado: true }, articulo));

    const res = await DELETE(del("?Id=11"));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.message).toBe(motivo);
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
  });

  it("una publicación de otro comercio responde 404", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(null);
    const res = await DELETE(del("?Id=999"));
    expect(res.status).toBe(404);
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
  });

  it("si cambió entre medio responde 409", async () => {
    db.publicacionArticulo.findFirst.mockResolvedValue(conArticulo());
    db.publicacionArticulo.updateMany.mockResolvedValue({ count: 0 });
    expect((await DELETE(del("?Id=11"))).status).toBe(409);
  });

  it.each(["", "?Id=", "?Id=abc", "?Id=-1"])("sin un Id válido (%s) responde 400", async (qs) => {
    expect((await DELETE(del(qs))).status).toBe(400);
    expect(db.publicacionArticulo.findFirst).not.toHaveBeenCalled();
  });
});

/* ---------- SPEC-PROV-011 T07: categoría obligatoria para hacer pública ---------- */

describe("PUBLICA exige categoría válida en el rubro (PROV-011 F3)", () => {
  const LOCKS = { global: "compartido", tenant: "compartido", tenantId: T };
  const RUBRO_CON = { Id: 10n, Descripcion: "Bebidas", EstaEliminado: false, CategoriaMarketplace: [{ Categoria: { EstaEliminado: false } }] };
  const RUBRO_SIN = { Id: 20n, Descripcion: "Limpieza", EstaEliminado: false, CategoriaMarketplace: [] };
  const RUBRO_DESHAB = { Id: 30n, Descripcion: "Snacks", EstaEliminado: false, CategoriaMarketplace: [{ Categoria: { EstaEliminado: true } }] };
  const art = (id: bigint, RubroId: bigint) => ({
    Id: id, Descripcion: `Artículo ${id}`, EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false, RubroId,
  });
  const publica = (extra: Record<string, unknown> = {}) => ({ articuloIds: [1, 2], configuracion: { visibilidad: "PUBLICA", ...extra } });

  describe("POST", () => {
    it("con categoría válida publica bajo los locks G compartido + T compartido", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 10n), art(2n, 10n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.publicacionArticulo.createMany.mockResolvedValue({ count: 2 });
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);

      const res = await POST(enviar("POST", publica()));

      expect(res.status).toBe(201);
      expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
      expect(db.$transaction).not.toHaveBeenCalled();
      expect(db.rubro.findMany.mock.calls[0][0].where).toEqual({ Id: { in: [10n] }, TenantId: T });
      expect(db.publicacionArticulo.createMany).toHaveBeenCalledTimes(1);
    });

    it("bloquea las filas de los artículos ANTES de leer el rubro y de escribir", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 10n), art(2n, 10n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.publicacionArticulo.createMany.mockResolvedValue({ count: 2 });
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);

      await POST(enviar("POST", { articuloIds: [2, 1], configuracion: { visibilidad: "PUBLICA" } }));

      expect(bloquearArticulos).toHaveBeenCalledWith(expect.anything(), T, [2n, 1n]);
      const lock = vi.mocked(bloquearArticulos).mock.invocationCallOrder[0];
      expect(lock).toBeLessThan(db.articulo.findMany.mock.invocationCallOrder[0]);
      expect(lock).toBeLessThan(db.rubro.findMany.mock.invocationCallOrder[0]);
      expect(lock).toBeLessThan(db.publicacionArticulo.createMany.mock.invocationCallOrder[0]);
    });

    it("SOLO_CLIENTES / PAUSADA no bloquean filas", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 20n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });
      await POST(enviar("POST", { articuloIds: [1], configuracion: { visibilidad: "PAUSADA" } }));
      expect(bloquearArticulos).not.toHaveBeenCalled();
    });

    it("un deadlock o lock vencido al bloquear filas (409 del wrapper) no escribe", async () => {
      vi.mocked(conLocksDeCategorias).mockRejectedValue(
        createError.conflict(MENSAJE_CAMBIO_EN_CURSO, { motivo: "CONCURRENCIA" }),
      );
      const res = await POST(enviar("POST", publica()));
      expect(res.status).toBe(409);
      expect(db.publicacionArticulo.createMany).not.toHaveBeenCalled();
    });

    it("sin categoría responde 400 con mensaje y ruta, y no escribe", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 20n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.rubro.findMany.mockResolvedValue([RUBRO_SIN]);

      const res = await POST(enviar("POST", publica()));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.message).toContain("«Limpieza»");
      expect(json.error.details.ruta).toBe(RUTA_CATEGORIAS);
      expect(db.publicacionArticulo.createMany).not.toHaveBeenCalled();
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it("masivo todo o nada: un rubro sin categoría rechaza el lote entero", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 10n), art(2n, 20n), art(3n, 30n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.rubro.findMany.mockResolvedValue([RUBRO_CON, RUBRO_SIN, RUBRO_DESHAB]);

      const res = await POST(enviar("POST", { articuloIds: [1, 2, 3], configuracion: { visibilidad: "PUBLICA" } }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.message).toContain("«Limpieza»");
      expect(json.error.message).toContain("«Snacks»");
      expect(json.error.message).not.toContain("«Bebidas»");
      expect(db.publicacionArticulo.createMany).not.toHaveBeenCalled();
    });

    it("una categoría deshabilitada tampoco vale", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 30n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.rubro.findMany.mockResolvedValue([RUBRO_DESHAB]);
      expect((await POST(enviar("POST", publica()))).status).toBe(400);
    });

    it("las ya publicadas no se tocan, así que su rubro no se exige", async () => {
      db.articulo.findMany.mockResolvedValue([art(1n, 20n), art(2n, 10n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([{ ArticuloId: 1n, EstaEliminado: false }]);
      db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);

      const res = await POST(enviar("POST", publica()));

      expect(res.status).toBe(201);
      expect(db.rubro.findMany.mock.calls[0][0].where.Id).toEqual({ in: [10n] });
    });

    it.each(["SOLO_CLIENTES", "PAUSADA"])("%s no exige categoría ni toma locks", async (visibilidad) => {
      db.articulo.findMany.mockResolvedValue([art(1n, 20n)]);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      db.publicacionArticulo.createMany.mockResolvedValue({ count: 1 });

      const res = await POST(enviar("POST", { articuloIds: [1], configuracion: { visibilidad } }));

      expect(res.status).toBe(201);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(db.rubro.findMany).not.toHaveBeenCalled();
    });

    it("un lock vencido (409 del wrapper) se devuelve como 409", async () => {
      vi.mocked(conLocksDeCategorias).mockRejectedValue(
        createError.conflict(MENSAJE_CAMBIO_EN_CURSO, { motivo: "CONCURRENCIA" }),
      );
      const res = await POST(enviar("POST", publica()));
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toBe(MENSAJE_CAMBIO_EN_CURSO);
    });
  });

  describe("PATCH masivo de visibilidad", () => {
    const masivo = (visibilidad: string) =>
      PATCH(enviar("PATCH", { ids: [1, 2], cambios: { visibilidad } }));

    it("a PUBLICA con categoría válida actualiza bajo los locks", async () => {
      db.publicacionArticulo.findMany.mockResolvedValue([
        { ArticuloId: 1n, Articulo: { RubroId: 10n } },
        { ArticuloId: 2n, Articulo: { RubroId: 10n } },
      ]);
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);
      db.publicacionArticulo.updateMany.mockResolvedValue({ count: 2 });

      const res = await masivo("PUBLICA");

      expect(await res.json()).toEqual({ actualizadas: 2 });
      expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
      expect(db.publicacionArticulo.updateMany.mock.calls[0][0]).toEqual({
        where: { Id: { in: [1n, 2n] }, TenantId: T, EstaEliminado: false },
        data: { Visibilidad: "PUBLICA" },
      });
    });

    it("todo o nada: si un rubro no tiene categoría responde 400 y no actualiza ninguna", async () => {
      db.publicacionArticulo.findMany.mockResolvedValue([
        { ArticuloId: 1n, Articulo: { RubroId: 10n } },
        { ArticuloId: 2n, Articulo: { RubroId: 20n } },
      ]);
      db.rubro.findMany.mockResolvedValue([RUBRO_CON, RUBRO_SIN]);

      const res = await masivo("PUBLICA");

      expect(res.status).toBe(400);
      expect((await res.json()).error.details.ruta).toBe(RUTA_CATEGORIAS);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it("bloquea las filas y relee: valida el rubro de la lectura posterior al bloqueo", async () => {
      // antes del bloqueo el rubro era válido; ya bloqueado, otro lo había cambiado a uno sin categoría
      db.publicacionArticulo.findMany
        .mockResolvedValueOnce([
          { ArticuloId: 2n, Articulo: { RubroId: 10n } },
          { ArticuloId: 1n, Articulo: { RubroId: 10n } },
        ])
        .mockResolvedValueOnce([
          { ArticuloId: 2n, Articulo: { RubroId: 20n } },
          { ArticuloId: 1n, Articulo: { RubroId: 10n } },
        ]);
      db.rubro.findMany.mockResolvedValue([RUBRO_CON, RUBRO_SIN]);

      const res = await masivo("PUBLICA");

      expect(res.status).toBe(400);
      expect(bloquearArticulos).toHaveBeenCalledTimes(1);
      expect(bloquearArticulos).toHaveBeenCalledWith(expect.anything(), T, [2n, 1n]);
      const orden = vi.mocked(bloquearArticulos).mock.invocationCallOrder[0];
      expect(db.publicacionArticulo.findMany).toHaveBeenCalledTimes(2);
      expect(db.publicacionArticulo.findMany.mock.invocationCallOrder[0]).toBeLessThan(orden);
      expect(db.publicacionArticulo.findMany.mock.invocationCallOrder[1]).toBeGreaterThan(orden);
      expect(db.rubro.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(orden);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it("si el conjunto sigue cambiando y aparecen artículos sin bloquear, los bloquea y relee", async () => {
      db.publicacionArticulo.findMany
        .mockResolvedValueOnce([{ ArticuloId: 1n, Articulo: { RubroId: 10n } }])
        .mockResolvedValueOnce([
          { ArticuloId: 1n, Articulo: { RubroId: 10n } },
          { ArticuloId: 2n, Articulo: { RubroId: 10n } },
        ])
        .mockResolvedValue([
          { ArticuloId: 1n, Articulo: { RubroId: 10n } },
          { ArticuloId: 2n, Articulo: { RubroId: 10n } },
        ]);
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);
      db.publicacionArticulo.updateMany.mockResolvedValue({ count: 2 });

      const res = await masivo("PUBLICA");

      expect(res.status).toBe(200);
      expect(vi.mocked(bloquearArticulos).mock.calls.map((c) => c[2])).toEqual([[1n], [2n]]);
    });

    it("si el conjunto no se estabiliza responde 409 y no actualiza", async () => {
      let n = 0;
      db.publicacionArticulo.findMany.mockImplementation(async () => [
        { ArticuloId: BigInt(++n), Articulo: { RubroId: 10n } },
      ]);
      const res = await masivo("PUBLICA");
      expect(res.status).toBe(409);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it.each(["SOLO_CLIENTES", "PAUSADA"])("%s no exige categoría ni toma locks", async (visibilidad) => {
      await masivo(visibilidad);
      expect(bloquearArticulos).not.toHaveBeenCalled();
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(db.publicacionArticulo.updateMany).toHaveBeenCalledTimes(1);
    });

    it("55P03 del wrapper responde 409", async () => {
      vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict(MENSAJE_CAMBIO_EN_CURSO));
      expect((await masivo("PUBLICA")).status).toBe(409);
    });
  });

  describe("PATCH de una publicación", () => {
    const guardada = {
      Id: 11n, Visibilidad: "PUBLICA", NombreUnidadVenta: "Caja", UnidadesPorBulto: 12, CantidadMinima: 2,
      MultiploVenta: 2, MostrarStock: "RANGO", PermitePedirSinStock: false, DescripcionLarga: null, EstaEliminado: false,
    };
    const hacerPublica = () => PATCH(enviar("PATCH", { id: 11, visibilidad: "PUBLICA" }));
    const actual = (RubroId: bigint) => ({ Id: 11n, ArticuloId: 100n, CantidadMinima: 2, MultiploVenta: 2, Articulo: { RubroId } });

    it("con categoría válida la hace pública bajo los locks", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(actual(10n));
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);
      db.publicacionArticulo.update.mockResolvedValue(guardada);

      const res = await hacerPublica();

      expect(res.status).toBe(200);
      expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
      expect(db.publicacionArticulo.update.mock.calls[0][0].data).toEqual({ Visibilidad: "PUBLICA" });
    });

    it("bloquea la fila del artículo y relee: usa el rubro posterior al bloqueo", async () => {
      db.publicacionArticulo.findFirst
        .mockResolvedValueOnce(actual(10n))
        .mockResolvedValueOnce(actual(20n));
      db.rubro.findMany.mockResolvedValue([RUBRO_SIN]);

      const res = await hacerPublica();

      expect(res.status).toBe(400);
      expect(bloquearArticulos).toHaveBeenCalledWith(expect.anything(), T, [100n]);
      const orden = vi.mocked(bloquearArticulos).mock.invocationCallOrder[0];
      expect(db.publicacionArticulo.findFirst.mock.invocationCallOrder[0]).toBeLessThan(orden);
      expect(db.publicacionArticulo.findFirst.mock.invocationCallOrder[1]).toBeGreaterThan(orden);
      expect(db.rubro.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(orden);
      expect(db.rubro.findMany.mock.calls[0][0].where.Id).toEqual({ in: [20n] });
      expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
    });

    it("sin categoría responde 400 con la ruta y no actualiza", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(actual(20n));
      db.rubro.findMany.mockResolvedValue([RUBRO_SIN]);

      const res = await hacerPublica();

      expect(res.status).toBe(400);
      expect((await res.json()).error.details.ruta).toBe(RUTA_CATEGORIAS);
      expect(db.publicacionArticulo.update).not.toHaveBeenCalled();
    });

    it.each(["SOLO_CLIENTES", "PAUSADA"])("%s no exige categoría ni toma locks", async (visibilidad) => {
      db.publicacionArticulo.findFirst.mockResolvedValue(actual(20n));
      db.publicacionArticulo.update.mockResolvedValue({ ...guardada, Visibilidad: visibilidad });

      const res = await PATCH(enviar("PATCH", { id: 11, visibilidad }));

      expect(res.status).toBe(200);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(bloquearArticulos).not.toHaveBeenCalled();
      expect(db.rubro.findMany).not.toHaveBeenCalled();
    });

    it("editar otros campos de una pública no exige categoría", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(actual(20n));
      db.publicacionArticulo.update.mockResolvedValue(guardada);
      expect((await PATCH(enviar("PATCH", { id: 11, mostrarStock: "EXACTO" }))).status).toBe(200);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
    });

    it("55P03 del wrapper responde 409", async () => {
      vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict(MENSAJE_CAMBIO_EN_CURSO));
      expect((await hacerPublica()).status).toBe(409);
    });
  });

  describe("DELETE: reponer una PUBLICA (PROV-011)", () => {
    const quitada = (Visibilidad: string, RubroId: bigint, extra: Record<string, unknown> = {}) => ({
      Id: 11n,
      ArticuloId: 100n,
      EstaEliminado: true,
      Visibilidad,
      Articulo: { EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false, RubroId },
      ...extra,
    });

    it("con categoría válida repone bajo los locks, con la fila bloqueada antes de releer", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("PUBLICA", 10n));
      db.rubro.findMany.mockResolvedValue([RUBRO_CON]);

      const res = await DELETE(del("?Id=11"));

      expect(await res.json()).toEqual({ success: true, id: 11, quitada: false });
      expect(conLocksDeCategorias).toHaveBeenCalledWith(LOCKS, expect.any(Function));
      expect(bloquearArticulos).toHaveBeenCalledWith(expect.anything(), T, [100n]);
      const orden = vi.mocked(bloquearArticulos).mock.invocationCallOrder[0];
      expect(db.publicacionArticulo.findFirst.mock.invocationCallOrder[1]).toBeGreaterThan(orden);
      expect(db.rubro.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(orden);
      expect(db.publicacionArticulo.updateMany.mock.calls[0][0].where).toEqual({
        Id: 11n, TenantId: T, EstaEliminado: true, Visibilidad: "PUBLICA",
      });
    });

    it("sin categoría responde 400 con mensaje y ruta, y no repone", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("PUBLICA", 20n));
      db.rubro.findMany.mockResolvedValue([RUBRO_SIN]);

      const res = await DELETE(del("?Id=11"));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.message).toContain("«Limpieza»");
      expect(json.error.details.ruta).toBe(RUTA_CATEGORIAS);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it("con la categoría deshabilitada también responde 400", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("PUBLICA", 30n));
      db.rubro.findMany.mockResolvedValue([RUBRO_DESHAB]);
      expect((await DELETE(del("?Id=11"))).status).toBe(400);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it("usa el rubro leído después del bloqueo, no el de la lectura inicial", async () => {
      db.publicacionArticulo.findFirst
        .mockResolvedValueOnce(quitada("PUBLICA", 10n))
        .mockResolvedValueOnce(quitada("PUBLICA", 20n));
      db.rubro.findMany.mockResolvedValue([RUBRO_SIN]);

      expect((await DELETE(del("?Id=11"))).status).toBe(400);
      expect(db.rubro.findMany.mock.calls[0][0].where.Id).toEqual({ in: [20n] });
    });

    it("si ya no estaba quitada al releer, responde 409", async () => {
      db.publicacionArticulo.findFirst
        .mockResolvedValueOnce(quitada("PUBLICA", 10n))
        .mockResolvedValueOnce(quitada("PUBLICA", 10n, { EstaEliminado: false }));
      expect((await DELETE(del("?Id=11"))).status).toBe(409);
      expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
    });

    it.each(["SOLO_CLIENTES", "PAUSADA"])("reponer una %s no exige categoría ni toma locks", async (v) => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada(v, 20n));

      const res = await DELETE(del("?Id=11"));

      expect(res.status).toBe(200);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(bloquearArticulos).not.toHaveBeenCalled();
      expect(db.rubro.findMany).not.toHaveBeenCalled();
      expect(db.publicacionArticulo.updateMany.mock.calls[0][0].where.Visibilidad).toBe(v);
    });

    it("si pasó a PUBLICA entre la lectura y la reposición (sin locks), no pisa: 409", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("SOLO_CLIENTES", 20n));
      db.publicacionArticulo.updateMany.mockResolvedValue({ count: 0 });
      expect((await DELETE(del("?Id=11"))).status).toBe(409);
    });

    it("quitar una PUBLICA activa no valida categoría ni toma locks", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("PUBLICA", 20n, { EstaEliminado: false }));

      const res = await DELETE(del("?Id=11"));

      expect(await res.json()).toEqual({ success: true, id: 11, quitada: true });
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(bloquearArticulos).not.toHaveBeenCalled();
      expect(db.rubro.findMany).not.toHaveBeenCalled();
    });

    it("55P03 / deadlock (409 del wrapper) responde 409", async () => {
      db.publicacionArticulo.findFirst.mockResolvedValue(quitada("PUBLICA", 10n));
      vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict(MENSAJE_CAMBIO_EN_CURSO));
      expect((await DELETE(del("?Id=11"))).status).toBe(409);
    });
  });

  describe("GET: aviso SIN_CATEGORIA", () => {
    const rubro = (extra: Record<string, unknown>) => ({ Descripcion: "Limpieza", EstaEliminado: false, CategoriaMarketplace: [], ...extra });

    it("una PUBLICA sin categoría válida trae el aviso, con el rubro y sin pisar los demás", async () => {
      contextoNormal();
      db.publicacionArticulo.count.mockResolvedValue(1);
      db.publicacionArticulo.findMany.mockResolvedValue([
        publicacion({ Visibilidad: "PUBLICA" }, { Rubro: rubro({}) }),
      ]);

      const fila = (await (await GET(get())).json()).data[0];

      expect(fila.avisos).toEqual([
        { tipo: "SIN_CATEGORIA", texto: expect.stringContaining("«Limpieza»") },
      ]);
    });

    it("la categoría deshabilitada también avisa", async () => {
      contextoNormal();
      db.publicacionArticulo.count.mockResolvedValue(1);
      db.publicacionArticulo.findMany.mockResolvedValue([
        publicacion(
          { Visibilidad: "PUBLICA" },
          { Rubro: rubro({ CategoriaMarketplace: [{ Categoria: { EstaEliminado: true } }] }) },
        ),
      ]);
      const fila = (await (await GET(get())).json()).data[0];
      expect(fila.avisos.map((a: { tipo: string }) => a.tipo)).toEqual(["SIN_CATEGORIA"]);
    });

    it("una PUBLICA con categoría válida no avisa", async () => {
      contextoNormal();
      db.publicacionArticulo.count.mockResolvedValue(1);
      db.publicacionArticulo.findMany.mockResolvedValue([
        publicacion(
          { Visibilidad: "PUBLICA" },
          { Rubro: rubro({ CategoriaMarketplace: [{ Categoria: { EstaEliminado: false } }] }) },
        ),
      ]);
      expect((await (await GET(get())).json()).data[0].avisos).toEqual([]);
    });

    it.each(["SOLO_CLIENTES", "PAUSADA"])("%s sin categoría no avisa", async (Visibilidad) => {
      contextoNormal();
      db.publicacionArticulo.count.mockResolvedValue(1);
      db.publicacionArticulo.findMany.mockResolvedValue([publicacion({ Visibilidad }, { Rubro: rubro({}) })]);
      expect((await (await GET(get())).json()).data[0].avisos).toEqual([]);
    });

    it("el select trae solo la relación del tenant de la sesión", async () => {
      contextoNormal();
      db.publicacionArticulo.count.mockResolvedValue(0);
      db.publicacionArticulo.findMany.mockResolvedValue([]);
      await GET(get());
      const { select } = db.publicacionArticulo.findMany.mock.calls[0][0];
      expect(select.Articulo.select.Rubro.select.CategoriaMarketplace.where).toEqual({ TenantId: T });
    });
  });
});
