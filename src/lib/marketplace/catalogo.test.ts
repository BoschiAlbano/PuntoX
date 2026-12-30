/**
 * Catálogo de la tienda (SPEC-PROV-004: R1 a R6, D5 a D8, D12, D13, D17).
 * Prisma mockeado: se verifica lo que se le pide a la base (los `where` y los
 * `select`) y lo que sale armado.
 */
import { describe, it, expect, vi } from "vitest";
import { armarCatalogo, proveedoresVisibles, type Db } from "./catalogo";

const TIENDA_A = 100n;
const TIENDA_B = 200n;
const NORTE = 7n;
const SUR = 8n;
const DEPOSITO_NORTE = 70n;
const DEPOSITO_SUR = 80n;
const LISTA_MAYORISTA = 11n;
const LISTA_DEFECTO_NORTE = 12n;
const LISTA_SUR = 21n;

const FUTURO = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
const PASADO = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

type Vinculo = {
  TiendaTenantId: bigint;
  ProveedorTenantId: bigint;
  Estado: string;
  MotivoEstado?: string | null;
  Activo?: boolean;
  Eliminado?: boolean;
  Vence?: Date | null;
  Deposito?: bigint | null;
  ListaCliente?: { Id: bigint; Nombre: string; PorDefecto: boolean; EstaEliminado: boolean } | null;
};

const MAYORISTA = { Id: LISTA_MAYORISTA, Nombre: "Mayorista", PorDefecto: false, EstaEliminado: false };

const VINCULOS_BASE: Vinculo[] = [
  {
    TiendaTenantId: TIENDA_A,
    ProveedorTenantId: NORTE,
    Estado: "APROBADO",
    Deposito: DEPOSITO_NORTE,
    ListaCliente: MAYORISTA,
  },
  {
    TiendaTenantId: TIENDA_A,
    ProveedorTenantId: SUR,
    Estado: "SUSPENDIDO",
    MotivoEstado: "Deuda vencida",
    Deposito: DEPOSITO_SUR,
    ListaCliente: null,
  },
  {
    TiendaTenantId: TIENDA_B,
    ProveedorTenantId: NORTE,
    Estado: "APROBADO",
    Deposito: DEPOSITO_NORTE,
    ListaCliente: null,
  },
];

const LISTAS_BASE = [
  { Id: LISTA_MAYORISTA, TenantId: NORTE, Nombre: "Mayorista", PorDefecto: false, EstaEliminado: false },
  { Id: LISTA_DEFECTO_NORTE, TenantId: NORTE, Nombre: "Minorista", PorDefecto: true, EstaEliminado: false },
  { Id: LISTA_SUR, TenantId: SUR, Nombre: "General", PorDefecto: true, EstaEliminado: false },
];

/** Fila de publicación como la devuelve el `select` del catálogo. */
function publicacion(sobre: Record<string, unknown> = {}) {
  return {
    Id: 1n,
    TenantId: NORTE,
    ArticuloId: 500n,
    NombreUnidadVenta: "Caja",
    UnidadesPorBulto: 12,
    CantidadMinima: 2,
    MultiploVenta: 2,
    MostrarStock: "EXACTO",
    DescripcionLarga: null,
    Articulo: {
      Descripcion: "Coca-Cola 500 ml",
      Detalle: "Gaseosa cola en botella",
      Foto: "https://cdn/coca.png",
      CodigoBarra: "7790895000010",
      DescuentaStock: true,
      StockMinimo: "5.00",
      Marca: { Descripcion: "Coca-Cola" },
      Rubro: { Descripcion: "Bebidas" },
      Iva: { Porcentaje: "21.00" },
    },
    ...sobre,
  };
}

type Opciones = {
  vinculos?: Vinculo[];
  listas?: typeof LISTAS_BASE;
  publicaciones?: ReturnType<typeof publicacion>[];
  total?: number;
  precios?: { ArticuloId: bigint; ListaPrecioId: bigint; PrecioFinal: string }[];
  stocks?: {
    ArticuloId: bigint;
    SucursalId: bigint;
    Stock: string;
    CantidadReservada?: string;
    StockMinimo: string | null;
  }[];
  condicionIvaTienda?: string | null;
  marcas?: { Id: bigint; Descripcion: string }[];
  rubros?: { Id: bigint; Descripcion: string }[];
};

