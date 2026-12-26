/**
 * SPEC-STOCK-001 T11 (R2 a R4, PD2 a PD5): transferencias contra PostgreSQL de prueba, con las
 * funciones reales de `transferencias.ts`, `crearVenta` (el POS) y la ruta que desactiva una
 * sucursal. Solo se mockean los avisos, ARCA y la sesión de esa ruta.
 *
 * SE SALTEA salvo que exista `STOCK_DB_TESTS=1`, para que `pnpm test` nunca toque la base:
 *
 *   set -a; . ./.env; set +a
 *   STOCK_DB_TESTS=1 npx vitest run src/lib/stock/transferencias.concurrent.test.ts
 *
 * Datos: un comercio propio y aislado ("STOCK-001 concurrencia"), con dos sucursales. Se
 * reutiliza si ya existe y nunca se lee ni se modifica otro comercio: todo se filtra por su id.
 * Al empezar y al terminar se borran sus transferencias, ventas y caja, y su stock queda en 0;
 * los datos maestros quedan para la próxima corrida. No aplica migraciones ni seeds.
 *
 * Después de cada escenario se revisa que ningún stock quede negativo.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";

const ACTIVO = process.env.STOCK_DB_TESTS === "1";
const TIMEOUT = 120_000;

const { sesion } = vi.hoisted(() => {
  if (
    process.env.STOCK_DB_TESTS === "1" &&
    process.env.DATABASE_URL &&
    !process.env.DATABASE_URL.includes("connection_limit")
  ) {
    const sep = process.env.DATABASE_URL.includes("?") ? "&" : "?";
    process.env.DATABASE_URL += `${sep}connection_limit=10&pool_timeout=60`;
  }
  return { sesion: { actual: null as unknown } };
});
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn(async () => sesion.actual) }));
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({ getSupabaseServiceClient: vi.fn(() => ({})) }));
vi.mock("@/lib/services/facturacion.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/facturacion.service")>()),
  isFacturacionElectronicaHabilitada: vi.fn(async () => false),
}));

let prisma: typeof import("@/DB/prisma").default;
let T: typeof import("./transferencias");
let crearVenta: typeof import("@/lib/ventas/crearVenta").crearVenta;
let esquemaVenta: typeof import("@/lib/services/comprobantes").createComprobanteBaseSchema;
let handleError: typeof import("@/lib/errors/handler").handleError;
let patchSucursal: (typeof import("@/app/api/sucursales/[id]/route"))["PATCH"];

const COMERCIO = "STOCK-001 concurrencia";
const F = {
  tenantId: 0n,
  origenId: 0n,
  destinoId: 0n,
  /** Por unidad y por peso. */
  articulos: [] as bigint[],
  clienteId: 0n,
  usuarioId: 0n,
  empleadoId: 0n,
};

async function correr<V>(fn: () => Promise<V>): Promise<{ status: number; mensaje: string; valor?: V }> {
  try {
    return { status: 200, mensaje: "", valor: await fn() };
  } catch (error) {
    const res = handleError(error);
    return { status: res.status, mensaje: (await res.json()).error?.message ?? "" };
  }
}
const estados = (rs: { status: number }[]) => rs.map((r) => r.status).sort();

// --- acciones ---------------------------------------------------------------

const enOrigen = () => ({ tenantId: F.tenantId, usuarioId: F.usuarioId, sucursalId: F.origenId });
const enDestino = () => ({ ...enOrigen(), sucursalId: F.destinoId });

async function borrador(...cantidades: number[]): Promise<number> {
  const t = await T.crearTransferencia(enOrigen(), {
    sucursalDestinoId: Number(F.destinoId),
    observacion: null,
    renglones: cantidades.map((cantidad, i) => ({ articuloId: Number(F.articulos[i]), cantidad })),
  });
  return t.id;
}
const enviar = (id: number) => correr(() => T.enviarTransferencia(enOrigen(), id));
const anular = (id: number) => correr(() => T.anularTransferencia(enOrigen(), id));
const recibir = (id: number, ...cantidades: number[]) =>
  correr(() =>
    T.recibirTransferencia(enDestino(), id, {
      observacion: null,
      renglones: cantidades.map((cantidadRecibida, i) => ({ articuloId: Number(F.articulos[i]), cantidadRecibida })),
    }),
  );
async function enviada(...cantidades: number[]): Promise<number> {
  const id = await borrador(...cantidades);
  expect((await enviar(id)).status).toBe(200);
  return id;
}

