/** Cambios de precio programados que ve la tienda (SPEC-PREC-001 T07: PD10, PD11, D11, C2, C5). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cambiosDeClientes } from "./cambiosDePrecio";
import { armarCatalogo, armarCatalogoGeneral, articulosDeCambioPrecio, type DbGeneral } from "./catalogo";

const TIENDA = 100n;
const NORTE = 7n; // la tienda es cliente, con la lista Mayorista
const EXPLORADO = 9n; // del directorio, sin vínculo
const MAYORISTA = 11n;
const MINORISTA = 12n;
/** Referencia a la columna `PrecioAnterior`, como la da Prisma. */
const REF_ANTERIOR = { campo: "PrecioAnterior" };
const PROHIBIDO = /costo|regla|porcentajeNuevo|porcentajeGanancia|listaPrecio|usuario|interna|minorista/i;

interface Renglon {
  articulo: bigint;
  lista: bigint | null;
  nuevo: string;
  desde: string;
  numero: number;
  estado?: string;
  tenant?: bigint;
  aplicado?: boolean;
}
let renglones: Renglon[] = [];

/** Aplica el `where` y el `orderBy` como la base. */
const findManyDetalle = vi.fn(
  async (a: {
    where: {
      OR: { TenantId: bigint; ListaPrecioId: bigint; ArticuloId: { in: bigint[] }; Cambio: { TenantId: bigint; Estado: string } }[];
    };
  }) =>
    renglones
      .filter((r) =>
        a.where.OR.some(
          (c) =>
            c.TenantId === (r.tenant ?? NORTE) &&
            c.ListaPrecioId === r.lista &&
            c.ArticuloId.in.includes(r.articulo) &&
            c.Cambio.Estado === (r.estado ?? "PROGRAMADO") &&
            !r.aplicado,
        ),
      )
      .sort((x, y) => x.desde.localeCompare(y.desde) || x.numero - y.numero)
      .map((r) => ({
        ArticuloId: r.articulo,
        PrecioNuevo: r.nuevo,
        Cambio: { VigenteDesde: new Date(`${r.desde}T00:00:00Z`) },
      })),
);

const renglon = (extra: Partial<Renglon> = {}): Renglon => ({
  articulo: 500n, lista: MAYORISTA, nuevo: "10800.00", desde: "2027-01-04", numero: 1, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  renglones = [];
});

describe("cambiosDeClientes", () => {
  const db = { cambioPrecioDetalle: { findMany: findManyDetalle } } as never;
  const proximo = async (precioHoy: number | null = 10_000, listaId: bigint | null = MAYORISTA) =>
    (await cambiosDeClientes(db, [{ proveedorTenantId: NORTE, listaId, articuloIds: [500n, 501n] }]))(500, precioHoy);

  it("sube o baja según el precio de hoy, con la fecha sin correrse de día", async () => {
    renglones = [renglon()];
    expect(await proximo()).toEqual({ fecha: "2027-01-04", precio: 10_800, sube: true });
    expect(await proximo(12_000)).toEqual({ fecha: "2027-01-04", precio: 10_800, sube: false });
  });

  it("con dos cambios, el más próximo; el mismo día gana el de mayor número (D8)", async () => {
    renglones = [
      renglon({ desde: "2027-01-10", nuevo: "13000", numero: 1 }),
      renglon({ desde: "2027-01-04", nuevo: "12000", numero: 3 }),
      renglon({ desde: "2027-01-04", nuevo: "11000", numero: 2 }),
    ];
    expect(await proximo()).toMatchObject({ fecha: "2027-01-04", precio: 12_000 });
  });

  it("si el último de una fecha deja el precio de hoy, esa fecha se saltea entera", async () => {
    renglones = [
      renglon({ nuevo: "11000", numero: 1 }),
      renglon({ nuevo: "10000", numero: 2 }),
      renglon({ desde: "2027-01-10", nuevo: "9000", numero: 3 }),
    ];
    expect(await proximo()).toEqual({ fecha: "2027-01-10", precio: 9_000, sube: false });
    renglones.pop();
    expect(await proximo()).toBeNull();
  });

  it("saltea el que deja el mismo precio de hoy, comparando en centavos", async () => {
    renglones = [renglon({ nuevo: "10000.10" }), renglon({ desde: "2027-01-10", nuevo: "10000.11" })];
    expect(await proximo(10_000.1)).toEqual({ fecha: "2027-01-10", precio: 10_000.11, sube: true });
  });

  it.each([
    ["aplicado", { estado: "APLICADO" }],
    ["cancelado", { estado: "CANCELADO" }],
    ["con el renglón ya aplicado", { aplicado: true }],
    ["de otra lista", { lista: MINORISTA }],
    ["del costo", { lista: null }],
    ["de otro comercio", { tenant: 8n }],
  ])("nada con un cambio %s", async (_caso, extra) => {
    renglones = [renglon(extra)];
    expect(await proximo()).toBeNull();
  });

  it("filtra por comercio, lista y estado, y lee solo lo necesario, en una consulta", async () => {
    await proximo();
    expect(findManyDetalle).toHaveBeenCalledTimes(1);
    expect(findManyDetalle).toHaveBeenCalledWith({
      where: {
        AplicadoEn: null,
        OR: [
          {
            TenantId: NORTE,
            ListaPrecioId: MAYORISTA,
            ArticuloId: { in: [500n, 501n] },
            Cambio: { TenantId: NORTE, Estado: "PROGRAMADO" },
          },
        ],
      },
      orderBy: [{ Cambio: { VigenteDesde: "asc" } }, { Cambio: { Numero: "asc" } }, { Id: "asc" }],
      select: { ArticuloId: true, PrecioNuevo: true, Cambio: { select: { VigenteDesde: true } } },
    });
  });

  it("sin lista no consulta; sin precio de hoy no hay cambio", async () => {
    renglones = [renglon()];
    expect(await proximo(10_000, null)).toBeNull();
    expect(findManyDetalle).not.toHaveBeenCalled();
    expect(await proximo(null)).toBeNull();
  });
});