function crearDb(opciones: Opciones = {}) {
  const {
    vinculos = VINCULOS_BASE,
    listas = LISTAS_BASE,
    publicaciones = [publicacion()],
    total = publicaciones.length,
    precios = [{ ArticuloId: 500n, ListaPrecioId: LISTA_MAYORISTA, PrecioFinal: "14400.00" }],
    stocks = [{ ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "38.00", StockMinimo: null }],
    condicionIvaTienda = "Monotributo",
    marcas = [{ Id: 1n, Descripcion: "Coca-Cola" }],
    rubros = [{ Id: 2n, Descripcion: "Bebidas" }],
  } = opciones;

  const db = {
    vinculoComercial: {
      // Devuelve solo los vínculos de la tienda y de los estados pedidos, como la base
      findMany: vi.fn(async (args: { where: { TiendaTenantId: bigint; Estado: { in: string[] } } }) =>
        vinculos
          .filter(
            (v) =>
              v.TiendaTenantId === args.where.TiendaTenantId && args.where.Estado.in.includes(v.Estado),
          )
          .map((v) => ({
            ProveedorTenantId: v.ProveedorTenantId,
            PersonaClienteId: 900n,
            SucursalEntregaId: 910n,
            Estado: v.Estado,
            MotivoEstado: v.MotivoEstado ?? null,
            ProveedorTenant: {
              Nombre: `Comercio ${v.ProveedorTenantId}`,
              EstaActivo: v.Activo ?? true,
              EstaEliminado: v.Eliminado ?? false,
              FechaVencimiento: v.Vence === undefined ? FUTURO : v.Vence,
              PerfilProveedor: v.Deposito === null ? null : { DepositoPedidosId: v.Deposito ?? DEPOSITO_NORTE },
            },
            PersonaCliente: { ListaPrecio: v.ListaCliente ?? null },
          })),
      ),
    },
    listaPrecio: {
      findMany: vi.fn(async (args: { where: { TenantId: { in: bigint[] } } }) =>
        listas.filter((l) => args.where.TenantId.in.includes(l.TenantId)),
      ),
    },
    configuracion: {
      // Con TenantId del proveedor es el perfil público; con el de la tienda, su condición de IVA
      findFirst: vi.fn(async (args: { where: { TenantId: bigint } }) => {
        const t = args.where.TenantId;
        if (t === NORTE) {
          return {
            RazonSocial: "Distribuidora Norte SRL",
            NombreFantasia: "Dist. Norte",
            Foto: null,
            Localidad: { Descripcion: "Rosario" },
          };
        }
        if (t === SUR) {
          return { RazonSocial: "Sur SA", NombreFantasia: null, Foto: null, Localidad: null };
        }
        return { CondicionIva: condicionIvaTienda ? { Descripcion: condicionIvaTienda } : null };
      }),
    },
    perfilProveedor: { findUnique: vi.fn().mockResolvedValue({ Descripcion: "Mayorista" }) },
    sucursal: { findFirst: vi.fn() },
    publicacionArticulo: {
      count: vi.fn().mockResolvedValue(total),
      findMany: vi.fn().mockResolvedValue(publicaciones),
    },
    precioLista: { findMany: vi.fn().mockResolvedValue(precios) },
    articuloStock: { findMany: vi.fn().mockResolvedValue(stocks) },
    marca: { findMany: vi.fn().mockResolvedValue(marcas) },
    rubro: { findMany: vi.fn().mockResolvedValue(rubros) },
    promocionProveedor: { findMany: vi.fn().mockResolvedValue([]) },
    promocionCantidad: { findMany: vi.fn().mockResolvedValue([]) },
    cambioPrecioDetalle: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return db;
}

const comoDb = (db: ReturnType<typeof crearDb>) => db as unknown as Db;

/** `where` de la consulta paginada de publicaciones. */
const wherePublicaciones = (db: ReturnType<typeof crearDb>) =>
  db.publicacionArticulo.findMany.mock.calls[0][0].where;

/** Los `OR` por proveedor: el primer elemento del `AND`. */
const orProveedores = (db: ReturnType<typeof crearDb>) => wherePublicaciones(db).AND[0].OR;

describe("proveedoresVisibles", () => {
  it("solo consulta los vínculos APROBADO y SUSPENDIDO de la tienda (D7, R2)", async () => {
    const db = crearDb();
    await proveedoresVisibles(comoDb(db), TIENDA_A);
    const args = db.vinculoComercial.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      TiendaTenantId: TIENDA_A,
      Estado: { in: ["APROBADO", "SUSPENDIDO"] },
    });
  });

  it("PENDIENTE, RECHAZADO, BLOQUEADO y CANCELADO no aparecen", async () => {
    const vinculos = ["PENDIENTE", "RECHAZADO", "BLOQUEADO", "CANCELADO"].map(
      (Estado): Vinculo => ({ TiendaTenantId: TIENDA_A, ProveedorTenantId: NORTE, Estado }),
    );
    const db = crearDb({ vinculos });
    expect(await proveedoresVisibles(comoDb(db), TIENDA_A)).toEqual([]);
    // sin vínculos no hay nada más que leer
    expect(db.listaPrecio.findMany).not.toHaveBeenCalled();
  });

  it("devuelve nombre, perfil, estado, motivo, depósito y la lista del cliente", async () => {
    const db = crearDb();
    const visibles = await proveedoresVisibles(comoDb(db), TIENDA_A);
    expect(visibles).toHaveLength(2);

    const norte = visibles[0];
    expect(norte).toMatchObject({
      proveedorTenantId: 7,
      nombre: "Dist. Norte",
      estadoVinculo: "APROBADO",
      motivoEstado: null,
      disponible: true,
      depositoId: 70,
      lista: { Id: 11, Nombre: "Mayorista" },
    });
    expect(norte.perfil).toMatchObject({ tenantId: 7, localidad: "Rosario" });
    expect(Object.keys(norte).sort()).toEqual(
      ["depositoId", "disponible", "estadoVinculo", "lista", "motivoEstado", "nombre", "perfil", "personaClienteId", "proveedorTenantId", "sucursalVinculoId"].sort(),
    );

    // Sin nombre de fantasía, la razón social; suspendido con su motivo
    expect(visibles[1]).toMatchObject({
      proveedorTenantId: 8,
      nombre: "Sur SA",
      estadoVinculo: "SUSPENDIDO",
      motivoEstado: "Deuda vencida",
      disponible: true,
    });
  });

  it("cliente sin lista: usa la lista por defecto del proveedor (D6, D12)", async () => {
    const db = crearDb();
    const [, sur] = await proveedoresVisibles(comoDb(db), TIENDA_A);
    expect(sur.lista).toEqual({ Id: 21, Nombre: "General" });
    const [norteB] = await proveedoresVisibles(comoDb(db), TIENDA_B);
    expect(norteB.lista).toEqual({ Id: 12, Nombre: "Minorista" });
  });

  it("lista del cliente dada de baja: usa la por defecto (D12)", async () => {
    const vinculos: Vinculo[] = [
      {
        ...VINCULOS_BASE[0],
        ListaCliente: { ...MAYORISTA, EstaEliminado: true },
      },
    ];
    const db = crearDb({ vinculos });
    const [norte] = await proveedoresVisibles(comoDb(db), TIENDA_A);
    expect(norte.lista).toEqual({ Id: 12, Nombre: "Minorista" });
  });

  it("sin lista por defecto, la primera por nombre; sin listas, null (D12)", async () => {
    const sinDefecto = LISTAS_BASE.map((l) => ({ ...l, PorDefecto: false }));
    const db1 = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], ListaCliente: null }], listas: sinDefecto });
    expect((await proveedoresVisibles(comoDb(db1), TIENDA_A))[0].lista).toEqual({ Id: 11, Nombre: "Mayorista" });

    const db2 = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], ListaCliente: null }], listas: [] });
    expect((await proveedoresVisibles(comoDb(db2), TIENDA_A))[0].lista).toBeNull();
  });

  it("las listas se piden solo de los proveedores de la tienda y no eliminadas", async () => {
    const db = crearDb();
    await proveedoresVisibles(comoDb(db), TIENDA_A);
    expect(db.listaPrecio.findMany.mock.calls[0][0].where).toEqual({
      TenantId: { in: [NORTE, SUR] },
      EstaEliminado: false,
    });
  });

  it("suscripción vencida pasada la gracia: disponible = false (D17)", async () => {
    const db = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Vence: PASADO }] });
    expect((await proveedoresVisibles(comoDb(db), TIENDA_A))[0].disponible).toBe(false);
  });

  it("comercio desactivado o eliminado: disponible = false (D17)", async () => {
    const desactivado = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Activo: false }] });
    expect((await proveedoresVisibles(comoDb(desactivado), TIENDA_A))[0].disponible).toBe(false);
    const eliminado = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Eliminado: true }] });
    expect((await proveedoresVisibles(comoDb(eliminado), TIENDA_A))[0].disponible).toBe(false);
  });

  it("sin fecha de vencimiento o en gracia sigue disponible", async () => {
    const sinFecha = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Vence: null }] });
    expect((await proveedoresVisibles(comoDb(sinFecha), TIENDA_A))[0].disponible).toBe(true);
    const enGracia = crearDb({
      vinculos: [{ ...VINCULOS_BASE[0], Vence: new Date(Date.now() - 24 * 60 * 60 * 1000) }],
    });
    expect((await proveedoresVisibles(comoDb(enGracia), TIENDA_A))[0].disponible).toBe(true);
  });

  it("sin depósito de pedidos no está disponible (no hay stock que mostrar)", async () => {
    const db = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Deposito: null }] });
    const [norte] = await proveedoresVisibles(comoDb(db), TIENDA_A);
    expect(norte.depositoId).toBeNull();
    expect(norte.disponible).toBe(false);
  });
});

