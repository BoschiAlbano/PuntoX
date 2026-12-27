import { describe, expect, it, vi } from "vitest";
import { calcularTramos } from "./promociones";
import {
  promocionesDeCliente,
  promocionesPorProveedor,
  type ClientePromociones,
  type DbPromocionesVigentes,
} from "./promocionesVigentes";

const PROV = 1n;
const OTRO = 2n;
const AHORA = new Date("2026-12-08T15:00:00Z");
const dia = (d: string) => new Date(`${d}T00:00:00Z`);

const articulo = (ArticuloId: bigint, TenantId = PROV, PrecioEspecial: string | null = null) => ({
  TenantId, ArticuloId, PrecioEspecial, Articulo: { TenantId },
});
const promo = (Id: bigint, extra: object = {}) => ({
  Id,
  TenantId: PROV,
  Nombre: `Promo ${Id}`,
  Tipo: "PORCENTAJE",
  Porcentaje: "20",
  FechaDesde: dia("2026-12-07"),
  FechaHasta: dia("2026-12-13"),
  Audiencia: "CLIENTES",
  AudienciaRefIds: [] as bigint[],
  TopeUnidadesPorPedido: null,
  TopeUnidadesTotal: null,
  UnidadesUsadas: "0",
  EstaActiva: true,
  Articulos: [articulo(10n)],
  ...extra,
});
const cantidad = (Id: bigint, ArticuloId: bigint, TenantId = PROV, dueno = TenantId) => ({
  Id, TenantId, ArticuloId, Cantidad: "6", DescuentoPorcentaje: "10", Articulo: { TenantId: dueno },
});

function armar(d: {
  promos?: object[];
  cantidades?: object[];
  zonas?: object[];
  personas?: object[];
  sucursales?: object[];
} = {}) {
  const tabla = (filas: object[] = []) => ({ findMany: vi.fn().mockResolvedValue(filas) });
  const mocks = {
    promocionProveedor: tabla(d.promos),
    promocionCantidad: tabla(d.cantidades),
    zonaRepartoLocalidad: tabla(d.zonas),
    persona: tabla(d.personas ?? [{ Id: 9n, TenantId: PROV, LocalidadId: 200n }]),
    sucursal: tabla(d.sucursales ?? [{ Id: 4n, LocalidadId: 100n }]),
  };
  return { mocks, db: mocks as unknown as DbPromocionesVigentes };
}

/** Con vínculo: su sucursal está en la localidad 100 y su persona en la 200. */
const CON_VINCULO: ClientePromociones = { personaClienteId: 9, listaId: 50, sucursalVinculoId: 4 };
const SIN_PUNTOX: ClientePromociones = { ...CON_VINCULO, sucursalVinculoId: null };

async function ids(d: Parameters<typeof armar>[0], cliente = CON_VINCULO, ahora = AHORA) {
  const r = await promocionesDeCliente(armar(d).db, {
    proveedorTenantId: 1, cliente, articuloIds: [10], ahora,
  });
  return r.get(10)!.promociones.map((x) => x.id);
}

