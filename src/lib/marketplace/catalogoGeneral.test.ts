/**
 * Catálogo general (SPEC-PROV-011 T11: D12, F2, F3, R3, TIENDA-1).
 * Prisma mockeado: se verifica lo que se le pide a la base y la forma cerrada de lo que sale.
 */
import { describe, it, expect, vi } from "vitest";
import { armarCatalogoGeneral, type DbGeneral } from "./catalogo";

const TIENDA = 100n;
const CLIENTE_ID = 7n;
const EXPLORADO_ID = 9n;
const DEP_CLIENTE = 70n;
const DEP_EXPLORADO = 90n;
const LISTA_CLIENTE = 11n;
const LISTA_EXPLORADO = 31n;

const FUTURO = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

function publicacion(tenant: bigint, sobre: Record<string, unknown> = {}) {
  return {
    Id: tenant === CLIENTE_ID ? 1n : 2n,
    TenantId: tenant,
    ArticuloId: tenant === CLIENTE_ID ? 500n : 600n,
    NombreUnidadVenta: "Caja",
    UnidadesPorBulto: 12,
    CantidadMinima: 2,
    MultiploVenta: 2,
    MostrarStock: "EXACTO",
    DescripcionLarga: null,
    Articulo: {
      Descripcion: "Coca-Cola 500 ml",
      Detalle: "Gaseosa",
      Foto: null,
      CodigoBarra: "7790895000010",
      DescuentaStock: true,
      StockMinimo: "5.00",
      Marca: { Descripcion: "Coca-Cola" },
      Rubro: {
        Descripcion: "Bebidas",
        CategoriaMarketplace: [{ Categoria: { Id: 3n, Nombre: "Bebidas" } }],
      },
      Iva: { Porcentaje: "21.00" },
    },
    ...sobre,
  };
}

type Opciones = {
  preciosPublicos?: "OCULTOS" | "LISTA_POR_DEFECTO";
  publicaciones?: ReturnType<typeof publicacion>[];
  stockExplorado?: string;
  conCliente?: boolean;
  zonas?: bigint[];
};

function crearDb(o: Opciones = {}) {
  const {
    preciosPublicos = "OCULTOS",
    publicaciones = [publicacion(CLIENTE_ID), publicacion(EXPLORADO_ID)],
    stockExplorado = "3.00",
    conCliente = true,
    zonas = [],
  } = o;

  return {
    vinculoComercial: {
      findMany: vi.fn(async () =>
        conCliente
          ? [
              {
                ProveedorTenantId: CLIENTE_ID,
                PersonaClienteId: 900n,
                SucursalEntregaId: 910n,
                Estado: "APROBADO",
                MotivoEstado: null,
                ProveedorTenant: {
                  Nombre: "Comercio 7",
                  EstaActivo: true,
                  EstaEliminado: false,
                  FechaVencimiento: FUTURO,
                  PerfilProveedor: { DepositoPedidosId: DEP_CLIENTE },
                },
                PersonaCliente: { ListaPrecio: null },
              },
            ]
          : [],
      ),
    },
    listaPrecio: {
      findMany: vi.fn(async (args: { where: { TenantId: { in: bigint[] } } }) =>
        [
          { Id: LISTA_CLIENTE, TenantId: CLIENTE_ID, Nombre: "General", PorDefecto: true, EstaEliminado: false },
          { Id: LISTA_EXPLORADO, TenantId: EXPLORADO_ID, Nombre: "General", PorDefecto: true, EstaEliminado: false },
        ].filter((l) => args.where.TenantId.in.includes(l.TenantId)),
      ),
    },
    configuracion: {
      findFirst: vi.fn(async (args: { where: { TenantId: bigint } }) => {
        if (args.where.TenantId === CLIENTE_ID) {
          return { RazonSocial: "Cliente SA", NombreFantasia: "Prov Cliente", Foto: null, Localidad: null };
        }
        if (args.where.TenantId === EXPLORADO_ID) {
          return { RazonSocial: "Explorado SA", NombreFantasia: "Prov Explorado", Foto: null, Localidad: null };
        }
        return { CondicionIva: { Descripcion: "Monotributo" } };
      }),
    },
    perfilProveedor: { findUnique: vi.fn().mockResolvedValue({ Descripcion: "x" }) },
    sucursal: { findFirst: vi.fn() },
    tenant: {
      findMany: vi.fn(async () => [
        {
          Id: EXPLORADO_ID,
          Nombre: "Comercio 9",
          PerfilProveedor: { DepositoPedidosId: DEP_EXPLORADO, PreciosPublicos: preciosPublicos },
        },
      ]),
    },
    zonaReparto: {
      findMany: vi.fn(async () => zonas.map((TenantId) => ({ TenantId }))),
    },
    categoriaMarketplace: {
      findMany: vi.fn().mockResolvedValue([{ Id: 3n, Nombre: "Bebidas" }]),
    },
    publicacionArticulo: {
      count: vi.fn().mockResolvedValue(publicaciones.length),
      findMany: vi.fn().mockResolvedValue(publicaciones),
    },
    precioLista: {
      findMany: vi.fn().mockResolvedValue([
        { ArticuloId: 500n, ListaPrecioId: LISTA_CLIENTE, PrecioFinal: "14400.00" },
        { ArticuloId: 600n, ListaPrecioId: LISTA_EXPLORADO, PrecioFinal: "9000.00" },
      ]),
    },
    articuloStock: {
      findMany: vi.fn().mockResolvedValue([
        { ArticuloId: 500n, SucursalId: DEP_CLIENTE, Stock: "38.00", StockMinimo: null },
        { ArticuloId: 600n, SucursalId: DEP_EXPLORADO, Stock: stockExplorado, StockMinimo: "5.00" },
      ]),
    },
    marca: { findMany: vi.fn() },
    rubro: { findMany: vi.fn() },
    promocionProveedor: { findMany: vi.fn().mockResolvedValue([]) },
    promocionCantidad: { findMany: vi.fn().mockResolvedValue([]) },
    cambioPrecioDetalle: { findMany: vi.fn().mockResolvedValue([]) },
  };
}

