/**
 * Promociones en los catálogos y en la página de promociones de la tienda (SPEC-PROV-013 T09:
 * D2, D12, PD10, PQ3, R8). Prisma con dobles; el cálculo y la lectura de promociones son los reales.
 */
import { describe, it, expect, vi } from "vitest";
import {
  armarCatalogo,
  armarCatalogoGeneral,
  listarPromocionesTienda,
  type DbGeneral,
  type FiltrosCatalogoGeneral,
} from "./catalogo";

const TIENDA = 100n;
const CLIENTE = 7n; // la tienda es cliente
const CLIENTE_2 = 8n; // también es cliente
const EXPLORADO = 9n; // del directorio, sin vínculo
const AHORA = new Date("2026-12-08T15:00:00Z");
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const PROHIBIDO = /audiencia|topeUnidades|unidadesUsadas|unidadesRestantes|personaCliente|sucursalVinculo/i;

const listaDe = (tenant: bigint) => tenant * 10n;
const duenoDe = (articulo: bigint) => articulo / 100n;

/** Los artículos son `tenant * 100 + n`, con el precio de su lista. */
const PRECIOS: Record<string, string> = { "700": "10000", "701": "3600", "800": "500", "900": "9000", "901": "1000" };
const TODOS = Object.keys(PRECIOS).map(BigInt);

const publicacion = (articulo: bigint) => ({
  Id: articulo + 1000n,
  TenantId: duenoDe(articulo),
  ArticuloId: articulo,
  NombreUnidadVenta: "Caja",
  UnidadesPorBulto: 12,
  CantidadMinima: 2,
  MultiploVenta: 1,
  MostrarStock: "EXACTO",
  DescripcionLarga: null,
  Articulo: {
    Descripcion: `Artículo ${articulo}`,
    Detalle: null,
    Foto: null,
    CodigoBarra: String(articulo),
    DescuentaStock: true,
    StockMinimo: "0",
    Marca: { Descripcion: "M" },
    Rubro: { Descripcion: "R", CategoriaMarketplace: [] },
    Iva: { Porcentaje: "21" },
  },
});

const enPromo = (articulo: bigint, PrecioEspecial: string | null = null) => ({
  TenantId: duenoDe(articulo),
  ArticuloId: articulo,
  PrecioEspecial,
  Articulo: { TenantId: duenoDe(articulo) },
});
const promo = (Id: bigint, TenantId: bigint, extra: Record<string, unknown> = {}) => ({
  Id,
  TenantId,
  Nombre: `Promo ${Id}`,
  Tipo: "PORCENTAJE",
  Porcentaje: "20",
  FechaDesde: dia("2026-12-01"),
  FechaHasta: dia("2026-12-13"),
  Audiencia: "CLIENTES",
  AudienciaRefIds: [] as bigint[],
  TopeUnidadesPorPedido: "10",
  TopeUnidadesTotal: "500",
  UnidadesUsadas: "37",
  EstaActiva: true,
  Articulos: [enPromo(TenantId * 100n)],
  ...extra,
});
const ESPECIAL = { Tipo: "PRECIO_ESPECIAL", Porcentaje: null };
const porCantidad = (Articulo: bigint, Cantidad: string, DescuentoPorcentaje: string) => ({
  Id: 1n,
  TenantId: duenoDe(Articulo),
  ArticuloId: Articulo,
  Cantidad,
  DescuentoPorcentaje,
  Articulo: { TenantId: duenoDe(Articulo) },
});