describe("armarCatalogo: el where de la base", () => {
  it("publicaciones SOLO_CLIENTES, no quitadas, artículo activo, por unidad y no combo (R4)", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    const where = wherePublicaciones(db);
    expect(where.Visibilidad).toEqual({ in: ["SOLO_CLIENTES", "PUBLICA"] });
    expect(where.EstaEliminado).toBe(false);
    expect(where.Articulo).toEqual({ EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false });
  });

  it("un OR por proveedor elegible, con precio en la lista que le toca a la tienda (R2, R3)", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(orProveedores(db)).toEqual([
      { TenantId: NORTE, Articulo: { TenantId: NORTE, Precios: { some: { ListaPrecioId: LISTA_MAYORISTA } } } },
      { TenantId: SUR, Articulo: { TenantId: SUR, Precios: { some: { ListaPrecioId: LISTA_SUR } } } },
    ]);
  });

  it("dos tiendas ven solo a sus proveedores, cada una con su lista", async () => {
    const dbA = crearDb();
    await armarCatalogo(comoDb(dbA), { tiendaTenantId: TIENDA_A });
    const dbB = crearDb();
    await armarCatalogo(comoDb(dbB), { tiendaTenantId: TIENDA_B });
    expect(orProveedores(dbB)).toEqual([
      { TenantId: NORTE, Articulo: { TenantId: NORTE, Precios: { some: { ListaPrecioId: LISTA_DEFECTO_NORTE } } } },
    ]);
    expect(dbA.vinculoComercial.findMany.mock.calls[0][0].where.TiendaTenantId).toBe(TIENDA_A);
    expect(dbB.vinculoComercial.findMany.mock.calls[0][0].where.TiendaTenantId).toBe(TIENDA_B);
  });

  it("una tienda sin vínculos visibles no consulta publicaciones y es sinProveedores", async () => {
    const db = crearDb({ vinculos: [] });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: 999n });
    expect(res.sinProveedores).toBe(true);
    expect(res.data).toEqual([]);
    expect(res.pagination).toEqual({ total: 0, page: 1, limit: 12, totalPages: 0 });
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
  });

  it("un vínculo PENDIENTE no deja ver nada (sinProveedores)", async () => {
    const db = crearDb({
      vinculos: [{ TiendaTenantId: TIENDA_A, ProveedorTenantId: NORTE, Estado: "PENDIENTE" }],
    });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.sinProveedores).toBe(true);
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
  });

  it("un vínculo SUSPENDIDO sí muestra el catálogo (D7)", async () => {
    const db = crearDb({
      vinculos: [{ ...VINCULOS_BASE[1], TiendaTenantId: TIENDA_A }],
      publicaciones: [publicacion({ TenantId: SUR })],
      precios: [{ ArticuloId: 500n, ListaPrecioId: LISTA_SUR, PrecioFinal: "100.00" }],
      stocks: [{ ArticuloId: 500n, SucursalId: DEPOSITO_SUR, Stock: "1.00", StockMinimo: null }],
    });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].proveedor).toEqual({ id: 8, nombre: "Sur SA" });
  });

  it("proveedor sin listas de precios: no entra al OR (D12)", async () => {
    const db = crearDb({ listas: LISTAS_BASE.filter((l) => l.TenantId !== SUR) });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(orProveedores(db)).toHaveLength(1);
    expect(orProveedores(db)[0].TenantId).toBe(NORTE);
    // sigue figurando en el filtro de proveedores
    expect(res.filtros.proveedores.map((p) => p.id)).toEqual([7, 8]);
  });

  it("suscripción bloqueada: sale del OR y figura no disponible en los filtros (D17)", async () => {
    const vinculos: Vinculo[] = [VINCULOS_BASE[0], { ...VINCULOS_BASE[1], Vence: PASADO }];
    const db = crearDb({ vinculos });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(orProveedores(db)).toEqual([
      { TenantId: NORTE, Articulo: { TenantId: NORTE, Precios: { some: { ListaPrecioId: LISTA_MAYORISTA } } } },
    ]);
    expect(res.filtros.proveedores).toEqual([
      { id: 7, nombre: "Dist. Norte", disponible: true },
      { id: 8, nombre: "Sur SA", disponible: false },
    ]);
  });

  it("si ningún proveedor está disponible no consulta publicaciones", async () => {
    const db = crearDb({ vinculos: [{ ...VINCULOS_BASE[0], Vence: PASADO }] });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data).toEqual([]);
    expect(res.sinProveedores).toBe(false);
    expect(res.filtros.proveedores).toEqual([{ id: 7, nombre: "Dist. Norte", disponible: false }]);
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
  });

  it("filtro por proveedor visible: solo ese en el OR", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A, filtros: { proveedorId: 8 } });
    expect(orProveedores(db)).toEqual([
      { TenantId: SUR, Articulo: { TenantId: SUR, Precios: { some: { ListaPrecioId: LISTA_SUR } } } },
    ]);
  });

  it("filtro por un proveedor que la tienda no ve: vacío, sin error ni consulta (R2)", async () => {
    const db = crearDb();
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_B, filtros: { proveedorId: 8 } });
    expect(res.data).toEqual([]);
    expect(res.pagination.total).toBe(0);
    expect(res.sinProveedores).toBe(false);
    // los filtros siguen mostrando los proveedores de la tienda, no el ajeno
    expect(res.filtros.proveedores.map((p) => p.id)).toEqual([7]);
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
    expect(db.publicacionArticulo.count).not.toHaveBeenCalled();
  });

  it("buscador q: descripción, marca o código de barras, sin distinguir mayúsculas", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A, filtros: { q: "coca" } });
    const contiene = { contains: "coca", mode: "insensitive" };
    expect(wherePublicaciones(db).AND[1]).toEqual({
      OR: [
        { Articulo: { Descripcion: contiene } },
        { Articulo: { Marca: { Descripcion: contiene } } },
        { Articulo: { CodigoBarra: contiene } },
      ],
    });
    // el buscador no se mezcla con el OR de proveedores
    expect(wherePublicaciones(db).AND).toHaveLength(2);
  });

  it("sin q no hay condición de búsqueda", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(wherePublicaciones(db).AND).toHaveLength(1);
  });

  it("filtros por marca y rubro van sobre el artículo", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), {
      tiendaTenantId: TIENDA_A,
      filtros: { marcaId: 3, rubroId: 4 },
    });
    expect(wherePublicaciones(db).Articulo).toEqual({
      EstaEliminado: false,
      TipoVenta: "UNIDAD",
      EsCombo: false,
      MarcaId: 3n,
      RubroId: 4n,
    });
  });

  it("orden A-Z por defecto: descripción del artículo y desempate por id", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(db.publicacionArticulo.findMany.mock.calls[0][0].orderBy).toEqual([
      { Articulo: { Descripcion: "asc" } },
      { Id: "asc" },
    ]);
  });

  it("orden nuevos: fecha de publicación descendente (D14)", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A, filtros: { orden: "nuevos" } });
    expect(db.publicacionArticulo.findMany.mock.calls[0][0].orderBy).toEqual([
      { FechaPublicacion: "desc" },
      { Id: "desc" },
    ]);
  });

  it("pagina en la base con skip y take, y calcula las páginas", async () => {
    const db = crearDb({ total: 30 });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A, page: 3, limit: 12 });
    const args = db.publicacionArticulo.findMany.mock.calls[0][0];
    expect(args.skip).toBe(24);
    expect(args.take).toBe(12);
    expect(db.publicacionArticulo.count.mock.calls[0][0].where).toEqual(args.where);
    expect(res.pagination).toEqual({ total: 30, page: 3, limit: 12, totalPages: 3 });
  });

  it("por defecto página 1 y 12 por página", async () => {
    const db = crearDb();
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(db.publicacionArticulo.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 12 });
    expect(res.pagination).toEqual({ total: 1, page: 1, limit: 12, totalPages: 1 });
  });

  it("el select de la publicación es explícito: no pide PrecioCosto ni Ubicacion", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    const select = db.publicacionArticulo.findMany.mock.calls[0][0].select;
    expect(Object.keys(select.Articulo.select).sort()).toEqual(
      ["CodigoBarra", "Descripcion", "Detalle", "DescuentaStock", "Foto", "Iva", "Marca", "Rubro", "StockMinimo"].sort(),
    );
    expect(JSON.stringify(select)).not.toMatch(/PrecioCosto|Ubicacion|ArticuloStock|include/);
  });
});