describe("promocionesDeCliente: audiencia (D2)", () => {
  it("todos los clientes: no lee localidad ni zonas", async () => {
    const { db, mocks } = armar({ promos: [promo(1n)] });
    const r = await promocionesDeCliente(db, {
      proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [10], ahora: AHORA,
    });
    expect(r.get(10)!.promociones).toHaveLength(1);
    expect(mocks.persona.findMany).not.toHaveBeenCalled();
    expect(mocks.sucursal.findMany).not.toHaveBeenCalled();
    expect(mocks.zonaRepartoLocalidad.findMany).not.toHaveBeenCalled();
  });

  const porLocalidad = [
    promo(1n, { Audiencia: "LOCALIDADES", AudienciaRefIds: [100n] }),
    promo(2n, { Audiencia: "LOCALIDADES", AudienciaRefIds: [200n] }),
  ];
  it("localidad: la sucursal del vínculo le gana a la persona", async () => {
    expect(await ids({ promos: porLocalidad })).toEqual([1]);
  });
  it("sin localidad en la sucursal, o sin PuntoX, vale la persona", async () => {
    expect(await ids({ promos: porLocalidad, sucursales: [{ Id: 4n, LocalidadId: null }] })).toEqual([2]);
    expect(await ids({ promos: porLocalidad }, SIN_PUNTOX)).toEqual([2]);
  });
  it("no toma la localidad de una persona de otro comercio", async () => {
    const personas = [{ Id: 9n, TenantId: OTRO, LocalidadId: 200n }];
    expect(await ids({ promos: porLocalidad, personas }, SIN_PUNTOX)).toEqual([]);
  });

  it("zona: cada promoción con sus zonas, activas y del proveedor", async () => {
    const promos = [
      promo(1n, { Audiencia: "ZONAS", AudienciaRefIds: [7n] }),
      promo(2n, { Audiencia: "ZONAS", AudienciaRefIds: [8n] }),
      promo(3n, { Audiencia: "ZONAS", AudienciaRefIds: [] }),
    ];
    const zonas = [
      { TenantId: PROV, ZonaId: 7n, LocalidadId: 100n },
      { TenantId: PROV, ZonaId: 8n, LocalidadId: 200n },
      { TenantId: OTRO, ZonaId: 8n, LocalidadId: 100n },
    ];
    expect(await ids({ promos, zonas })).toEqual([1]);
    expect(await ids({ promos, zonas }, SIN_PUNTOX)).toEqual([2]);

    const { db, mocks } = armar({ promos, zonas });
    await promocionesDeCliente(db, {
      proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [10], ahora: AHORA,
    });
    expect(mocks.zonaRepartoLocalidad.findMany.mock.calls[0][0].where).toEqual({
      OR: [{ TenantId: PROV, ZonaId: { in: [7n, 8n] }, Zona: { TenantId: PROV, EstaEliminado: false } }],
    });
  });

  it("lista: la efectiva, también sin PuntoX", async () => {
    const promos = [
      promo(1n, { Audiencia: "LISTA_PRECIO", AudienciaRefIds: [50n] }),
      promo(2n, { Audiencia: "LISTA_PRECIO", AudienciaRefIds: [51n] }),
    ];
    expect(await ids({ promos })).toEqual([1]);
    expect(await ids({ promos }, { ...SIN_PUNTOX, listaId: 51 })).toEqual([2]);
    expect(await ids({ promos }, { ...SIN_PUNTOX, listaId: null })).toEqual([]);
  });
});