function crearDb(
  o: {
    promos?: ReturnType<typeof promo>[];
    cantidades?: ReturnType<typeof porCantidad>[];
    precios?: "OCULTOS" | "LISTA_POR_DEFECTO";
    articulos?: bigint[];
  } = {},
) {
  const filas = (o.articulos ?? TODOS).map(publicacion);
  const vinculo = (id: bigint) => ({
    ProveedorTenantId: id,
    PersonaClienteId: 55n,
    SucursalEntregaId: 66n,
    Estado: "APROBADO",
    MotivoEstado: null,
    ProveedorTenant: {
      Nombre: `Proveedor ${id}`,
      EstaActivo: true,
      EstaEliminado: false,
      FechaVencimiento: null,
      PerfilProveedor: { DepositoPedidosId: id },
    },
    PersonaCliente: { ListaPrecio: null },
  });
  const db = {
    vinculoComercial: { findMany: vi.fn(async () => [vinculo(CLIENTE), vinculo(CLIENTE_2)]) },
    listaPrecio: {
      findMany: vi.fn(async (a: { where: { TenantId: { in: bigint[] } } }) =>
        a.where.TenantId.in.map((t) => ({
          Id: listaDe(t), TenantId: t, Nombre: "General", PorDefecto: true, EstaEliminado: false,
        })),
      ),
    },
    configuracion: { findFirst: vi.fn(async () => null) },
    perfilProveedor: { findUnique: vi.fn(async () => null) },
    sucursal: { findFirst: vi.fn(), findMany: vi.fn(async () => [{ Id: 66n, LocalidadId: 300n }]) },
    persona: { findMany: vi.fn(async () => []) },
    zonaRepartoLocalidad: { findMany: vi.fn(async () => []) },
    tenant: {
      findMany: vi.fn(async () => [
        {
          Id: EXPLORADO,
          Nombre: "Explorado",
          PerfilProveedor: { DepositoPedidosId: 9n, PreciosPublicos: o.precios ?? "OCULTOS" },
        },
      ]),
    },
    zonaReparto: { findMany: vi.fn() },
    categoriaMarketplace: { findMany: vi.fn(async () => []) },
    publicacionArticulo: {
      count: vi.fn(async (_a: { where: unknown }) => filas.length),
      findMany: vi.fn(async (_a: { where: { AND: { OR: Record<string, unknown>[] }[] } }) => filas),
    },
    precioLista: {
      findMany: vi.fn(
        async (a: { where: { OR: { ListaPrecioId: bigint; ArticuloId: bigint | { in: bigint[] } }[] } }) =>
          a.where.OR.flatMap((c) =>
            (typeof c.ArticuloId === "bigint" ? [c.ArticuloId] : c.ArticuloId.in).map((id) => ({
              TenantId: duenoDe(id),
              ArticuloId: id,
              ListaPrecioId: c.ListaPrecioId,
              PrecioFinal: PRECIOS[String(id)],
              Articulo: { Publicacion: { CantidadMinima: 2 } },
            })),
          ),
      ),
    },
    articuloStock: { findMany: vi.fn(async () => []) },
    marca: { findMany: vi.fn(async () => []) },
    rubro: { findMany: vi.fn(async () => []) },
    promocionProveedor: { findMany: vi.fn(async () => o.promos ?? []) },
    promocionCantidad: { findMany: vi.fn(async () => o.cantidades ?? []) },
    cambioPrecioDetalle: { findMany: vi.fn(async () => []) },
  };
  return db;
}
type Doble = ReturnType<typeof crearDb>;
const comoDb = (db: Doble) => db as unknown as DbGeneral;
const general = (db: Doble, filtros: FiltrosCatalogoGeneral = {}) =>
  armarCatalogoGeneral(comoDb(db), { tiendaTenantId: TIENDA, filtros, ahora: AHORA });
const promociones = (db: Doble, page = 1, limit = 8) =>
  listarPromocionesTienda(comoDb(db), { tiendaTenantId: TIENDA, page, limit, ahora: AHORA });

const cliente = async (db: Doble, publicacionId = 1700) => {
  const item = (await general(db)).data.find((i) => i.publicacionId === publicacionId);
  if (item?.relacion !== "CLIENTE") throw new Error("no es ítem de cliente");
  return item;
};
const explorado = async (db: Doble, publicacionId = 1900) => {
  const item = (await general(db)).data.find((i) => i.publicacionId === publicacionId);
  if (item?.relacion !== "NO_CLIENTE") throw new Error("no es ítem de no cliente");
  return item;
};

