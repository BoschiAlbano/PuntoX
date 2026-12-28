import { beforeEach, describe, expect, it, vi } from "vitest";
import { armarCatalogoGeneral, articulosDeCambioPrecio } from "./catalogo";
import { contarSinLeer, detalleNovedad, listarNovedades, registrarAccionNovedad } from "./novedades";

vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("./catalogo", () => ({ armarCatalogoGeneral: vi.fn(), articulosDeCambioPrecio: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: () => ({
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x/${bucket}/${path}` } }),
      }),
    },
  }),
}));

const TIENDA = 100n;
const FECHA = new Date("2026-12-20T12:00:00Z");
const CLAVES_ITEM = [
  "cantidadArticulos",
  "fecha",
  "id",
  "imagenUrl",
  "leida",
  "mensaje",
  "proveedor",
  "tipo",
  "titulo",
];

function fila(comunicado: Record<string, unknown> = {}, FechaLectura: Date | null = null) {
  return {
    FechaLectura,
    // Lo que nunca tiene que salir
    Clics: 9,
    Comunicado: {
      Id: 5n,
      Tipo: "AVISO",
      Titulo: "Feriado",
      Mensaje: "No hay reparto",
      ImagenPath: "7/a.webp",
      ArticuloIds: [500n, 501n],
      FechaEnvio: FECHA,
      Automatico: false,
      Audiencia: "CLIENTES",
      AudienciaRefIds: [1n],
      Tenant: {
        Id: 7n,
        Nombre: "Comercio 7",
        Configuraciones: [{ RazonSocial: "Norte SA", NombreFantasia: "Distribuidora Norte", Foto: "logo.png" }],
      },
      ...comunicado,
    },
  };
}

function crearDb() {
  const db = {
    comunicadoDestinatario: {
      count: vi.fn().mockResolvedValue(1),
      findMany: vi.fn().mockResolvedValue([fila()]),
      findFirst: vi.fn().mockResolvedValue(fila()),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    notificacion: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tenant: {
      findMany: vi.fn().mockResolvedValue([
        { Id: 8n, Nombre: "Zeta", Configuraciones: [] },
        { Id: 7n, Nombre: "Comercio 7", Configuraciones: [{ NombreFantasia: "Distribuidora Norte" }] },
      ]),
    },
    vinculoComercial: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  return db;
}

let db: ReturnType<typeof crearDb>;
const comoDb = () => db as never;

beforeEach(() => {
  vi.clearAllMocks();
  db = crearDb();
  vi.mocked(armarCatalogoGeneral).mockResolvedValue({ data: [{ publicacionId: 1 }] } as never);
});

describe("listarNovedades", () => {
  it("pide solo lo recibido por la tienda y no retirado, de lo más nuevo a lo más viejo", async () => {
    await listarNovedades(comoDb(), { tiendaTenantId: TIENDA, page: 2, limit: 10 });
    expect(db.comunicadoDestinatario.findMany.mock.calls[0][0]).toMatchObject({
      where: { TiendaTenantId: TIENDA, Comunicado: { Estado: "ENVIADO" } },
      orderBy: [{ Comunicado: { FechaEnvio: "desc" } }, { ComunicadoId: "desc" }],
      skip: 10,
      take: 10,
    });
  });

  it("los filtros no cambian la cantidad sin leer", async () => {
    await listarNovedades(comoDb(), {
      tiendaTenantId: TIENDA,
      proveedorId: 7,
      tipo: "AVISO",
      sinLeer: true,
      page: 1,
      limit: 10,
    });
    const filtrado = {
      TiendaTenantId: TIENDA,
      Comunicado: { Estado: "ENVIADO", TenantId: 7n, Tipo: "AVISO" },
      FechaLectura: null,
    };
    expect(db.comunicadoDestinatario.findMany.mock.calls[0][0].where).toEqual(filtrado);
    expect(db.comunicadoDestinatario.count.mock.calls.map(([a]) => a.where)).toEqual([
      filtrado,
      { TiendaTenantId: TIENDA, Comunicado: { Estado: "ENVIADO" }, FechaLectura: null },
    ]);
  });

  it("devuelve la forma cerrada, sin audiencia, métricas ni clics", async () => {
    const r = await listarNovedades(comoDb(), { tiendaTenantId: TIENDA, page: 1, limit: 10 });
    expect(Object.keys(r).sort()).toEqual(["data", "filtros", "sinLeer", "total"]);
    expect(Object.keys(r.data[0]).sort()).toEqual(CLAVES_ITEM);
    expect(r.data[0]).toEqual({
      id: 5,
      proveedor: { id: 7, nombre: "Distribuidora Norte", logo: "logo.png" },
      tipo: "AVISO",
      titulo: "Feriado",
      mensaje: "No hay reparto",
      imagenUrl: "https://x/comunicados/7/a.webp",
      fecha: FECHA,
      leida: false,
      cantidadArticulos: 2,
    });
  });

  it("filtros.proveedores: solo quienes le mandaron algo vigente, por nombre", async () => {
    const r = await listarNovedades(comoDb(), { tiendaTenantId: TIENDA, page: 1, limit: 10 });
    expect(r.filtros.proveedores).toEqual([
      { id: 7, nombre: "Distribuidora Norte" },
      { id: 8, nombre: "Zeta" },
    ]);
    expect(db.tenant.findMany.mock.calls[0][0].where).toEqual({
      Comunicados: { some: { Estado: "ENVIADO", Destinatarios: { some: { TiendaTenantId: TIENDA } } } },
    });
  });

  it("no consulta por cada novedad (sin N+1)", async () => {
    db.comunicadoDestinatario.findMany.mockResolvedValue([fila(), fila({ Id: 6n }), fila({ Id: 7n })]);
    await listarNovedades(comoDb(), { tiendaTenantId: TIENDA, page: 1, limit: 10 });
    expect(db.comunicadoDestinatario.findMany).toHaveBeenCalledTimes(1);
    expect(db.tenant.findMany).toHaveBeenCalledTimes(1);
  });
});

it("contarSinLeer cuenta en la base solo lo de la tienda", async () => {
  db.comunicadoDestinatario.count.mockResolvedValue(4);
  expect(await contarSinLeer(comoDb(), TIENDA)).toBe(4);
  expect(db.comunicadoDestinatario.findMany).not.toHaveBeenCalled();
});

describe("detalleNovedad", () => {
  const ver = () => detalleNovedad(comoDb(), { tiendaTenantId: TIENDA, comunicadoId: 5, page: 2, limit: 10 });

  it("trae los artículos del catálogo, cuenta los ocultos y no escribe", async () => {
    const r = await ver();
    expect(armarCatalogoGeneral).toHaveBeenCalledWith(db, {
      tiendaTenantId: TIENDA,
      filtros: { proveedorId: 7, articuloIds: [500n, 501n] },
      limit: 20,
    });
    expect(r).toMatchObject({ id: 5, articulos: [{ publicacionId: 1 }], articulosOcultos: 1, verTodos: false });
    expect(Object.keys(r).sort()).toEqual([...CLAVES_ITEM, "articulos", "articulosOcultos", "cambioPrecio", "esCliente", "verTodos"].sort());
    expect(db.comunicadoDestinatario.updateMany).not.toHaveBeenCalled();
    expect(db.notificacion.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    [1, true],
    [0, false],
  ])("esCliente con %s vínculos aprobados o suspendidos: %s", async (vinculos, esperado) => {
    db.vinculoComercial.count.mockResolvedValue(vinculos);
    expect((await ver()).esCliente).toBe(esperado);
    expect(db.vinculoComercial.count).toHaveBeenCalledWith({
      where: { ProveedorTenantId: 7n, TiendaTenantId: TIENDA, Estado: { in: ["APROBADO", "SUSPENDIDO"] } },
    });
  });

  it("sin artículos enlazados no consulta el catálogo", async () => {
    db.comunicadoDestinatario.findFirst.mockResolvedValue(fila({ ArticuloIds: [], ImagenPath: null }));
    expect(await ver()).toMatchObject({ articulos: [], articulosOcultos: 0, imagenUrl: null });
    expect(armarCatalogoGeneral).not.toHaveBeenCalled();
  });

  it.each([
    ["NUEVO_PRODUCTO", true, true],
    ["NUEVO_PRODUCTO", false, false],
    ["REPOSICION", true, false],
  ])("verTodos con %s y automático %s: %s", async (Tipo, Automatico, esperado) => {
    db.comunicadoDestinatario.findFirst.mockResolvedValue(fila({ Tipo, Automatico }));
    expect((await ver()).verTodos).toBe(esperado);
  });

  describe("cambio de precio (SPEC-PREC-001 D10, Q9, C2, C5)", () => {
    const CambioPrecio = {
      Id: 30n,
      TenantId: 7n,
      VigenteDesde: new Date("2027-01-04T00:00:00Z"),
      Estado: "PROGRAMADO",
      // Lo que nunca tiene que salir
      Regla: { valor: 8 },
      Descripcion: "interna",
      UsuarioId: 77n,
    };
    const con = (cambio: unknown, Tipo = "CAMBIO_PRECIO") =>
      db.comunicadoDestinatario.findFirst.mockResolvedValue(fila({ Tipo, CambioPrecio: cambio }));
    const ARTICULO = { publicacionId: 1, precioAnterior: 100, precioNuevo: 108, sube: true };

    it("suma la fecha, el estado y la tabla paginada, con campos cerrados", async () => {
      con(CambioPrecio);
      vi.mocked(articulosDeCambioPrecio).mockResolvedValue({ data: [ARTICULO], total: 11 } as never);
      expect((await ver()).cambioPrecio).toEqual({
        fecha: "2027-01-04",
        estado: "PROGRAMADO",
        articulos: {
          data: [ARTICULO],
          pagination: { page: 2, limit: 10, total: 11, totalPages: 2, hasNextPage: false, hasPreviousPage: true },
        },
      });
      expect(articulosDeCambioPrecio).toHaveBeenCalledWith(db, {
        tiendaTenantId: TIENDA, proveedorId: 7, cambioId: 30n, page: 2, limit: 10,
      });
      const { select } = db.comunicadoDestinatario.findFirst.mock.calls[0][0].select.Comunicado;
      expect(Object.keys(select.CambioPrecio.select).sort()).toEqual(["Estado", "Id", "TenantId", "VigenteDesde"]);
    });

    it.each(["APLICADO", "CANCELADO"])("dice si está %s", async (Estado) => {
      con({ ...CambioPrecio, Estado });
      vi.mocked(articulosDeCambioPrecio).mockResolvedValue({ data: [], total: 0 });
      expect((await ver()).cambioPrecio?.estado).toBe(Estado);
    });

    it("quien no es cliente la ve sin tabla", async () => {
      con(CambioPrecio);
      vi.mocked(articulosDeCambioPrecio).mockResolvedValue(null);
      expect((await ver()).cambioPrecio).toEqual({ fecha: "2027-01-04", estado: "PROGRAMADO", articulos: null });
    });

    it.each([
      ["manual, sin cambio asociado", null, "CAMBIO_PRECIO"],
      ["de otro comercio", { ...CambioPrecio, TenantId: 8n }, "CAMBIO_PRECIO"],
      ["de otro tipo", CambioPrecio, "AVISO"],
    ])("un comunicado %s sigue como siempre", async (_caso, cambio, tipo) => {
      con(cambio, tipo);
      expect((await ver()).cambioPrecio).toBeNull();
      expect(articulosDeCambioPrecio).not.toHaveBeenCalled();
    });
  });

  it("404 si no la recibió o fue retirada", async () => {
    db.comunicadoDestinatario.findFirst.mockResolvedValue(null);
    await expect(ver()).rejects.toMatchObject({ statusCode: 404 });
    expect(db.comunicadoDestinatario.findFirst.mock.calls[0][0].where).toEqual({
      TiendaTenantId: TIENDA,
      Comunicado: { Estado: "ENVIADO" },
      ComunicadoId: 5n,
    });
  });
});

describe("registrarAccionNovedad", () => {
  const where = { TiendaTenantId: TIENDA, Comunicado: { Estado: "ENVIADO" }, ComunicadoId: 5n };
  const lectura = { where: { ...where, FechaLectura: null }, data: { FechaLectura: FECHA } };
  const registrar = (accion: "LEER" | "CLIC") =>
    registrarAccionNovedad(comoDb(), { tiendaTenantId: TIENDA, comunicadoId: 5, accion, ahora: FECHA });

  it("LEER fija la fecha solo si no la tenía y marca el aviso de esa tienda, en una transacción", async () => {
    await registrar("LEER");
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.comunicadoDestinatario.updateMany.mock.calls).toEqual([[lectura]]);
    expect(db.notificacion.updateMany).toHaveBeenCalledWith({
      where: { TenantId: TIENDA, EntidadTipo: "COMUNICADO_PROVEEDOR", EntidadId: "5", Leida: false },
      data: { Leida: true },
    });
  });

  it("CLIC incrementa en la base y la deja leída", async () => {
    await registrar("CLIC");
    expect(db.comunicadoDestinatario.updateMany.mock.calls).toEqual([
      [{ where, data: { Clics: { increment: 1 } } }],
      [lectura],
    ]);
    expect(db.notificacion.updateMany).toHaveBeenCalledTimes(1);
  });

  it.each(["LEER", "CLIC"] as const)("%s: 404 si no es destinataria, sin tocar el aviso", async (accion) => {
    db.comunicadoDestinatario.count.mockResolvedValue(0);
    db.comunicadoDestinatario.updateMany.mockResolvedValue({ count: 0 });
    await expect(registrar(accion)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.notificacion.updateMany).not.toHaveBeenCalled();
  });
});