describe("armarCatalogo: el item (R1)", () => {
  it("trae exactamente la lista cerrada de campos y nada más", async () => {
    const db = crearDb();
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    const item = res.data[0];
    expect(Object.keys(item).sort()).toEqual(
      [
        "alicuotaIva",
        "cambioPrecio",
        "cantidadMinima",
        "codigoBarra",
        "descripcion",
        "descripcionLarga",
        "foto",
        "marca",
        "multiploVenta",
        "precio",
        "precioPorUnidad",
        "precioSinIva",
        "promoCantidad",
        "promocion",
        "proveedor",
        "publicacionId",
        "articuloId",
        "rubro",
        "stock",
        "unidadVenta",
      ].sort(),
    );
    expect(Object.keys(item.proveedor).sort()).toEqual(["id", "nombre"]);
    expect(Object.keys(item.unidadVenta).sort()).toEqual(["nombre", "unidades"]);
    expect(Object.keys(item.stock).sort()).toEqual(["cantidad", "texto", "tipo"]);
    const json = JSON.stringify(res);
    expect(json).not.toMatch(/PrecioCosto|Ubicacion|PorcentajeGanancia/);
  });

  it("caja x 12 con precio de su lista: $14.400 la caja, $1.200 por unidad", async () => {
    const db = crearDb();
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data[0]).toEqual({
      publicacionId: 1,
      articuloId: 500,
      proveedor: { id: 7, nombre: "Dist. Norte" },
      descripcion: "Coca-Cola 500 ml",
      descripcionLarga: "Gaseosa cola en botella",
      foto: "https://cdn/coca.png",
      codigoBarra: "7790895000010",
      marca: "Coca-Cola",
      rubro: "Bebidas",
      alicuotaIva: 21,
      unidadVenta: { nombre: "Caja", unidades: 12 },
      cantidadMinima: 2,
      multiploVenta: 2,
      precio: 14400,
      precioPorUnidad: 1200,
      precioSinIva: null,
      promocion: null,
      promoCantidad: [],
      cambioPrecio: null,
      stock: { tipo: "DISPONIBLE", cantidad: 38, texto: "38 cajas" },
    });
  });

  it("todos los números salen como number (Prisma devuelve Decimal como texto)", async () => {
    const db = crearDb();
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    for (const n of [item.alicuotaIva, item.precio, item.precioPorUnidad, item.publicacionId, item.proveedor.id]) {
      expect(typeof n).toBe("number");
    }
  });

  it("descripción larga: la de la publicación gana sobre el Detalle del artículo", async () => {
    const db = crearDb({ publicaciones: [publicacion({ DescripcionLarga: "  Pack de 12 botellas  " })] });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.descripcionLarga).toBe("Pack de 12 botellas");
  });

  it("sin descripción larga ni detalle, null; sin foto, null", async () => {
    const base = publicacion();
    const db = crearDb({
      publicaciones: [publicacion({ Articulo: { ...base.Articulo, Detalle: null, Foto: "" } })],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.descripcionLarga).toBeNull();
    expect(item.foto).toBeNull();
  });

  it("el precio sale de la lista del proveedor de ese artículo (no de otra lista)", async () => {
    const db = crearDb({
      publicaciones: [publicacion(), publicacion({ Id: 2n, TenantId: SUR, ArticuloId: 600n })],
      precios: [
        { ArticuloId: 500n, ListaPrecioId: LISTA_MAYORISTA, PrecioFinal: "14400.00" },
        { ArticuloId: 600n, ListaPrecioId: LISTA_SUR, PrecioFinal: "600.00" },
      ],
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "38", StockMinimo: null },
        { ArticuloId: 600n, SucursalId: DEPOSITO_SUR, Stock: "9", StockMinimo: null },
      ],
    });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data.map((i) => [i.proveedor.id, i.precio])).toEqual([
      [7, 14400],
      [8, 600],
    ]);
    // el where pide exactamente los pares artículo + lista que corresponden
    expect(db.precioLista.findMany.mock.calls[0][0].where).toEqual({
      OR: [
        { ArticuloId: 500n, ListaPrecioId: LISTA_MAYORISTA },
        { ArticuloId: 600n, ListaPrecioId: LISTA_SUR },
      ],
    });
    expect(db.precioLista.findMany.mock.calls[0][0].select).toEqual({
      ArticuloId: true,
      ListaPrecioId: true,
      PrecioFinal: true,
    });
  });

  it("si no vino el precio de la lista (se borró entre consultas), el artículo no se muestra (R3)", async () => {
    const db = crearDb({
      precios: [{ ArticuloId: 500n, ListaPrecioId: 999n, PrecioFinal: "1.00" }],
    });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data).toEqual([]);
  });

  it("sin publicaciones en la página no pide precios ni stock", async () => {
    const db = crearDb({ publicaciones: [], total: 0 });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.data).toEqual([]);
    expect(db.precioLista.findMany).not.toHaveBeenCalled();
    expect(db.articuloStock.findMany).not.toHaveBeenCalled();
  });
});