const publicacion = (tenant: bigint, articulo: bigint) => ({
  Id: articulo + 1000n,
  TenantId: tenant,
  ArticuloId: articulo,
  NombreUnidadVenta: "Caja",
  UnidadesPorBulto: 12,
  CantidadMinima: 1,
  MultiploVenta: 1,
  MostrarStock: "RANGO",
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
    CambiosPrecio: [{ PrecioAnterior: "10000.00", PrecioNuevo: "10800.00" }],
  },
});

function crearDb(o: { filas?: ReturnType<typeof publicacion>[]; deposito?: bigint | null; cliente?: boolean } = {}) {
  const filas = o.filas ?? [publicacion(NORTE, 500n), publicacion(NORTE, 501n)];
  const lista = (Id: bigint, TenantId: bigint, PorDefecto: boolean) => ({
    Id, TenantId, Nombre: `Lista ${Id}`, PorDefecto, EstaEliminado: false,
  });
  return {
    vinculoComercial: {
      findMany: vi.fn(async () =>
        o.cliente === false
          ? []
          : [
              {
                ProveedorTenantId: NORTE,
                PersonaClienteId: 55n,
                SucursalEntregaId: 66n,
                Estado: "APROBADO",
                MotivoEstado: null,
                ProveedorTenant: {
                  Nombre: "Norte",
                  EstaActivo: true,
                  EstaEliminado: false,
                  FechaVencimiento: null,
                  PerfilProveedor: { DepositoPedidosId: o.deposito === undefined ? 70n : o.deposito },
                },
                PersonaCliente: { ListaPrecio: lista(MAYORISTA, NORTE, false) },
              },
            ],
      ),
    },
    listaPrecio: {
      findMany: vi.fn(async () => [
        lista(MAYORISTA, NORTE, false), lista(MINORISTA, NORTE, true), lista(31n, EXPLORADO, true),
      ]),
    },
    configuracion: { findFirst: vi.fn(async () => null) },
    perfilProveedor: { findUnique: vi.fn(async () => null) },
    sucursal: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    persona: { findMany: vi.fn(async () => []) },
    zonaRepartoLocalidad: { findMany: vi.fn(async () => []) },
    tenant: {
      findMany: vi.fn(async () => [
        { Id: EXPLORADO, Nombre: "Explorado", PerfilProveedor: { DepositoPedidosId: 90n, PreciosPublicos: "LISTA_POR_DEFECTO" } },
      ]),
    },
    categoriaMarketplace: { findMany: vi.fn(async () => []) },
    publicacionArticulo: {
      count: vi.fn(async (_a: unknown) => filas.length),
      findMany: vi.fn(async (_a: Record<string, unknown>) => filas),
    },
    precioLista: {
      findMany: vi.fn(async (a: { where: { OR: { ArticuloId: bigint; ListaPrecioId: bigint }[] } }) =>
        a.where.OR.map((c) => ({ ...c, PrecioFinal: "10000.00" })),
      ),
    },
    articuloStock: { findMany: vi.fn(async () => []) },
    marca: { findMany: vi.fn(async () => []) },
    rubro: { findMany: vi.fn(async () => []) },
    promocionProveedor: { findMany: vi.fn(async () => []) },
    promocionCantidad: { findMany: vi.fn(async () => []) },
    cambioPrecioDetalle: { findMany: findManyDetalle, fields: { PrecioAnterior: REF_ANTERIOR } },
  };
}
const comoDb = (db: ReturnType<typeof crearDb>) => db as unknown as DbGeneral;