describe("ítem de cliente", () => {
  it("suma la promoción con campos cerrados y `precio` sigue siendo el de lista", async () => {
    const item = await cliente(crearDb({ promos: [promo(1n, CLIENTE)] }));
    expect(item.precio).toBe(10000);
    // toEqual fija las claves: ni tope total ni unidades
    expect(item.promocion).toEqual({
      nombre: "Promo 1", precio: 8000, porcentaje: 20, fechaHasta: "2026-12-13", maximoPorPedido: 10,
    });
    expect(item.promoCantidad).toEqual([]);
  });

  it("un precio especial más caro que su lista no es promoción; uno más barato va sin porcentaje", async () => {
    const con = (precio: string) =>
      crearDb({ promos: [promo(1n, CLIENTE, { ...ESPECIAL, Articulos: [enPromo(701n, precio)] })] });
    expect((await cliente(con("3800"), 1701)).promocion).toBeNull();
    expect((await cliente(con("3000"), 1701)).promocion).toMatchObject({ precio: 3000, porcentaje: null });
  });

  it("muestra las promociones por cantidad de menor a mayor", async () => {
    const item = await cliente(
      crearDb({ cantidades: [porCantidad(700n, "12", "15"), porCantidad(700n, "6", "10")] }),
    );
    expect(item.promoCantidad).toEqual([
      { cantidad: 6, porcentaje: 10 },
      { cantidad: 12, porcentaje: 15 },
    ]);
    expect(item.promocion).toBeNull();
  });

  it("si con la cantidad mínima gana la promoción por cantidad, no marca la otra (D6)", async () => {
    const item = await cliente(
      crearDb({ promos: [promo(1n, CLIENTE)], cantidades: [porCantidad(700n, "2", "30")] }),
    );
    expect(item.promocion).toBeNull();
  });

  it("el catálogo de clientes trae lo mismo", async () => {
    vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
    try {
      const db = crearDb({ promos: [promo(1n, CLIENTE)], articulos: [700n, 800n] });
      const r = await armarCatalogo(comoDb(db), { tiendaTenantId: TIENDA });
      expect(r.data[0].promocion).toMatchObject({ precio: 8000 });
      expect(r.data[1].promocion).toBeNull();
      expect(JSON.stringify(r)).not.toMatch(PROHIBIDO);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ítem de quien no es cliente (PQ3)", () => {
  it("con precios ocultos: solo la marca, sin importe ni porcentaje", async () => {
    const item = await explorado(crearDb({ promos: [promo(1n, EXPLORADO)] }));
    expect(item).toMatchObject({ enPromocion: true, motivoSinReferencia: "OCULTOS" });
    expect(JSON.stringify(item)).not.toMatch(/precio|porcentaje|9000|7200|Promo 1/i);
  });

  it("con precios ocultos, un precio especial que no baja no marca", async () => {
    const promos = [promo(1n, EXPLORADO, { ...ESPECIAL, Articulos: [enPromo(900n, "9500")] })];
    expect((await explorado(crearDb({ promos }))).enPromocion).toBe(false);
  });

  it("con precios visibles suma `precioPromocion` solo si baja", async () => {
    const db = crearDb({ precios: "LISTA_POR_DEFECTO", promos: [promo(1n, EXPLORADO)] });
    expect(await explorado(db)).toMatchObject({ precioReferencia: 9000, enPromocion: true, precioPromocion: 7200 });
    const otro = await explorado(db, 1901);
    expect(otro.enPromocion).toBe(false);
    expect(otro).not.toHaveProperty("precioPromocion");
  });

  it("una promoción para una lista no se le muestra", async () => {
    const promos = [promo(1n, EXPLORADO, { Audiencia: "LISTA_PRECIO", AudienciaRefIds: [90n] })];
    expect((await explorado(crearDb({ promos }))).enPromocion).toBe(false);
  });
});

describe("campos cerrados y consultas", () => {
  it("ninguna respuesta dice la audiencia, el tope total ni las unidades", async () => {
    const promos = [promo(1n, CLIENTE), promo(2n, EXPLORADO)];
    for (const precios of ["OCULTOS", "LISTA_POR_DEFECTO"] as const) {
      const json = JSON.stringify([
        await general(crearDb({ promos, precios })),
        await general(crearDb({ promos, precios }), { enPromocion: true }),
        await promociones(crearDb({ promos, precios })),
      ]);
      expect(json).not.toMatch(PROHIBIDO);
    }
  });

  it("sin promociones solo suma las dos lecturas de promociones, sin importar cuántos ítems haya", async () => {
    const db = crearDb();
    await general(db);
    expect(db.promocionProveedor.findMany).toHaveBeenCalledTimes(1);
    expect(db.promocionCantidad.findMany).toHaveBeenCalledTimes(1);
    expect(db.listaPrecio.findMany).toHaveBeenCalledTimes(1);
    expect(db.precioLista.findMany).toHaveBeenCalledTimes(1);
    expect(db.persona.findMany).not.toHaveBeenCalled();
  });
});

describe("filtro 'En promoción'", () => {
  it("filtra en la base por los artículos que bajan, cada uno en el bloque de su proveedor", async () => {
    const db = crearDb({
      promos: [
        // 701 no baja: el especial es más caro que su lista
        promo(1n, CLIENTE, { ...ESPECIAL, Articulos: [enPromo(700n, "9000"), enPromo(701n, "3800")] }),
        promo(2n, EXPLORADO),
      ],
    });
    await general(db, { enPromocion: true });
    const { where } = db.publicacionArticulo.findMany.mock.calls[0][0];
    const bloques = where.AND[0].OR;
    expect(bloques.map((b) => [b.TenantId, b.ArticuloId])).toEqual([
      [CLIENTE, { in: [700n] }],
      [EXPLORADO, { in: [900n] }],
    ]);
    // El total sale del mismo filtro: la paginación es la de la base
    expect(db.publicacionArticulo.count.mock.calls[0][0].where).toEqual(where);
  });

  it("si nada baja, vacío y sin consultar publicaciones", async () => {
    const db = crearDb();
    const r = await general(db, { enPromocion: true });
    expect(r).toMatchObject({ data: [], pagination: { total: 0, totalPages: 0 } });
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
  });

  it("sin el filtro (o en false) los bloques no llevan artículos", async () => {
    const db = crearDb({ promos: [promo(1n, CLIENTE)] });
    await general(db, { enPromocion: false });
    const bloques = db.publicacionArticulo.findMany.mock.calls[0][0].where.AND[0].OR;
    expect(bloques).toHaveLength(3);
    expect(bloques.every((b) => !("ArticuloId" in b))).toBe(true);
  });
});

describe("listarPromocionesTienda (D12)", () => {
  it("una fila por promoción, primero la que termina antes, con forma cerrada", async () => {
    const db = crearDb({
      articulos: [700n, 701n, 800n],
      promos: [
        promo(1n, CLIENTE, { Articulos: [enPromo(700n), enPromo(701n)] }),
        promo(2n, CLIENTE_2, { ...ESPECIAL, FechaHasta: dia("2026-12-10"), Articulos: [enPromo(800n, "400")] }),
      ],
    });
    const r = await promociones(db);
    expect(r.total).toBe(2);
    expect(r.data[0]).toEqual({
      id: 2,
      proveedor: { id: 8, nombre: "Proveedor 8" },
      nombre: "Promo 2",
      tipo: "PRECIO_ESPECIAL",
      porcentaje: null,
      fechaHasta: "2026-12-10",
      cantidadArticulos: 1,
      articulos: [
        {
          publicacionId: 1800,
          articuloId: 800,
          descripcion: "Artículo 800",
          foto: null,
          unidadVenta: { nombre: "Caja", unidades: 12 },
          precio: 500,
          precioPromocion: 400,
        },
      ],
    });
    expect(r.data[1]).toMatchObject({ id: 1, porcentaje: 20, cantidadArticulos: 2 });
    // Solo sus proveedores: ni consulta el directorio
    expect(db.tenant.findMany).not.toHaveBeenCalled();
  });

  it("muestra hasta 4 artículos y cuenta todos", async () => {
    const ids = [700n, 701n, 702n, 703n, 704n];
    for (const id of ids.slice(2)) PRECIOS[String(id)] = "100";
    const r = await promociones(
      crearDb({ articulos: ids, promos: [promo(1n, CLIENTE, { Articulos: ids.map((id) => enPromo(id)) })] }),
    );
    expect(r.data[0].cantidadArticulos).toBe(5);
    expect(r.data[0].articulos).toHaveLength(4);
  });

  it("no sale si la tienda no ve ninguno de sus artículos, y pide las reglas de visibilidad", async () => {
    const db = crearDb({ articulos: [], promos: [promo(1n, CLIENTE)] });
    expect(await promociones(db)).toEqual({ data: [], total: 0 });
    expect(db.publicacionArticulo.findMany.mock.calls[0][0].where.AND).toMatchObject([
      { EstaEliminado: false, Visibilidad: { in: ["SOLO_CLIENTES", "PUBLICA"] } },
      { OR: [{ TenantId: CLIENTE, ArticuloId: { in: [700n] } }] },
    ]);
  });

  it("pagina, y un artículo en dos promociones cuenta solo en la que se aplica (D5)", async () => {
    const promos = [
      promo(1n, CLIENTE, { Porcentaje: "15" }),
      promo(2n, CLIENTE),
      promo(3n, CLIENTE_2, { FechaHasta: dia("2026-12-20") }),
    ];
    const r1 = await promociones(crearDb({ promos, articulos: [700n, 800n] }), 1, 1);
    const r2 = await promociones(crearDb({ promos, articulos: [700n, 800n] }), 2, 1);
    expect([r1.total, r1.data.map((p) => p.id), r2.data.map((p) => p.id)]).toEqual([2, [2], [3]]);
  });
});