describe("armarCatalogo: tienda Responsable Inscripta (Q5)", () => {
  it("RI: precio sin IVA = precio ÷ 1,21", async () => {
    const db = crearDb({ condicionIvaTienda: "Responsable Inscripto" });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.precio).toBe(14400);
    expect(item.precioSinIva).toBe(11900.83);
  });

  it("no RI (monotributo) o sin configuración: precioSinIva es null", async () => {
    const mono = crearDb({ condicionIvaTienda: "Monotributo" });
    expect((await armarCatalogo(comoDb(mono), { tiendaTenantId: TIENDA_A })).data[0].precioSinIva).toBeNull();
    const sin = crearDb({ condicionIvaTienda: null });
    expect((await armarCatalogo(comoDb(sin), { tiendaTenantId: TIENDA_A })).data[0].precioSinIva).toBeNull();
  });

  it("lee la última configuración no eliminada de la tienda", async () => {
    const db = crearDb({ condicionIvaTienda: "Responsable Inscripto" });
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    const llamadas = db.configuracion.findFirst.mock.calls.map((c) => c[0]);
    const deTienda = llamadas.find((a) => a.where.TenantId === TIENDA_A);
    expect(deTienda).toEqual({
      where: { TenantId: TIENDA_A, EstaEliminado: false },
      orderBy: { Id: "desc" },
      select: { CondicionIva: { select: { Descripcion: true } } },
    });
  });
});