const comoDb = (db: ReturnType<typeof crearDb>) => db as unknown as DbGeneral;
const armar = (db: ReturnType<typeof crearDb>, extra: Parameters<typeof armarCatalogoGeneral>[1] extends infer P ? Partial<P> : never = {}) =>
  armarCatalogoGeneral(comoDb(db), { tiendaTenantId: TIENDA, ...extra });

describe("armarCatalogoGeneral: forma de los ítems (R3)", () => {
  it("el cliente ve el ItemCatalogo de siempre con precio y cantidad; el que explora, el ítem cerrado", async () => {
    const r = await armar(crearDb());
    const cliente = r.data.find((i) => i.relacion === "CLIENTE")!;
    const explora = r.data.find((i) => i.relacion === "NO_CLIENTE")!;

    expect(cliente).toMatchObject({ precio: 14400, proveedor: { id: 7, nombre: "Prov Cliente" } });
    expect(Object.keys(cliente.stock).sort()).toEqual(["cantidad", "texto", "tipo"]);

    expect(Object.keys(explora).sort()).toEqual(
      [
        "categoria",
        "descripcion",
        "descripcionLarga",
        "enPromocion",
        "foto",
        "marca",
        "motivoSinReferencia",
        "proveedor",
        "publicacionId",
        "relacion",
        "rubro",
        "stock",
        "unidadVenta",
      ].sort(),
    );
    expect(Object.keys(explora.stock).sort()).toEqual(["texto", "tipo"]);
    expect(Object.keys(explora.proveedor).sort()).toEqual(["id", "nombre"]);
    expect(Object.keys((explora as { unidadVenta: object }).unidadVenta).sort()).toEqual(["nombre", "unidades"]);
    expect(explora.categoria).toEqual({ id: 3, nombre: "Bebidas" });
  });

  it("con OCULTOS el no cliente no recibe precio ni cantidad (JSON sin rastros)", async () => {
    const db = crearDb({ preciosPublicos: "OCULTOS" });
    const r = await armar(db);
    const explora = r.data.find((i) => i.relacion === "NO_CLIENTE")!;
    const json = JSON.stringify(explora);
    expect(json).not.toMatch(/precio/i);
    expect(json).not.toMatch(/cantidad/i);
    expect(json).not.toContain("9000");
    // y ni siquiera se le pidió la lista de precios del proveedor explorado
    const consultado = db.precioLista.findMany.mock.calls[0][0].where.OR as { ListaPrecioId: bigint }[];
    expect(consultado.map((c) => c.ListaPrecioId)).toEqual([LISTA_CLIENTE]);
  });

  it("con LISTA_POR_DEFECTO suma solo precioReferencia, de la lista por defecto del proveedor", async () => {
    const r = await armar(crearDb({ preciosPublicos: "LISTA_POR_DEFECTO" }));
    const explora = r.data.find((i) => i.relacion === "NO_CLIENTE")!;
    expect(explora).toMatchObject({ precioReferencia: 9000 });
    const claves = Object.keys(explora).filter((k) => /precio/i.test(k));
    expect(claves).toEqual(["precioReferencia"]);
  });

  it("sin precio de referencia informa el motivo: ocultos, o sin precio cargado en la lista", async () => {
    const delNoCliente = async (db: ReturnType<typeof crearDb>) =>
      (await armar(db)).data.find((i) => i.relacion === "NO_CLIENTE")!;

    expect(await delNoCliente(crearDb({ preciosPublicos: "OCULTOS" }))).toMatchObject({
      motivoSinReferencia: "OCULTOS",
    });

    const sinPrecio = crearDb({ preciosPublicos: "LISTA_POR_DEFECTO" });
    sinPrecio.precioLista.findMany.mockResolvedValue([]);
    const item = await delNoCliente(sinPrecio);
    expect(item).toMatchObject({ motivoSinReferencia: "NO_CARGADO" });
    expect(item).not.toHaveProperty("precioReferencia");
  });

  it("el cliente vinculado ve el precio de su lista aunque el proveedor oculte los precios", async () => {
    const r = await armar(crearDb({ preciosPublicos: "OCULTOS" }));
    const cliente = r.data.find((i) => i.relacion === "CLIENTE")!;
    expect(cliente).toMatchObject({ precio: 14400 });
    expect(cliente).not.toHaveProperty("precioReferencia");
    expect(cliente).not.toHaveProperty("motivoSinReferencia");
  });

  it("el stock del no cliente es binario: pocas = Disponible, sin stock = Sin stock", async () => {
    const pocas = await armar(crearDb({ stockExplorado: "3.00" }));
    expect(pocas.data.find((i) => i.relacion === "NO_CLIENTE")!.stock).toEqual({
      tipo: "DISPONIBLE",
      texto: "Disponible",
    });
    const sin = await armar(crearDb({ stockExplorado: "0.00" }));
    expect(sin.data.find((i) => i.relacion === "NO_CLIENTE")!.stock).toEqual({
      tipo: "SIN_STOCK",
      texto: "Sin stock",
    });
  });
});