describe("promocionesDeCliente: vigencia y pertenencia", () => {
  it("filtra en la base por comercio, borrado, interruptor y fecha argentina", async () => {
    const { db, mocks } = armar();
    // 23:30 del 13/12 en Argentina: en UTC ya es 14
    await promocionesDeCliente(db, {
      proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [10, 10n, 11],
      ahora: new Date("2026-12-14T02:30:00Z"),
    });
    const { where, select } = mocks.promocionProveedor.findMany.mock.calls[0][0];
    const articulos = {
      TenantId: { in: [PROV] },
      Articulo: { TenantId: { in: [PROV] }, EstaEliminado: false },
      ArticuloId: { in: [10n, 11n] },
    };
    expect(where).toEqual({
      EstaEliminado: false,
      EstaActiva: true,
      FechaDesde: { lte: dia("2026-12-13") },
      FechaHasta: { gte: dia("2026-12-13") },
      OR: [
        { TenantId: { in: [PROV] }, Audiencia: { in: ["CLIENTES", "LOCALIDADES", "ZONAS", "LISTA_PRECIO"] } },
        { TenantId: { in: [] }, Audiencia: "CLIENTES" },
      ],
      Articulos: { some: articulos },
    });
    expect(select.Articulos.where).toEqual(articulos);
    expect(mocks.promocionCantidad.findMany.mock.calls[0][0].where).toEqual({
      TenantId: { in: [PROV] },
      ArticuloId: { in: [10n, 11n] },
      EstaActiva: true,
      Articulo: { TenantId: { in: [PROV] } },
    });
  });

  it("el último día vale hasta las 23:59 de Argentina", async () => {
    expect(await ids({ promos: [promo(1n)] }, CON_VINCULO, new Date("2026-12-14T02:59:00Z"))).toEqual([1]);
    expect(await ids({ promos: [promo(1n)] }, CON_VINCULO, new Date("2026-12-14T03:00:00Z"))).toEqual([]);
  });

  it("agotada o pausada, nunca", async () => {
    const promos = [
      promo(1n, { TopeUnidadesTotal: "500", UnidadesUsadas: "500" }),
      promo(2n, { EstaActiva: false }),
    ];
    expect(await ids({ promos })).toEqual([]);
  });

  it("descarta promociones y artículos de otro comercio", async () => {
    const promos = [
      promo(1n, { TenantId: OTRO }),
      promo(2n, { Articulos: [articulo(10n, OTRO)] }),
      promo(3n, { Articulos: [{ ...articulo(10n), Articulo: { TenantId: OTRO } }] }),
    ];
    const r = await promocionesDeCliente(armar({ promos, cantidades: [cantidad(5n, 10n, PROV, OTRO)] }).db, {
      proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [10], ahora: AHORA,
    });
    expect(r.get(10)).toEqual({ promociones: [], promosCantidad: [] });
  });

  it("devuelve los datos listos para calcularTramos, y vacío para el que no tiene", async () => {
    const { db } = armar({
      promos: [
        promo(1n, { TopeUnidadesPorPedido: "10", TopeUnidadesTotal: "500", UnidadesUsadas: "120.5" }),
        promo(2n, { Tipo: "PRECIO_ESPECIAL", Porcentaje: null, Articulos: [articulo(10n, PROV, "9500")] }),
      ],
      cantidades: [cantidad(5n, 10n)],
    });
    const r = await promocionesDeCliente(db, {
      proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [10, 11], ahora: AHORA,
    });
    expect(r.get(11)).toEqual({ promociones: [], promosCantidad: [] });
    expect(r.get(10)).toEqual({
      promociones: [
        {
          id: 1, nombre: "Promo 1", fechaHasta: "2026-12-13", tipo: "PORCENTAJE", porcentaje: 20,
          precioEspecial: null, topePorPedido: 10, unidadesRestantes: 379.5,
        },
        {
          id: 2, nombre: "Promo 2", fechaHasta: "2026-12-13", tipo: "PRECIO_ESPECIAL", porcentaje: null,
          precioEspecial: 9500, topePorPedido: null, unidadesRestantes: null,
        },
      ],
      promosCantidad: [{ id: 5, cantidad: 6, porcentaje: 10 }],
    });
    const tramos = calcularTramos({ precioLista: 10_000, cantidad: 12, ...r.get(10)! });
    expect(tramos.map((t) => [t.cantidad, t.precioUnitario])).toEqual([[10, 8_000], [2, 9_000]]);
  });

  it("sin artículos no consulta", async () => {
    const { db, mocks } = armar();
    const r = await promocionesDeCliente(db, { proveedorTenantId: 1, cliente: CON_VINCULO, articuloIds: [] });
    expect(r.size).toBe(0);
    expect(mocks.promocionProveedor.findMany).not.toHaveBeenCalled();
    expect(mocks.promocionCantidad.findMany).not.toHaveBeenCalled();
  });
});