describe("armarCatalogo: stock del depósito de pedidos (D5, D13, R6)", () => {
  it("el where de ArticuloStock usa solo la sucursal del depósito de cada proveedor", async () => {
    const db = crearDb({
      publicaciones: [publicacion(), publicacion({ Id: 2n, TenantId: SUR, ArticuloId: 600n })],
      precios: [
        { ArticuloId: 500n, ListaPrecioId: LISTA_MAYORISTA, PrecioFinal: "1" },
        { ArticuloId: 600n, ListaPrecioId: LISTA_SUR, PrecioFinal: "1" },
      ],
    });
    await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    const args = db.articuloStock.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      OR: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, TenantId: NORTE },
        { ArticuloId: 600n, SucursalId: DEPOSITO_SUR, TenantId: SUR },
      ],
    });
    expect(args.select).toEqual({
      ArticuloId: true,
      SucursalId: true,
      Stock: true,
      CantidadReservada: true,
      CantidadEnCalle: true,
      StockMinimo: true,
    });
  });

  it("EXACTO muestra las cajas del depósito y no suma otras sucursales", async () => {
    // El fake devuelve filas de dos sucursales: solo cuenta la del depósito
    const db = crearDb({
      stocks: [
        { ArticuloId: 500n, SucursalId: 71n, Stock: "1000", StockMinimo: null },
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "38", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "DISPONIBLE", cantidad: 38, texto: "38 cajas" });
  });

  it("resta lo reservado por pedidos (R6): 38 de stock y 30 reservadas muestran 8 cajas", async () => {
    const db = crearDb({
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "38", CantidadReservada: "30", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "DISPONIBLE", cantidad: 8, texto: "8 cajas" });
  });

  it("todo reservado: Sin stock", async () => {
    const db = crearDb({
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "38", CantidadReservada: "38", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "SIN_STOCK", texto: "Sin stock" });
  });

  it("reservado de más (stock bajado a mano, D15): Sin stock, nunca un número negativo", async () => {
    const db = crearDb({
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "5", CantidadReservada: "8", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "SIN_STOCK", texto: "Sin stock" });
  });

  it("RANGO: lo reservado hace que queden pocas unidades", async () => {
    const db = crearDb({
      publicaciones: [publicacion({ MostrarStock: "RANGO" })],
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "20", CantidadReservada: "16", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "POCAS", texto: "Pocas unidades" });
  });

  it("artículo que no descuenta stock: lo reservado no cuenta (STOCK-11)", async () => {
    const base = publicacion();
    const db = crearDb({
      publicaciones: [publicacion({ Articulo: { ...base.Articulo, DescuentaStock: false } })],
      stocks: [
        { ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "0", CantidadReservada: "4", StockMinimo: null },
      ],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "DISPONIBLE", texto: "Disponible" });
  });

  it("RANGO: 3 cajas con mínimo 5 del artículo: Pocas unidades, sin cantidad", async () => {
    const db = crearDb({
      publicaciones: [publicacion({ MostrarStock: "RANGO" })],
      stocks: [{ ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "3", StockMinimo: null }],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "POCAS", texto: "Pocas unidades" });
    expect("cantidad" in item.stock).toBe(false);
  });

  it("el mínimo del depósito gana sobre el del artículo (D13)", async () => {
    // Artículo: mínimo 5; depósito: mínimo 2. Con 3 de stock ya no son pocas
    const db = crearDb({
      publicaciones: [publicacion({ MostrarStock: "RANGO" })],
      stocks: [{ ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "3", StockMinimo: "2.00" }],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "DISPONIBLE", texto: "Disponible" });
  });

  it("un mínimo 0 en el depósito (no null) también gana: nunca Pocas unidades", async () => {
    const db = crearDb({
      publicaciones: [publicacion({ MostrarStock: "RANGO" })],
      stocks: [{ ArticuloId: 500n, SucursalId: DEPOSITO_NORTE, Stock: "3", StockMinimo: "0.00" }],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock.tipo).toBe("DISPONIBLE");
  });

  it("sin fila de stock en el depósito: Sin stock", async () => {
    const db = crearDb({ stocks: [] });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "SIN_STOCK", texto: "Sin stock" });
  });

  it("artículo que no descuenta stock: Disponible, sin cantidad aunque sea EXACTO (STOCK-11)", async () => {
    const base = publicacion();
    const db = crearDb({
      publicaciones: [publicacion({ Articulo: { ...base.Articulo, DescuentaStock: false } })],
      stocks: [],
    });
    const [item] = (await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A })).data;
    expect(item.stock).toEqual({ tipo: "DISPONIBLE", texto: "Disponible" });
  });
});

