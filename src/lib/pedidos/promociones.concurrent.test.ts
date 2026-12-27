/**
 * SPEC-PROV-013 T12 (R6, D4, PQ4): tope de las promociones del proveedor contra PostgreSQL de
 * prueba, con las funciones reales de pedidos y promociones. Solo se simulan los avisos.
 *
 * SE SALTEA salvo que exista `PEDIDOS_DB_TESTS=1`, para que `pnpm test` nunca toque la base. Con
 * autorización, y con la base por el puerto 5432 (por el 6543 la latencia vence los locks):
 *
 *   PEDIDOS_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/pedidos/promociones.concurrent.test.ts
 *
 * Datos: un proveedor y dos tiendas con un nombre único por corrida. Al terminar se borran, también
 * si algo falla, siempre por los ids de esos comercios, y se comprueba que no quedó nada.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "../../../prisma/generated/prisma";
import { ErrorCode } from "@/lib/errors/types";
import { fechaArgentina, fechaStringADb, sumarDias } from "@/lib/utils/rangoFechas";
import type { PromocionInput } from "@/lib/validations/promociones.schema";

const ACTIVO = process.env.PEDIDOS_DB_TESTS === "1";
const TIMEOUT = 90_000;

type Pausa = null | (() => Promise<void>);
/** Puntos donde un pedido se puede frenar, con su transacción abierta. */
const { pausas } = vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.PEDIDOS_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=10&pool_timeout=30`;
  }
  return { pausas: { calculado: null as Pausa, guardado: null as Pausa } };
});
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
}));
// Con los precios calculados y todavía sin guardar los renglones
vi.mock("@/lib/reparto/contexto", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/reparto/contexto")>();
  return {
    ...real,
    fechaParaPedido: async (...args: Parameters<typeof real.fechaParaPedido>) => {
      await pausas.calculado?.();
      return real.fechaParaPedido(...args);
    },
  };
});
// Con los renglones guardados y todavía sin descontar el tope
vi.mock("@/lib/pedidos/topePromocion", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/pedidos/topePromocion")>();
  return {
    ...real,
    descontarTope: async (...args: Parameters<typeof real.descontarTope>) => {
      await pausas.guardado?.();
      return real.descontarTope(...args);
    },
  };
});

let prisma: typeof import("@/DB/prisma").default;
let pedidos: typeof import("@/lib/pedidos/crearPedido");
let promociones: typeof import("@/lib/promociones/promociones");
let tope: typeof import("@/lib/pedidos/topePromocion");
let handleError: typeof import("@/lib/errors/handler").handleError;

const PREFIJO = "PROV-013 concurrencia";
/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `${PREFIJO} ${Date.now().toString(36)}`;
const PRECIO = 100;
const PRECIO_PROMO = 80;
const STOCK = 1_000;

const F = {
  proveedor: 0n,
  deposito: 0n,
  tiendas: [] as { id: bigint; sucursal: bigint }[],
  articulos: [] as bigint[],
};

// --- datos --------------------------------------------------------------------

async function crearComercios() {
  const [plan, localidad, iva, condicionIva] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
  ]);
  await prisma.$transaction(
    async (tx) => {
      const crear = async (sufijo: string, Tipo: "PROVEEDOR" | "TIENDA") => {
        const { Id: id } = await tx.tenant.create({
          data: { Nombre: `${COMERCIO} ${sufijo}`, Tipo, PlanId: plan.Id, OnboardingCompleto: true },
        });
        const { Id: sucursal } = await tx.sucursal.create({
          data: { TenantId: id, Nombre: "Central", EsPrincipal: true },
        });
        return { id, sucursal };
      };
      const proveedor = await crear("proveedor", "PROVEEDOR");
      const TenantId = proveedor.id;
      const comun = { TenantId, EstaEliminado: false };
      F.proveedor = TenantId;
      F.deposito = proveedor.sucursal;
      await tx.perfilProveedor.create({ data: { TenantId, DepositoPedidosId: F.deposito } });
      const lista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Lista", PorDefecto: true } });

      for (const n of [1, 2]) {
        const tienda = await crear(`tienda ${n}`, "TIENDA");
        F.tiendas.push(tienda);
        const { Id } = await tx.persona.create({
          data: {
            ...comun, Nombre: `Cliente ${n}`, Apellido: "PROV-013", Direccion: "Prueba",
            LocalidadId: localidad.Id,
          },
        });
        await tx.persona_Cliente.create({
          data: {
            Id, CondicionIvaId: condicionIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
            MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
          },
        });
        await tx.vinculoComercial.create({
          data: {
            ProveedorTenantId: TenantId, TiendaTenantId: tienda.id, PersonaClienteId: Id,
            SucursalEntregaId: tienda.sucursal, Estado: "APROBADO", Origen: "SOLICITUD",
          },
        });
      }

      const catalogo = { ...comun, Descripcion: "PROV-013" };
      const marca = await tx.marca.create({ data: catalogo });
      const rubro = await tx.rubro.create({ data: catalogo });
      const unidad = await tx.unidadMedida.create({ data: catalogo });
      for (const n of [1, 2]) {
        const { Id: ArticuloId } = await tx.articulo.create({
          data: {
            ...comun, MarcaId: marca.Id, RubroId: rubro.Id, UnidadMedidaId: unidad.Id, IvaId: iva.Id,
            Codigo: n, CodigoBarra: `PROV013-${n}`, Descripcion: `Artículo PROV-013 ${n}`,
            ActivarLimiteVenta: false, LimiteVenta: 0, ActivarHoraVenta: false,
            HoraLimiteVentaDesde: new Date(0), HoraLimiteVentaHasta: new Date(0),
            PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0, VencimientoDias: 0,
          },
        });
        F.articulos.push(ArticuloId);
        await tx.precioLista.create({
          data: { TenantId, ArticuloId, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: PRECIO },
        });
        await tx.articuloStock.create({ data: { TenantId, ArticuloId, SucursalId: F.deposito, Stock: STOCK } });
        await tx.publicacionArticulo.create({ data: { TenantId, ArticuloId, PermitePedirSinStock: true } });
      }
    },
    { timeout: 60_000, maxWait: 20_000 },
  );
}

/** Borra pedidos y promociones de esos proveedores. Los renglones van antes: apuntan a la promoción (Restrict). */
async function borrarMovimientos(ids: bigint[]) {
  if (ids.length === 0 || ids.some((id) => !id)) throw new Error("Faltan los comercios de prueba");
  const where = { TenantId: { in: ids } };
  const ProveedorTenantId = { in: ids };
  await prisma.pedidoB2BEvento.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId } });
  await prisma.promocionProveedorArticulo.deleteMany({ where });
  await prisma.promocionProveedor.deleteMany({ where });
  await prisma.promocionCantidad.deleteMany({ where });
}

async function limpiar() {
  await borrarMovimientos([F.proveedor]);
  await prisma.articuloStock.updateMany({
    where: { TenantId: F.proveedor },
    data: { Stock: STOCK, CantidadReservada: 0 },
  });
}

/** Borra los comercios de ESTA corrida, por su nombre único, y comprueba que no quede nada. */
async function borrarComercios() {
  const deLaCorrida = { Nombre: { startsWith: `${COMERCIO} ` } };
  const ids = (await prisma.tenant.findMany({ where: deLaCorrida, select: { Id: true } })).map((t) => t.Id);
  if (ids.length === 0) return;
  const where = { TenantId: { in: ids } };
  const deCliente = { Persona: where };
  const ProveedorTenantId = { in: ids };

  await borrarMovimientos(ids);
  await prisma.notificacion.deleteMany({ where });
  await prisma.vinculoComercial.deleteMany({ where: { ProveedorTenantId } });
  await prisma.publicacionArticulo.deleteMany({ where });
  await prisma.precioLista.deleteMany({ where });
  await prisma.articuloStock.deleteMany({ where });
  await prisma.articulo.deleteMany({ where });
  await prisma.marca.deleteMany({ where });
  await prisma.rubro.deleteMany({ where });
  await prisma.unidadMedida.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.persona_Cliente.deleteMany({ where: deCliente });
  await prisma.persona.deleteMany({ where });
  await prisma.listaPrecio.deleteMany({ where });
  await prisma.sucursal.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { Id: { in: ids }, ...deLaCorrida } });

  // Las tablas con clave al comercio no pueden tener restos si se borró; se cuentan las que no la tienen
  const restos = {
    comercios: await prisma.tenant.count({ where: deLaCorrida }),
    pedidos: await prisma.pedidoB2B.count({ where: { ProveedorTenantId } }),
    eventos: await prisma.pedidoB2BEvento.count({ where }),
    renglones: await prisma.detallePedidoB2B.count({ where: { ArticuloId: { in: F.articulos } } }),
    promociones: await prisma.promocionProveedor.count({ where }),
    articulosDePromocion: await prisma.promocionProveedorArticulo.count({ where }),
  };
  expect(restos, "quedaron datos de prueba").toEqual({
    comercios: 0, pedidos: 0, eventos: 0, renglones: 0, promociones: 0, articulosDePromocion: 0,
  });
}

// --- acciones y lecturas --------------------------------------------------------

interface Resultado<T = unknown> {
  status: number;
  code?: string;
  message?: string;
  valor?: T;
}

const deadlocks: string[] = [];
/** Lo que sigue corriendo si un caso falla: hay que esperarlo antes de limpiar. */
const enCurso = new Set<Promise<unknown>>();

function esDeadlock(error: unknown): boolean {
  const { code, message, meta } = error as { code?: string; message?: string; meta?: unknown };
  return code === "P2034" || /40P01|deadlock/i.test(`${code} ${message} ${JSON.stringify(meta)}`);
}

/**
 * Corre la operación y responde como la ruta (`handleError` real). Si venció la espera de un lock
 * no hubo escrituras: reintenta, como haría la persona, para comprobar qué garantiza la spec. Un
 * deadlock responde lo mismo, así que se anota aparte y hace fallar el caso.
 */
function correr<T>(fn: () => Promise<T>): Promise<Resultado<T>> {
  const intentar = async (reintentos: number): Promise<Resultado<T>> => {
    try {
      return { status: 200, valor: await fn() };
    } catch (error) {
      if (esDeadlock(error)) deadlocks.push(String(error));
      const res = handleError(error);
      const { code, message, details } = (await res.json()).error;
      if (details?.motivo === "CONCURRENCIA" && reintentos > 0) return intentar(reintentos - 1);
      return { status: res.status, code, message };
    }
  };
  const promesa = intentar(2);
  enCurso.add(promesa);
  void promesa.finally(() => enCurso.delete(promesa));
  return promesa;
}

type Renglones = [articulo: number, cantidad: number][];

const enviar = (tienda: number, renglones: Renglones, totalVisto: number) =>
  correr(() =>
    pedidos.enviarPedido(prisma, {
      tiendaTenantId: F.tiendas[tienda].id,
      usuarioId: 0,
      proveedorId: F.proveedor,
      renglones: renglones.map(([i, cantidad]) => ({ articuloId: Number(F.articulos[i]), cantidad })),
      condicionPago: "CONTRA_ENTREGA",
      sucursalEntregaId: F.tiendas[tienda].sucursal,
      totalVisto,
    }),
  );
/** Pide 5 del primer artículo, viendo el precio con promoción. */
const enviarCinco = (tienda = 0) => enviar(tienda, [[0, 5]], 5 * PRECIO_PROMO);

const cancelar = (tienda: number, pedidoId: number) =>
  correr(() =>
    pedidos.cancelarPedido(prisma, { pedidoId, tiendaTenantId: F.tiendas[tienda].id, usuarioId: 0 }),
  );
const rechazar = (pedidoId: number) =>
  correr(() =>
    pedidos.rechazarPedido(prisma, {
      pedidoId, proveedorTenantId: F.proveedor, usuarioId: 0, motivo: "Prueba de concurrencia",
    }),
  );

const NOMBRE_PROMO = "PROV-013 promo";
/** 20 % vigente desde ayer, para que cambiar de día durante la corrida no moleste. */
const fechas = () => {
  const hoy = fechaArgentina(new Date());
  return { desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, 5) };
};

async function crearPromo(p: { articulos?: number[]; total?: number; porPedido?: number } = {}): Promise<bigint> {
  const { desde, hasta } = fechas();
  const { Id } = await prisma.promocionProveedor.create({
    data: {
      TenantId: F.proveedor, Nombre: NOMBRE_PROMO, Tipo: "PORCENTAJE", Porcentaje: 20,
      FechaDesde: fechaStringADb(desde), FechaHasta: fechaStringADb(hasta), Audiencia: "CLIENTES",
      TopeUnidadesTotal: p.total, TopeUnidadesPorPedido: p.porPedido,
      Articulos: {
        create: (p.articulos ?? [0]).map((i) => ({ TenantId: F.proveedor, ArticuloId: F.articulos[i] })),
      },
    },
  });
  return Id;
}

const conPromociones = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
  correr(() => promociones.enTransaccion(F.proveedor, fn));
const ids = (promocionId: bigint) => ({ proveedorTenantId: F.proveedor, promocionId });

const bajarTope = (promocionId: bigint, topeTotal: number) => {
  const { desde, hasta } = fechas();
  const datos: PromocionInput = {
    nombre: NOMBRE_PROMO, tipo: "PORCENTAJE", porcentaje: 20, fechaDesde: desde, fechaHasta: hasta,
    audiencia: "CLIENTES", audienciaRefIds: [], topePorPedido: null, topeTotal,
    articulos: [{ articuloId: String(F.articulos[0]), precioEspecial: null }],
  };
  return conPromociones((tx) => promociones.editarPromocion(tx, { ...ids(promocionId), usuarioId: 0n }, datos));
};
const pausar = (promocionId: bigint) =>
  conPromociones((tx) => promociones.cambiarPromocion(tx, ids(promocionId), "PAUSAR"));
const borrar = (promocionId: bigint) =>
  conPromociones((tx) => promociones.borrarPromocion(tx, ids(promocionId)));

const leerPromo = (Id: bigint) =>
  prisma.promocionProveedor.findUniqueOrThrow({ where: { Id, TenantId: F.proveedor } });
const usadas = async (id: bigint) => Number((await leerPromo(id)).UnidadesUsadas);
const contarPedidos = (tienda: number) =>
  prisma.pedidoB2B.count({ where: { ProveedorTenantId: F.proveedor, TiendaTenantId: F.tiendas[tienda].id } });

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const estados = (rs: Resultado[]) => rs.map((r) => r.status).sort();

/** Lo que vale siempre: las usadas son las de los pedidos vivos, sin pasar el tope. */
async function verificarInvariantes() {
  const promos = await prisma.promocionProveedor.findMany({
    where: { TenantId: F.proveedor },
    include: {
      DetallesPedido: {
        where: { Pedido: { Estado: { notIn: ["CANCELADO", "RECHAZADO", "ANULADO"] } } },
        select: { CantidadPedida: true },
      },
    },
  });
  for (const p of promos) {
    const pedidas = p.DetallesPedido.reduce((suma, d) => suma + Number(d.CantidadPedida), 0);
    expect(Number(p.UnidadesUsadas), "usadas distintas de las pedidas").toBe(pedidas);
    if (p.TopeUnidadesTotal !== null) {
      expect(pedidas, "se pasó el tope total").toBeLessThanOrEqual(Number(p.TopeUnidadesTotal));
    }
    if (p.EstaEliminado) expect(p.DetallesPedido, "pedido con una promoción borrada").toHaveLength(0);
  }
  const [stock, renglones] = await Promise.all([
    prisma.articuloStock.aggregate({ _sum: { CantidadReservada: true }, where: { TenantId: F.proveedor } }),
    prisma.detallePedidoB2B.aggregate({
      _sum: { CantidadReservada: true },
      where: { Pedido: { ProveedorTenantId: F.proveedor } },
    }),
  ]);
  expect(Number(stock._sum.CantidadReservada), "la reserva no coincide con los pedidos").toBe(
    Number(renglones._sum.CantidadReservada ?? 0),
  );
}

/** Pide 5 y, con el pedido frenado en `momento`, corre `durante`. Devuelve el resultado del pedido. */
async function pedirFrenandoEn(momento: keyof typeof pausas, durante: () => Promise<void>) {
  let soltar!: () => void;
  const suelto = new Promise<void>((r) => (soltar = r));
  let avisarFrenado!: () => void;
  const frenado = new Promise<"frenado">((r) => (avisarFrenado = () => r("frenado")));
  pausas[momento] = () => {
    pausas[momento] = null;
    avisarFrenado();
    return suelto;
  };
  const pedido = enviarCinco();
  try {
    const primero = await Promise.race([frenado, pedido]);
    if (primero !== "frenado") throw new Error(`El pedido terminó sin frenarse: ${JSON.stringify(primero)}`);
    await durante();
  } finally {
    pausas[momento] = null;
    soltar();
  }
  return pedido;
}

// --------------------------------------------------------------------------------

describe.skipIf(!ACTIVO)("PROV-013 T12: tope de las promociones en PostgreSQL de prueba", { timeout: TIMEOUT }, () => {
  let conectado = false;

  beforeAll(async () => {
    if (process.env.DATABASE_URL?.startsWith("postgresql://test:test@localhost:5432/test")) {
      throw new Error("DATABASE_URL es el valor por defecto de los tests: cargá el .env de la base de prueba");
    }
    ({ default: prisma } = await import("@/DB/prisma"));
    conectado = true;
    pedidos = await import("@/lib/pedidos/crearPedido");
    promociones = await import("@/lib/promociones/promociones");
    tope = await import("@/lib/pedidos/topePromocion");
    ({ handleError } = await import("@/lib/errors/handler"));
    const restos = await prisma.tenant.findMany({
      where: { Nombre: { startsWith: `${PREFIJO} ` } },
      select: { Id: true, Nombre: true },
    });
    if (restos.length > 0) console.warn("Restos de una corrida cortada (no se tocan):", restos);
    await crearComercios();
  }, TIMEOUT);

  beforeEach(async () => {
    deadlocks.length = 0;
    pausas.calculado = pausas.guardado = null;
    await Promise.allSettled([...enCurso]);
    await limpiar();
  }, TIMEOUT);

  afterEach(async () => {
    expect(deadlocks, "hubo un deadlock").toEqual([]);
    await verificarInvariantes();
  }, TIMEOUT);

  afterAll(async () => {
    if (!conectado) return;
    try {
      await Promise.allSettled([...enCurso]);
      await borrarComercios();
    } finally {
      await prisma.$disconnect();
    }
  }, TIMEOUT);

  it("con tope de 5, dos tiendas piden 5 a la vez: una sola lleva la promoción", async () => {
    for (let ronda = 0; ronda < 2; ronda++) {
      if (ronda > 0) await limpiar();
      const promo = await crearPromo({ total: 5 });

      const rs = await Promise.all([enviarCinco(0), enviarCinco(1)]);

      expect(estados(rs)).toEqual([200, 409]);
      const perdedora = rs.findIndex((r) => r.status === 409);
      expect(rs[perdedora].code).toBe(ErrorCode.PRECIOS_CAMBIARON);
      expect(rs[1 - perdedora].valor).toMatchObject({ estado: "PENDIENTE", total: 5 * PRECIO_PROMO });
      expect(await contarPedidos(perdedora)).toBe(0);
      expect(await contarPedidos(1 - perdedora)).toBe(1);
      expect(await usadas(promo)).toBe(5);
    }
  });

  // Los pedidos de un proveedor se serializan por su número: esto prueba la condición de R6 sola
  it("la condición de la base alcanza por sí sola para no pasar el tope", async () => {
    const promo = await crearPromo({ total: 5 });
    const descontar = () =>
      correr(() =>
        prisma.$transaction((tx) =>
          tope.descontarTope(tx, {
            proveedorTenantId: F.proveedor,
            usos: [{ promocionId: promo, cantidad: 2 }],
          }),
        ),
      );

    const rs = await Promise.all([descontar(), descontar(), descontar(), descontar()]);

    expect(estados(rs)).toEqual([200, 200, 409, 409]);
    expect(await usadas(promo)).toBe(4);
    // Se descontó sin pedidos: se saca para que valgan los invariantes
    await limpiar();
  });

  it("dos promociones en pedidos cruzados, al enviar y al cancelar: sin deadlock", async () => {
    const a = await crearPromo({ articulos: [0] });
    const b = await crearPromo({ articulos: [1] });
    const cruzados = () =>
      Promise.all([
        enviar(0, [[0, 2], [1, 3]], 5 * PRECIO_PROMO),
        enviar(1, [[1, 3], [0, 2]], 5 * PRECIO_PROMO),
      ]);
    const cancelarLos = (rs: Awaited<ReturnType<typeof cruzados>>) =>
      Promise.all(rs.map((r, tienda) => cancelar(tienda, r.valor!.id)));

    const primeros = await cruzados();
    expect(estados(primeros)).toEqual([200, 200]);
    expect([await usadas(a), await usadas(b)]).toEqual([4, 6]);

    const [segundos, cancelados] = await Promise.all([cruzados(), cancelarLos(primeros)]);
    expect(estados([...segundos, ...cancelados])).toEqual([200, 200, 200, 200]);
    expect([await usadas(a), await usadas(b)]).toEqual([4, 6]);

    expect(estados(await cancelarLos(segundos))).toEqual([200, 200]);
    expect([await usadas(a), await usadas(b)]).toEqual([0, 0]);
  });

  it.each([
    { caso: "cancelar dos veces", otra: (id: number) => cancelar(0, id) },
    { caso: "cancelar y rechazar", otra: rechazar },
  ])("$caso a la vez devuelve las unidades una sola vez", async ({ otra }) => {
    const promo = await crearPromo({ total: 10 });
    // El segundo pedido queda vivo: si se devolviera dos veces, bajaría de 5
    const [r] = await Promise.all([enviarCinco(0), enviarCinco(1)]);
    expect(await usadas(promo)).toBe(10);

    const rs = await Promise.all([cancelar(0, r.valor!.id), otra(r.valor!.id)]);

    expect(estados(rs)).toEqual([200, 409]);
    expect(await usadas(promo)).toBe(5);
  });

  describe("cambiar la promoción mientras entra un pedido", () => {
    const CAMBIOS: { cambio: string; hacer: (id: bigint) => Promise<Resultado>; alEsperar: number }[] = [
      { cambio: "bajar el tope", hacer: (id: bigint) => bajarTope(id, 3), alEsperar: 409 },
      { cambio: "pausarla", hacer: pausar, alEsperar: 200 },
      { cambio: "borrarla", hacer: borrar, alEsperar: 409 },
    ];

    it.each(CAMBIOS)("$cambio con el precio ya calculado: el pedido no se guarda", async ({ hacer }) => {
      const promo = await crearPromo({ total: 10 });

      const pedido = await pedirFrenandoEn("calculado", async () => {
        expect((await hacer(promo)).status).toBe(200);
      });

      expect(pedido).toMatchObject({ status: 409, code: ErrorCode.PRECIOS_CAMBIARON });
      expect(await contarPedidos(0)).toBe(0);
      expect(await usadas(promo)).toBe(0);
    });

    it.each(CAMBIOS)("$cambio con los renglones guardados: espera al pedido", async ({ hacer, alEsperar }) => {
      const promo = await crearPromo({ total: 10 });
      let cambio!: Promise<Resultado>;

      const pedido = await pedirFrenandoEn("guardado", async () => {
        let termino = false;
        cambio = hacer(promo).finally(() => (termino = true));
        await esperar(1_000);
        expect(termino, "el cambio no esperó al pedido").toBe(false);
      });

      expect(pedido).toMatchObject({ status: 200, valor: { total: 5 * PRECIO_PROMO } });
      expect((await cambio).status).toBe(alEsperar);
      expect(await leerPromo(promo)).toMatchObject({
        EstaEliminado: false,
        EstaActiva: hacer !== pausar,
      });
      expect(await usadas(promo)).toBe(5);
    });

    // Sin frenar nada puede ganar cualquiera: valen los invariantes y que el resultado sea coherente
    it.each([
      { ...CAMBIOS[0], demora: 700 },
      { ...CAMBIOS[1], demora: 1_000 },
      { ...CAMBIOS[2], demora: 1_300 },
    ])("$cambio sin frenar nada, a los $demora ms", async ({ hacer, alEsperar, demora }) => {
      const promo = await crearPromo({ total: 10 });

      const [pedido, cambio] = await Promise.all([enviarCinco(), esperar(demora).then(() => hacer(promo))]);

      const entro = pedido.status === 200;
      if (!entro) expect(pedido).toMatchObject({ status: 409, code: ErrorCode.PRECIOS_CAMBIARON });
      expect(cambio.status).toBe(entro ? alEsperar : 200);
      expect(await usadas(promo)).toBe(entro ? 5 : 0);
      expect(await contarPedidos(0)).toBe(entro ? 1 : 0);
    });
  });

  it("sin tope también suma y devuelve", async () => {
    const promo = await crearPromo();

    const rs = await Promise.all([enviarCinco(0), enviarCinco(1)]);
    expect(estados(rs)).toEqual([200, 200]);
    expect(await usadas(promo)).toBe(10);

    expect(estados(await Promise.all(rs.map((r, i) => cancelar(i, r.valor!.id))))).toEqual([200, 200]);
    expect(await usadas(promo)).toBe(0);
  });

  it("lo que pasa el tope se guarda en dos renglones, 10 + 2, con la reserva repartida", async () => {
    const promo = await crearPromo({ articulos: [0, 1], porPedido: 10 });
    // Solo el primer artículo tiene "llevando 6, 10 %": sus 2 que sobran van a ese precio (PQ5)
    const porCantidad = await prisma.promocionCantidad.create({
      data: { TenantId: F.proveedor, ArticuloId: F.articulos[0], Cantidad: 6, DescuentoPorcentaje: 10 },
    });
    // Del segundo hay 11 para 12: falta una en el renglón sin promoción
    await prisma.articuloStock.updateMany({
      where: { TenantId: F.proveedor, ArticuloId: F.articulos[1] },
      data: { Stock: 11 },
    });

    const total = 10 * 80 + 2 * 90 + (10 * 80 + 2 * 100);
    const r = await enviar(0, [[0, 12], [1, 12]], total);

    expect(r).toMatchObject({ status: 200, valor: { total } });
    const filas = await prisma.detallePedidoB2B.findMany({
      where: { PedidoId: BigInt(r.valor!.id), Pedido: { ProveedorTenantId: F.proveedor } },
      orderBy: [{ ArticuloId: "asc" }, { Id: "asc" }],
    });
    expect(
      filas.map((d) => ({
        articulo: F.articulos.indexOf(d.ArticuloId),
        pedida: Number(d.CantidadPedida),
        reservada: Number(d.CantidadReservada),
        lista: Number(d.PrecioListaSnapshot),
        precio: Number(d.PrecioUnitario),
        subtotal: Number(d.Subtotal),
        promo: d.PromocionId,
        porCantidad: d.PromocionCantidadId,
      })),
    ).toEqual([
      { articulo: 0, pedida: 10, reservada: 10, lista: 100, precio: 80, subtotal: 800, promo, porCantidad: null },
      { articulo: 0, pedida: 2, reservada: 2, lista: 100, precio: 90, subtotal: 180, promo: null, porCantidad: porCantidad.Id },
      { articulo: 1, pedida: 10, reservada: 10, lista: 100, precio: 80, subtotal: 800, promo, porCantidad: null },
      { articulo: 1, pedida: 2, reservada: 1, lista: 100, precio: 100, subtotal: 200, promo: null, porCantidad: null },
    ]);
    expect(await usadas(promo)).toBe(20);

    expect((await cancelar(0, r.valor!.id)).status).toBe(200);
    expect(await usadas(promo)).toBe(0);
  });
});