describe("armarCatalogoGeneral: qué se le pide a la base (R1, F2, F3)", () => {
  it("los no clientes salen de R1 (bloqueo y no verificados incluidos) y excluyen a los clientes", async () => {
    const db = crearDb();
    await armar(db);
    const where = db.tenant.findMany.mock.calls[0][0].where as { AND: Record<string, unknown>[] };
    expect(where.AND[0]).toMatchObject({
      Tipo: "PROVEEDOR",
      PerfilProveedor: { is: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true } },
      VinculosComoProveedor: { none: { TiendaTenantId: TIENDA, Estado: "BLOQUEADO" } },
    });
    expect(where.AND[1]).toEqual({ Id: { notIn: [CLIENTE_ID] } });
  });

  it("no cliente: solo PUBLICA y con categoría válida; cliente: SOLO_CLIENTES o PUBLICA sin categoría", async () => {
    const db = crearDb();
    await armar(db);
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR as {
      TenantId: bigint;
      Visibilidad: unknown;
      Articulo: { AND: Record<string, unknown>[] };
    }[];
    const cliente = bloques.find((b) => b.TenantId === CLIENTE_ID)!;
    const explora = bloques.find((b) => b.TenantId === EXPLORADO_ID)!;

    expect(cliente.Visibilidad).toEqual({ in: ["SOLO_CLIENTES", "PUBLICA"] });
    expect(JSON.stringify(cliente.Articulo, (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(
      "CategoriaMarketplace",
    );

    expect(explora.Visibilidad).toBe("PUBLICA");
    const texto = JSON.stringify(explora.Articulo, (_, v) => (typeof v === "bigint" ? String(v) : v));
    expect(texto).toContain("CategoriaMarketplace");
    expect(texto).toContain('"EstaEliminado":false');
  });

  it("un proveedor bloqueado o sin verificar no llega: la base ya no lo devuelve y no hay bloque para él", async () => {
    const db = crearDb();
    db.tenant.findMany.mockResolvedValueOnce([]);
    await armar(db, { filtros: { soloMisProveedores: false } });
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR as { TenantId: bigint }[];
    expect(bloques.map((b) => b.TenantId)).toEqual([CLIENTE_ID]);
  });

  it("sin clientes ni proveedores visibles: vacío y sin consultar publicaciones", async () => {
    const db = crearDb({ conCliente: false });
    db.tenant.findMany.mockResolvedValueOnce([]);
    const r = await armar(db);
    expect(r.data).toEqual([]);
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
  });

  it("'Solo mis proveedores' no consulta el directorio", async () => {
    const db = crearDb();
    await armar(db, { filtros: { soloMisProveedores: true } });
    expect(db.tenant.findMany).not.toHaveBeenCalled();
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR as { TenantId: bigint }[];
    expect(bloques.map((b) => b.TenantId)).toEqual([CLIENTE_ID]);
  });

  it("filtro de categoría y de marca por nombre llegan al where", async () => {
    const db = crearDb();
    await armar(db, { filtros: { categoriaId: 3, marca: " coca-cola " } });
    const where = db.publicacionArticulo.findMany.mock.calls[0][0].where;
    expect(where.Articulo.Marca).toEqual({ is: { Descripcion: { equals: "coca-cola", mode: "insensitive" } } });
    const texto = JSON.stringify(where.AND[0], (_, v) => (typeof v === "bigint" ? String(v) : v));
    expect(texto).toContain('"CategoriaMarketplaceId":"3"');
  });
});

describe("armarCatalogoGeneral: filtros de zona y proveedor", () => {
  it("'Entregan en mi zona' deja solo a los que cubren la localidad", async () => {
    const db = crearDb({ zonas: [EXPLORADO_ID] });
    await armar(db, { localidadId: 55, filtros: { entreganEnMiZona: true } });
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR as { TenantId: bigint }[];
    expect(bloques.map((b) => b.TenantId)).toEqual([EXPLORADO_ID]);
    const zonaWhere = db.zonaReparto.findMany.mock.calls[0][0].where;
    expect(zonaWhere.Localidades).toEqual({ some: { LocalidadId: 55n } });
  });

  it("sin localidad el filtro de zona se ignora y se avisa con zonaDisponible = false (F4)", async () => {
    const db = crearDb();
    const r = await armar(db, { localidadId: null, filtros: { entreganEnMiZona: true } });
    expect(db.zonaReparto.findMany).not.toHaveBeenCalled();
    expect(r.zonaDisponible).toBe(false);
    expect(r.data).toHaveLength(2);
  });

  it("filtrar por un proveedor deja solo su bloque", async () => {
    const db = crearDb();
    await armar(db, { filtros: { proveedorId: 9 } });
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR as { TenantId: bigint }[];
    expect(bloques.map((b) => b.TenantId)).toEqual([EXPLORADO_ID]);
  });
});

describe("armarCatalogoGeneral: paginación y filtros de salida", () => {
  it("24 por defecto y devuelve los proveedores (con su relación) y las categorías habilitadas", async () => {
    const db = crearDb();
    const r = await armar(db);
    expect(db.publicacionArticulo.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 24 });
    expect(r.pagination).toEqual({ total: 2, page: 1, limit: 24, totalPages: 1 });
    expect(r.filtros.proveedores).toEqual([
      { id: 7, nombre: "Prov Cliente", relacion: "CLIENTE" },
      { id: 9, nombre: "Prov Explorado", relacion: "NO_CLIENTE" },
    ]);
    expect(r.filtros.categorias).toEqual([{ id: 3, nombre: "Bebidas" }]);
    expect(db.categoriaMarketplace.findMany.mock.calls[0][0].where).toEqual({ EstaEliminado: false });
  });

  it("un cliente sin precio en su lista no sale (R3 del catálogo de clientes)", async () => {
    const db = crearDb();
    db.precioLista.findMany.mockResolvedValue([]);
    const r = await armar(db);
    expect(r.data.map((i) => i.relacion)).toEqual(["NO_CLIENTE"]);
  });
});

describe("armarCatalogoGeneral: filtro interno articuloIds (SPEC-PROV-012)", () => {
  const condiciones = (db: ReturnType<typeof crearDb>) =>
    db.publicacionArticulo.findMany.mock.calls[0][0].where.AND as Record<string, unknown>[];

  it("suma los artículos sin reemplazar las reglas de visibilidad, en la página y en el total", async () => {
    const db = crearDb();
    await armar(db, { filtros: { articuloIds: [500, 600n] } });
    expect(condiciones(db)).toHaveLength(2);
    expect(condiciones(db)[0]).toHaveProperty("OR");
    expect(condiciones(db)[1]).toEqual({ ArticuloId: { in: [500n, 600n] } });
    expect(db.publicacionArticulo.count.mock.calls[0][0].where.AND).toEqual(condiciones(db));
  });

  it("vacío no trae ninguno; sin el filtro no se agrega la condición", async () => {
    const vacio = crearDb();
    await armar(vacio, { filtros: { articuloIds: [] } });
    expect(condiciones(vacio)[1]).toEqual({ ArticuloId: { in: [] } });

    const sinFiltro = crearDb();
    await armar(sinFiltro);
    expect(condiciones(sinFiltro)).toHaveLength(1);
  });
});