describe("promocionesPorProveedor (catálogo)", () => {
  it("quien no es cliente ve solo las de todos los clientes, sin las de cantidad (PQ3)", async () => {
    const { db, mocks } = armar({
      promos: [
        promo(1n),
        promo(2n, { Audiencia: "LISTA_PRECIO", AudienciaRefIds: [50n] }),
        promo(3n, { Audiencia: "LOCALIDADES", AudienciaRefIds: [100n] }),
      ],
    });
    const r = await promocionesPorProveedor(db, {
      proveedores: [{ proveedorTenantId: 1, cliente: null }], articuloIds: [10], ahora: AHORA,
    });
    expect(r.get(1)!.get(10)!.promociones.map((x) => x.id)).toEqual([1]);
    expect(mocks.promocionProveedor.findMany.mock.calls[0][0].where.OR).toContainEqual({
      TenantId: { in: [PROV] }, Audiencia: "CLIENTES",
    });
    expect(mocks.promocionCantidad.findMany).not.toHaveBeenCalled();
  });

  it("varios proveedores: cada uno con su cliente y una sola consulta por tabla", async () => {
    const { db, mocks } = armar({
      promos: [
        promo(1n, { Audiencia: "LOCALIDADES", AudienciaRefIds: [100n] }),
        promo(2n, { TenantId: OTRO, Audiencia: "LOCALIDADES", AudienciaRefIds: [100n], Articulos: [articulo(20n, OTRO)] }),
        promo(3n, { TenantId: OTRO, Audiencia: "LISTA_PRECIO", AudienciaRefIds: [60n], Articulos: [articulo(20n, OTRO)] }),
        promo(4n, { TenantId: 3n, Articulos: [articulo(30n, 3n)] }),
      ],
      cantidades: [cantidad(5n, 20n, OTRO)],
      personas: [
        { Id: 9n, TenantId: PROV, LocalidadId: 200n },
        { Id: 19n, TenantId: OTRO, LocalidadId: 300n },
      ],
    });
    const r = await promocionesPorProveedor(db, {
      proveedores: [
        { proveedorTenantId: 1, cliente: CON_VINCULO },
        { proveedorTenantId: 2, cliente: { personaClienteId: 19, listaId: 60, sucursalVinculoId: null } },
        { proveedorTenantId: 3, cliente: null },
        { proveedorTenantId: 4, cliente: null },
      ],
      articuloIds: [10, 20, 30],
      ahora: AHORA,
    });
    const plano = [...r].map(([t, m]) => [t, [...m].map(([a, x]) => [a, x.promociones.map((y) => y.id)])]);
    expect(plano).toEqual([[1, [[10, [1]]]], [2, [[20, [3]]]], [3, [[30, [4]]]], [4, []]]);
    expect(r.get(2)!.get(20)!.promosCantidad).toHaveLength(1);
    for (const tabla of [mocks.promocionProveedor, mocks.promocionCantidad, mocks.persona, mocks.sucursal]) {
      expect(tabla.findMany).toHaveBeenCalledTimes(1);
    }
  });

  it("sin artículos devuelve todas las vigentes, con nombre y fecha de fin", async () => {
    const { db, mocks } = armar({ promos: [promo(1n, { Articulos: [articulo(10n), articulo(11n)] })] });
    const r = await promocionesPorProveedor(db, {
      proveedores: [{ proveedorTenantId: 1, cliente: CON_VINCULO }], ahora: AHORA,
    });
    expect([...r.get(1)!.keys()]).toEqual([10, 11]);
    expect(r.get(1)!.get(11)!.promociones[0]).toMatchObject({ nombre: "Promo 1", fechaHasta: "2026-12-13" });
    expect(mocks.promocionProveedor.findMany.mock.calls[0][0].where.Articulos.some).not.toHaveProperty("ArticuloId");
    expect(mocks.promocionCantidad.findMany).not.toHaveBeenCalled();
  });

  it("sin proveedores no consulta", async () => {
    const { db, mocks } = armar();
    expect((await promocionesPorProveedor(db, { proveedores: [] })).size).toBe(0);
    expect(mocks.promocionProveedor.findMany).not.toHaveBeenCalled();
  });
});