describe("catálogos", () => {
  beforeEach(() => {
    renglones = [
      renglon(),
      renglon({ articulo: 501n, lista: MINORISTA }),
      renglon({ articulo: 501n, lista: null }),
      renglon({ articulo: 600n, lista: 31n, tenant: EXPLORADO }),
    ];
  });

  it("el de proveedores: el cambio de su lista y nada de otra, con una consulta por página", async () => {
    const r = await armarCatalogo(comoDb(crearDb()), { tiendaTenantId: TIENDA });
    expect(r.data.map((i) => i.cambioPrecio)).toEqual([{ fecha: "2027-01-04", precio: 10_800, sube: true }, null]);
    expect(r.data[0].precio).toBe(10_000);
    expect(findManyDetalle).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toMatch(PROHIBIDO);
  });

  it("el general: quien no es cliente no lo recibe ni se consulta", async () => {
    const db = crearDb({ filas: [publicacion(NORTE, 500n), publicacion(EXPLORADO, 600n)] });
    const [cliente, explorado] = (await armarCatalogoGeneral(comoDb(db), { tiendaTenantId: TIENDA })).data;
    expect(cliente).toMatchObject({ relacion: "CLIENTE", cambioPrecio: { precio: 10_800 } });
    expect(explorado.relacion).toBe("NO_CLIENTE");
    expect(explorado).not.toHaveProperty("cambioPrecio");
    expect(findManyDetalle).toHaveBeenCalledTimes(1);
    expect(findManyDetalle.mock.calls[0][0].where.OR.map((c) => c.TenantId)).toEqual([NORTE]);
  });
});

describe("articulosDeCambioPrecio", () => {
  const ver = (db: ReturnType<typeof crearDb>) =>
    articulosDeCambioPrecio(comoDb(db), { tiendaTenantId: TIENDA, proveedorId: 7, cambioId: 30n, page: 3, limit: 10 });

  it("devuelve el antes y el nuevo con campos cerrados", async () => {
    const r = await ver(crearDb());
    expect(r?.total).toBe(2);
    expect(r?.data[0]).toEqual({
      publicacionId: 1500,
      descripcion: "Artículo 500",
      foto: null,
      unidadVenta: { nombre: "Caja", unidades: 12 },
      precioAnterior: 10_000,
      precioNuevo: 10_800,
      sube: true,
    });
  });

  it("pagina en la base lo que ve la tienda y cambia en su lista", async () => {
    const db = crearDb();
    await ver(db);
    const args = db.publicacionArticulo.findMany.mock.calls[0][0] as {
      where: { AND: Record<string, unknown>[] };
      select: { Articulo: { select: { CambiosPrecio: { where: unknown; select: object } } } };
    };
    const enSuLista = {
      TenantId: NORTE,
      CambioId: 30n,
      ListaPrecioId: MAYORISTA,
      OR: [{ Resultado: null }, { Resultado: { not: "OMITIDO" } }],
      // Los que cambian solo el margen no entran ni en la página ni en el total
      NOT: { PrecioNuevo: { equals: REF_ANTERIOR } },
    };
    expect(args).toMatchObject({ skip: 20, take: 10 });
    expect(args.where.AND[0]).toMatchObject({
      EstaEliminado: false,
      Visibilidad: { in: ["SOLO_CLIENTES", "PUBLICA"] },
      Articulo: { EstaEliminado: false },
    });
    expect(args.where.AND[1]).toEqual({ Articulo: { CambiosPrecio: { some: enSuLista } } });
    expect(args.select.Articulo.select.CambiosPrecio.where).toEqual(enSuLista);
    expect(Object.keys(args.select.Articulo.select.CambiosPrecio.select)).toEqual(["PrecioAnterior", "PrecioNuevo"]);
    expect(db.publicacionArticulo.count).toHaveBeenCalledWith({ where: args.where });
    expect(db.publicacionArticulo.findMany).toHaveBeenCalledTimes(1);
  });

  it("quien no es cliente: null y sin consultar artículos; proveedor no disponible: vacío", async () => {
    const db = crearDb({ cliente: false });
    expect(await ver(db)).toBeNull();
    expect(db.publicacionArticulo.findMany).not.toHaveBeenCalled();
    expect(await ver(crearDb({ deposito: null }))).toEqual({ data: [], total: 0 });
  });
});