function vender(cantidad: number) {
  const datos = esquemaVenta.parse({
    tipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
    clienteId: Number(F.clienteId),
    descuento: 0,
    detalles: [
      {
        articuloId: Number(F.articulos[0]), codigo: "STOCK001", descripcion: "Artículo STOCK-001",
        cantidad, precio: 100, iva: 21, subtotal: 100 * cantidad, costo: 0,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 * cantidad }],
  });
  return correr(() =>
    crearVenta({
      tenantId: F.tenantId, usuarioId: F.usuarioId, empleadoId: F.empleadoId, sucursalId: F.origenId,
      datos, opciones: { descuentaStock: true },
    }),
  );
}

async function desactivarDestino(): Promise<{ status: number; mensaje: string }> {
  sesion.actual = {
    tenantId: Number(F.tenantId), usuarioId: Number(F.usuarioId), sucursalId: Number(F.origenId),
    isAdministrador: true, isSuperAdmin: false,
  };
  const id = String(F.destinoId);
  const res = await patchSucursal(
    new NextRequest(`http://localhost/api/sucursales/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ estaActiva: false }),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, mensaje: (await res.json()).error?.message ?? "" };
}

// --- estado de la base --------------------------------------------------------

async function stock(sucursalId: bigint, i = 0): Promise<number | null> {
  const f = await prisma.articuloStock.findUnique({
    where: { ArticuloId_SucursalId: { ArticuloId: F.articulos[i], SucursalId: sucursalId } },
    select: { Stock: true },
  });
  return f ? Number(f.Stock) : null;
}

async function fijarStock(...cantidades: number[]) {
  await prisma.articuloStock.createMany({
    data: cantidades.map((Stock, i) => ({
      TenantId: F.tenantId, SucursalId: F.origenId, ArticuloId: F.articulos[i], Stock,
    })),
  });
}

async function limpiar() {
  const TenantId = F.tenantId;
  if (!TenantId) throw new Error("Falta el comercio de prueba: no se borra nada");
  const Comprobante = { TenantId };
  await prisma.transferenciaStock.deleteMany({ where: { TenantId } });
  await prisma.formaPago.deleteMany({ where: { TenantId } });
  await prisma.movimiento.deleteMany({ where: { TenantId } });
  await prisma.detalleCaja.deleteMany({ where: { TenantId } });
  await prisma.detalleComprobante.deleteMany({ where: { TenantId } });
  await prisma.comprobante_Presupuesto.deleteMany({ where: { Comprobante } });
  await prisma.comprobante.deleteMany({ where: { TenantId } });
  await prisma.caja.deleteMany({ where: { TenantId } });
  await prisma.contador.deleteMany({ where: { TenantId } });
  await prisma.notificacion.deleteMany({ where: { TenantId } });
  await prisma.articuloStock.deleteMany({ where: { TenantId } });
  await prisma.sucursal.updateMany({ where: { TenantId }, data: { EstaActiva: true, EstaEliminado: false } });
}

async function abrirCaja() {
  await prisma.caja.create({
    data: {
      TenantId: F.tenantId, SucursalId: F.origenId, UsuarioAperturaId: F.usuarioId, FechaApertura: new Date(),
      ModalidadCaja: "TURNO_UNICO", EstaEliminado: false, MontoInicial: 0,
      TotalEntradaEfectivo: 0, TotalSalidaEfectivo: 0, TotalEntradaTarjeta: 0, TotalSalidaTarjeta: 0,
      TotalEntradaCheque: 0, TotalSalidaCheque: 0, TotalEntradaCtaCte: 0, TotalSalidaCtaCte: 0,
      TotalEntradaTransf: 0, TotalSalidaTransf: 0,
    },
  });
}

/** Crea el comercio de prueba completo, en una transacción, o usa el que quedó de otra corrida. */
async function asegurarComercio() {
  if (!(await prisma.tenant.findFirst({ where: { Nombre: COMERCIO }, select: { Id: true } }))) {
    const plan = await prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } });
    const localidad = await prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } });
    const iva = await prisma.iva.findFirstOrThrow({ where: { Porcentaje: 21, EstaEliminado: false } });
    const condIva = await prisma.condicionIva.findFirstOrThrow({
      where: { Descripcion: { contains: "Consumidor Final", mode: "insensitive" } },
    });
    await prisma.$transaction(
      async (tx) => {
        const { Id: TenantId } = await tx.tenant.create({
          data: { Nombre: COMERCIO, Tipo: "TIENDA", PlanId: plan.Id, OnboardingCompleto: true },
        });
        const comun = { TenantId, EstaEliminado: false };
        const origen = await tx.sucursal.create({
          data: { ...comun, Nombre: "STOCK-001 Depósito", EsPrincipal: true, EstaActiva: true },
        });
        await tx.sucursal.create({ data: { ...comun, Nombre: "STOCK-001 Local", EsPrincipal: false, EstaActiva: true } });
        await tx.configuracion.create({
          data: {
            ...comun, RazonSocial: "STOCK-001 concurrencia SRL", Cuit: "20111111112", Direccion: "Prueba 123",
            LocalidadId: localidad.Id, FacturaDescuentaStock: true, PresupuestoDescuentaStock: true,
            RemitoDescuentaStock: false, ActualizaCostoDesdeCompra: false, ModificaPrecioVentaDesdeCompra: false,
            Imprimir: false, TipoFormaPagoPorDefectoVenta: 1, TipoFormaPagoPorDefectoCompra: 1,
            UnificarRenglonesIngresarMismoProducto: false, IngresoManualCajaInicial: true, PuestoCajaSeparado: false,
            ActivarRetiroDeCaja: false, MontoMaximoRetiroCaja: 0, ActivarBascula: false, EtiquetaPorPeso: false,
            NotificacionesStockBajo: false,
          },
        });
        const lista = await tx.listaPrecio.create({
          data: { ...comun, Nombre: "STOCK-001 lista", PorDefecto: true, Activa: true },
        });
        const persona = { ...comun, Apellido: "STOCK-001", Direccion: "Prueba", LocalidadId: localidad.Id };
        const cliente = await tx.persona.create({ data: { ...persona, Nombre: "Cliente" } });
        await tx.persona_Cliente.create({
          data: {
            Id: cliente.Id, CondicionIvaId: condIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
            MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
          },
        });
        const empleado = await tx.persona.create({ data: { ...persona, Nombre: "Admin" } });
        await tx.persona_Empleado.create({ data: { Id: empleado.Id, Legajo: 9201 } });
        const usuario = await tx.usuario.create({
          data: {
            ...comun, EmpleadoId: empleado.Id, Nombre: "stock001conc_admin", EstaBloqueado: false,
            AuthUserId: "stock001-conc-admin",
          },
        });
        const rol = await tx.perfiles.create({
          data: { ...comun, Descripcion: "STOCK-001 Administrador", Tipo: "ADMINISTRADOR" },
        });
        await tx.perfilUsuario.create({ data: { Perfil_Id: rol.Id, Usuario_Id: usuario.Id, TenantId } });
        await tx.usuarioSucursal.create({
          data: { UsuarioId: usuario.Id, SucursalId: origen.Id, TenantId, EsDefault: true },
        });
        const marca = await tx.marca.create({ data: { ...comun, Descripcion: "STOCK-001" } });
        const rubro = await tx.rubro.create({ data: { ...comun, Descripcion: "STOCK-001" } });
        const unidad = await tx.unidadMedida.create({ data: { ...comun, Descripcion: "STOCK-001" } });
        for (const [i, TipoVenta] of (["UNIDAD", "PESO"] as const).entries()) {
          const articulo = await tx.articulo.create({
            data: {
              ...comun, MarcaId: marca.Id, RubroId: rubro.Id, UnidadMedidaId: unidad.Id, IvaId: iva.Id,
              Codigo: i + 1, CodigoBarra: `STOCK001-${i + 1}`, Descripcion: `Artículo STOCK-001 ${TipoVenta}`, TipoVenta,
              ActivarLimiteVenta: false, LimiteVenta: 0, ActivarHoraVenta: false, HoraLimiteVentaDesde: new Date(0),
              HoraLimiteVentaHasta: new Date(0), PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0,
              VencimientoDias: 0,
            },
          });
          await tx.precioLista.create({
            data: { TenantId, ArticuloId: articulo.Id, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: 100 },
          });
        }
      },
      { timeout: 60_000, maxWait: 20_000 },
    );
  }
  const { Id: TenantId } = await prisma.tenant.findFirstOrThrow({ where: { Nombre: COMERCIO } });
  F.tenantId = TenantId;
  const sucursales = await prisma.sucursal.findMany({ where: { TenantId }, orderBy: { EsPrincipal: "desc" } });
  [F.origenId, F.destinoId] = sucursales.map((s) => s.Id);
  F.articulos = (await prisma.articulo.findMany({ where: { TenantId }, orderBy: { Codigo: "asc" } })).map((a) => a.Id);
  const usuario = await prisma.usuario.findFirstOrThrow({ where: { TenantId } });
  F.usuarioId = usuario.Id;
  F.empleadoId = usuario.EmpleadoId;
  F.clienteId = (await prisma.persona.findFirstOrThrow({ where: { TenantId, Nombre: "Cliente" } })).Id;
}

describe.skipIf(!ACTIVO)("STOCK-001 T11: transferencias en PostgreSQL de prueba", { timeout: TIMEOUT }, () => {
  beforeAll(async () => {
    if (process.env.DATABASE_URL === "postgresql://test:test@localhost:5432/test") {
      throw new Error("DATABASE_URL es el valor por defecto de los tests: cargá el .env de la base de prueba");
    }
    ({ default: prisma } = await import("@/DB/prisma"));
    T = await import("./transferencias");
    ({ crearVenta } = await import("@/lib/ventas/crearVenta"));
    ({ createComprobanteBaseSchema: esquemaVenta } = await import("@/lib/services/comprobantes"));
    ({ handleError } = await import("@/lib/errors/handler"));
    ({ PATCH: patchSucursal } = await import("@/app/api/sucursales/[id]/route"));
    await asegurarComercio();
  }, TIMEOUT);
  beforeEach(limpiar, TIMEOUT);
  afterEach(async () => {
    const negativos = await prisma.articuloStock.count({ where: { TenantId: F.tenantId, Stock: { lt: 0 } } });
    expect(negativos, "stock negativo").toBe(0);
  }, TIMEOUT);
  afterAll(async () => {
    if (F.tenantId) await limpiar();
  }, TIMEOUT);

  it("ida y vuelta con 3 decimales: descuenta, crea la fila del destino y guarda la diferencia", async () => {
    await fijarStock(40, 10.5);
    const id = await enviada(12, 4.355);
    expect([await stock(F.origenId, 0), await stock(F.origenId, 1)]).toEqual([28, 6.145]);
    expect(await stock(F.destinoId, 0)).toBeNull();
    expect((await recibir(id, 11, 4.355)).status).toBe(200);
    expect([await stock(F.destinoId, 0), await stock(F.destinoId, 1)]).toEqual([11, 4.355]);
    const t = await prisma.transferenciaStock.findFirstOrThrow({
      where: { Id: BigInt(id) },
      include: { Detalles: { orderBy: { ArticuloId: "asc" } } },
    });
    expect([t.Estado, t.ConDiferencias, t.Detalles.map((d) => Number(d.CantidadRecibida))]).toEqual([
      "RECIBIDA", true, [11, 4.355],
    ]);
  });

  it("si un renglón no alcanza no se descuenta ninguno y sigue siendo un borrador", async () => {
    await fijarStock(5, 10);
    const id = await borrador(12, 1);
    const r = await enviar(id);
    expect([r.status, r.mensaje]).toEqual([400, "Artículo STOCK-001 UNIDAD: hay 5 disponibles"]);
    expect([await stock(F.origenId, 0), await stock(F.origenId, 1)]).toEqual([5, 10]);
    expect((await prisma.transferenciaStock.findFirstOrThrow({ where: { Id: BigInt(id) } })).Estado).toBe("BORRADOR");
  });

  it("dos envíos de 8 con 10 en stock: sale uno solo", async () => {
    await fijarStock(10);
    const [a, b] = [await borrador(8), await borrador(8)];
    expect(estados(await Promise.all([enviar(a), enviar(b)]))).toEqual([200, 400]);
    expect(await stock(F.origenId)).toBe(2);
  });

  it("el mismo borrador enviado dos veces a la vez descuenta una sola vez", async () => {
    await fijarStock(10);
    const id = await borrador(4);
    expect(estados(await Promise.all([enviar(id), enviar(id)]))).toEqual([200, 409]);
    expect(await stock(F.origenId)).toBe(6);
  });

  it("un envío y una venta por lo último: gana uno solo", async () => {
    await fijarStock(2);
    await abrirCaja();
    // La venta sola funciona: si pierde la carrera es por el stock
    const sola = await vender(1);
    expect(sola.status, sola.mensaje).toBe(200);
    const id = await borrador(1);
    const rs = await Promise.all([enviar(id), vender(1)]);
    expect(rs.filter((r) => r.status === 200), JSON.stringify(rs.map((r) => [r.status, r.mensaje]))).toHaveLength(1);
    expect(rs.find((r) => r.status !== 200)!.mensaje).toMatch(/disponible|stock/i);
    expect(await stock(F.origenId)).toBe(0);
  });

  it("recibir dos veces a la vez suma una sola vez", async () => {
    await fijarStock(10);
    const id = await enviada(4);
    expect(estados(await Promise.all([recibir(id, 4), recibir(id, 4)]))).toEqual([200, 409]);
    expect([await stock(F.origenId), await stock(F.destinoId)]).toEqual([6, 4]);
  });

  it("recibir y anular a la vez: gana uno y el total cierra", async () => {
    await fijarStock(10);
    const id = await enviada(4);
    expect(estados(await Promise.all([recibir(id, 4), anular(id)]))).toEqual([200, 409]);
    expect((await stock(F.origenId))! + ((await stock(F.destinoId)) ?? 0)).toBe(10);
  });

  it("enviar y desactivar el destino a la vez: nunca queda algo en camino a una sucursal inactiva", async () => {
    await fijarStock(10);
    const id = await borrador(4);
    const [envio, baja] = await Promise.all([enviar(id), desactivarDestino()]);
    expect(estados([envio, baja])).toEqual([200, 400]);
    const destino = await prisma.sucursal.findUniqueOrThrow({ where: { Id: F.destinoId } });
    expect(destino.EstaActiva).toBe(envio.status === 200);
    if (envio.status === 200) expect(baja.mensaje).toBe(T.MENSAJE_SUCURSAL_EN_CAMINO);
    expect(await stock(F.origenId)).toBe(envio.status === 200 ? 6 : 10);
  });

  describe("baja de productos contra envío (SPEC-PROV-011 T22)", () => {
    let B: typeof import("@/lib/productos/bajaArticulos");
    beforeAll(async () => {
      B = await import("@/lib/productos/bajaArticulos");
    }, TIMEOUT);
    const reactivar = () =>
      prisma.articulo.updateMany({ where: { TenantId: F.tenantId }, data: { EstaEliminado: false } });
    afterEach(reactivar, TIMEOUT);

    const activo = async () =>
      !(await prisma.articulo.findFirstOrThrow({ where: { Id: F.articulos[0], TenantId: F.tenantId } })).EstaEliminado;
    const estado = async (id: number) =>
      (await prisma.transferenciaStock.findFirstOrThrow({ where: { Id: BigInt(id) } })).Estado;

    /** Deja `primero` sin confirmar, larga `segundo`, comprueba que espera y recién ahí confirma. */
    async function cruzar<V>(
      primero: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<unknown>,
      segundo: () => Promise<V>,
    ): Promise<V> {
      let pendiente!: Promise<V>;
      await prisma.$transaction(
        async (tx) => {
          await primero(tx);
          let termino = false;
          pendiente = segundo().finally(() => (termino = true));
          await new Promise((r) => setTimeout(r, 1_500));
          expect(termino, "la segunda operación tenía que esperar").toBe(false);
        },
        { timeout: 30_000, maxWait: 20_000 },
      );
      return pendiente;
    }

    it("1. se envía primero: la baja espera y se rechaza con 409", async () => {
      await fijarStock(10);
      const id = await borrador(4);
      const r = await cruzar(
        (tx) => T.enviarTransferencia(enOrigen(), id, { tx }),
        () => correr(() => B.darDeBajaArticulos(F.tenantId, [F.articulos[0]])),
      );
      expect(r.status).toBe(409);
      expect([await estado(id), await activo(), await stock(F.origenId)]).toEqual(["ENVIADA", true, 6]);
    });

    it("2. la baja se confirma primero: el envío espera y se rechaza sin descontar", async () => {
      await fijarStock(10);
      const id = await borrador(4);
      const r = await cruzar(
        (tx) => B.darDeBajaArticulosEnTx(tx, F.tenantId, [F.articulos[0]]),
        () => enviar(id),
      );
      expect(r.status).toBe(400);
      expect(r.mensaje).toContain("está desactivado");
      expect([await estado(id), await activo(), await stock(F.origenId)]).toEqual(["BORRADOR", false, 10]);
    });
  });

  it("dos borradores a la vez tienen números distintos", async () => {
    const ids = await Promise.all([borrador(1), borrador(1)]);
    const filas = await prisma.transferenciaStock.findMany({ where: { Id: { in: ids.map(BigInt) } } });
    expect(new Set(filas.map((f) => f.Numero)).size).toBe(2);
  });
});