describe("armarCatalogo: filtros disponibles", () => {
  it("devuelve proveedores, marcas y rubros", async () => {
    const db = crearDb({
      marcas: [
        { Id: 1n, Descripcion: "Coca-Cola" },
        { Id: 5n, Descripcion: "Quilmes" },
      ],
      rubros: [{ Id: 2n, Descripcion: "Bebidas" }],
    });
    const res = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA_A });
    expect(res.filtros).toEqual({
      proveedores: [
        { id: 7, nombre: "Dist. Norte", disponible: true },
        { id: 8, nombre: "Sur SA", disponible: true },
      ],
      marcas: [
        { id: 1, nombre: "Coca-Cola" },
        { id: 5, nombre: "Quilmes" },
      ],
      rubros: [{ id: 2, nombre: "Bebidas" }],
    });
    expect(res.sinProveedores).toBe(false);
  });

  it("marcas y rubros salen de los artículos visibles, sin aplicar q, marca ni rubro", async () => {
    const db = crearDb();
    await armarCatalogo(comoDb(db), {
      tiendaTenantId: TIENDA_A,
      filtros: { q: "coca", marcaId: 3, rubroId: 4, proveedorId: 7 },
    });
    const whereMarcas = db.marca.findMany.mock.calls[0][0].where.Articulo.some.Publicacion.is;
    const whereRubros = db.rubro.findMany.mock.calls[0][0].where.Articulo.some.Publicacion.is;
    for (const w of [whereMarcas, whereRubros]) {
      // solo el filtro por proveedor (un único OR) y las condiciones fijas
      expect(w.AND).toEqual([
        { OR: [{ TenantId: NORTE, Articulo: { TenantId: NORTE, Precios: { some: { ListaPrecioId: LISTA_MAYORISTA } } } }] },
      ]);
      expect(w.Articulo).toEqual({ EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false });
      expect(w.Visibilidad).toEqual({ in: ["SOLO_CLIENTES", "PUBLICA"] });
      expect(w.EstaEliminado).toBe(false);
    }
  });
});
