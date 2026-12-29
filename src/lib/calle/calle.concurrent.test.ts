/**
 * SPEC-CALLE-002 T13 (R1, R4, PQ2, PQ3): pedidos y visitas de la calle a la vez, contra PostgreSQL de
 * prueba y con las funciones reales. Solo se simulan los avisos. Agregar y facturar a la vez está en
 * `src/lib/pedidos/pedidos.concurrent.test.ts`, que ya tiene caja y venta.
 *
 * SE SALTEA salvo que exista `CALLE_DB_TESTS=1`, para que `pnpm test` nunca toque la base. Con
 * autorización, y con la base por el puerto 5432 (por el 6543 la latencia vence los locks):
 *
 *   CALLE_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/calle/calle.concurrent.test.ts
 *
 * Datos: un proveedor con dos preventistas y dos clientes, con un nombre único por corrida. Al
 * terminar se borran, también si algo falla, siempre por el id de ese comercio.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import type { ContextoCalle } from "./contexto";

const ACTIVO = process.env.CALLE_DB_TESTS === "1";
const TIMEOUT = 60_000;

vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.CALLE_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=10&pool_timeout=30`;
  }
});
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
}));

let prisma: typeof import("@/DB/prisma").default;
let pedido: typeof import("./pedido");
let visita: typeof import("./visita");
let handleError: typeof import("@/lib/errors/handler").handleError;

/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `CALLE-002 concurrencia ${Date.now().toString(36)}`;
const PRECIO = 100;

const F = { tenant: 0n, deposito: 0n, preventistas: [] as bigint[], clientes: [] as bigint[], articulo: 0n };
const ctx = (preventista = 0): ContextoCalle => ({
  tenantId: F.tenant,
  usuarioId: F.preventistas[preventista],
  deposito: { id: F.deposito, nombre: "Central" },
  isAdministrador: false,
  permissions: ["calle_preventa:set"],
});

/* ------------------------------ Datos ------------------------------ */

async function crearDatos() {
  const [plan, localidad, iva, condicionIva] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.iva.findFirstOrThrow({ where: { EstaEliminado: false }, orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
  ]);
  await prisma.$transaction(
    async (tx) => {
      const { Id: TenantId } = await tx.tenant.create({
        data: { Nombre: COMERCIO, Tipo: "PROVEEDOR", PlanId: plan.Id, OnboardingCompleto: true },
      });
      const { Id: DepositoPedidosId } = await tx.sucursal.create({
        data: { TenantId, Nombre: "Central", EsPrincipal: true },
      });
      F.tenant = TenantId;
      F.deposito = DepositoPedidosId;
      await tx.perfilProveedor.create({
        data: { TenantId, DepositoPedidosId, ModuloPreventaActivo: true, AceptaContraEntrega: true },
      });
      const comun = { TenantId, EstaEliminado: false };
      const persona = (Nombre: string) =>
        tx.persona.create({
          data: { ...comun, Nombre, Apellido: "CALLE-002", Direccion: "Prueba", LocalidadId: localidad.Id },
        });
      for (const n of [1, 2]) {
        const { Id } = await persona(`Preventista ${n}`);
        await tx.persona_Empleado.create({ data: { Id, Legajo: n } });
        const usuario = await tx.usuario.create({
          data: {
            ...comun, EmpleadoId: Id, Nombre: `calle002_${n}_${Date.now().toString(36)}`, EstaBloqueado: false,
            AuthUserId: randomUUID(),
          },
        });
        F.preventistas.push(usuario.Id);
      }
      const lista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Lista", PorDefecto: true } });
      for (const n of [1, 2]) {
        const { Id } = await persona(`Cliente ${n}`);
        await tx.persona_Cliente.create({
          data: {
            Id, CondicionIvaId: condicionIva.Id, ActivarCtaCte: false, TieneLimiteCompra: false,
            MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
          },
        });
        await tx.carteraCliente.create({
          data: {
            PersonaClienteId: Id, TenantId, PreventistaUsuarioId: F.preventistas[0], DiasVisita: [1, 2, 3, 4, 5, 6, 7],
            FechaReferencia: fechaStringADb(hoyArgentina()),
          },
        });
        F.clientes.push(Id);
      }
      const catalogo = { ...comun, Descripcion: "CALLE-002" };
      const marca = await tx.marca.create({ data: catalogo });
      const rubro = await tx.rubro.create({ data: catalogo });
      const unidad = await tx.unidadMedida.create({ data: catalogo });
      const { Id: ArticuloId } = await tx.articulo.create({
        data: {
          ...comun, MarcaId: marca.Id, RubroId: rubro.Id, UnidadMedidaId: unidad.Id, IvaId: iva.Id, Codigo: 1,
          CodigoBarra: "CALLE002-1", Descripcion: "Artículo CALLE-002", ActivarLimiteVenta: false, LimiteVenta: 0,
          ActivarHoraVenta: false, HoraLimiteVentaDesde: new Date(0), HoraLimiteVentaHasta: new Date(0),
          PermiteStockNegativo: false, DescuentaStock: true, StockMinimo: 0, VencimientoDias: 0,
        },
      });
      F.articulo = ArticuloId;
      await tx.precioLista.create({
        data: { TenantId, ArticuloId, ListaPrecioId: lista.Id, PorcentajeGanancia: 0, PrecioFinal: PRECIO },
      });
      await tx.articuloStock.create({ data: { TenantId, ArticuloId, SucursalId: DepositoPedidosId, Stock: 0 } });
      await tx.publicacionArticulo.create({ data: { TenantId, ArticuloId, PermitePedirSinStock: false } });
    },
    { timeout: 60_000, maxWait: 20_000 },
  );
}

/** Deja el depósito con ese stock y sin pedidos, visitas ni envíos. */
async function dejarStock(Stock: number) {
  if (!F.tenant) throw new Error("Falta el comercio de prueba");
  const TenantId = F.tenant;
  const ProveedorTenantId = F.tenant;
  await prisma.operacionCalle.deleteMany({ where: { TenantId } });
  await prisma.visita.deleteMany({ where: { TenantId } });
  await prisma.pedidoB2BEvento.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  await prisma.detallePedidoB2B.deleteMany({ where: { Pedido: { ProveedorTenantId } } });
  await prisma.pedidoB2B.deleteMany({ where: { ProveedorTenantId } });
  await prisma.articuloStock.updateMany({ where: { TenantId }, data: { Stock, CantidadReservada: 0 } });
}

async function borrarDatos() {
  // Por el nombre único: también sirve si la creación falló a la mitad (es una sola transacción)
  const comercio = await prisma.tenant.findFirst({ where: { Nombre: COMERCIO }, select: { Id: true } });
  if (!comercio) return;
  const where = { TenantId: comercio.Id };
  F.tenant = comercio.Id;
  await dejarStock(0);
  await prisma.notificacion.deleteMany({ where });
  await prisma.carteraCliente.deleteMany({ where });
  await prisma.publicacionArticulo.deleteMany({ where });
  await prisma.precioLista.deleteMany({ where });
  await prisma.articuloStock.deleteMany({ where });
  await prisma.articulo.deleteMany({ where });
  await prisma.marca.deleteMany({ where });
  await prisma.rubro.deleteMany({ where });
  await prisma.unidadMedida.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.usuario.deleteMany({ where });
  await prisma.persona_Empleado.deleteMany({ where: { Persona: where } });
  await prisma.persona_Cliente.deleteMany({ where: { Persona: where } });
  await prisma.persona.deleteMany({ where });
  await prisma.listaPrecio.deleteMany({ where });
  await prisma.sucursal.deleteMany({ where });
  await prisma.tenant.deleteMany({ where: { Id: comercio.Id, Nombre: COMERCIO } });
  expect(await prisma.tenant.count({ where: { Nombre: COMERCIO } }), "quedaron datos de prueba").toBe(0);
}

/* ------------------------------ Acciones ------------------------------ */

interface Resultado<T> {
  status: number;
  message?: string;
  valor?: T;
}

/** Responde como la ruta. Si venció la espera de un lock no se guardó nada: reintenta, como la persona. */
async function correr<T>(fn: () => Promise<T>, reintentos = 2): Promise<Resultado<T>> {
  try {
    return { status: 200, valor: await fn() };
  } catch (error) {
    const texto = `${(error as { code?: string }).code} ${String(error)}`;
    expect(texto, "deadlock").not.toMatch(/P2034|40P01|deadlock/i);
    const res = handleError(error);
    const { message, details } = (await res.json()).error;
    if (details?.motivo === "CONCURRENCIA" && reintentos > 0) return correr(fn, reintentos - 1);
    return { status: res.status, message };
  }
}

const renglones = (cantidad: number) => [{ articuloId: Number(F.articulo), cantidad }];
const enviar = (clave: string, cantidad: number, cliente = 0) =>
  correr(() =>
    pedido.enviarPedidoCalle(ctx(), {
      clave, clienteId: Number(F.clientes[cliente]), renglones: renglones(cantidad), condicionPago: "CONTRA_ENTREGA",
      formaEntrega: "REPARTO", notas: undefined,
    }),
  );
const agregar = (id: number, clave: string, cantidad: number) =>
  correr(() => pedido.agregarAPedidoCalle(ctx(), id, { accion: "AGREGAR", clave, renglones: renglones(cantidad) }));
const visitar = (notas: string) =>
  correr(() =>
    visita.registrarVisita(ctx(), { clienteId: Number(F.clientes[0]), resultado: "CERRADO", notas }, null),
  );

const pedidos = () =>
  prisma.pedidoB2B.findMany({ where: { ProveedorTenantId: F.tenant }, include: { Detalles: true } });
const visitas = () => prisma.visita.findMany({ where: { TenantId: F.tenant } });
const reservado = async () =>
  Number((await prisma.articuloStock.findFirstOrThrow({ where: { TenantId: F.tenant } })).CantidadReservada);

/* ------------------------------ Casos ------------------------------ */

describe.skipIf(!ACTIVO)("SPEC-CALLE-002: a la vez, en PostgreSQL", () => {
  beforeAll(async () => {
    prisma = (await import("@/DB/prisma")).default;
    pedido = await import("./pedido");
    visita = await import("./visita");
    handleError = (await import("@/lib/errors/handler")).handleError;
    await crearDatos();
  }, TIMEOUT);
  beforeEach(() => dejarStock(100), TIMEOUT);
  afterAll(async () => {
    await borrarDatos();
    await prisma.$disconnect();
  }, TIMEOUT);

  it("dos envíos con la misma clave: un solo pedido, y los dos reciben el mismo", async () => {
    const res = await Promise.all([enviar("clave-repetida", 5), enviar("clave-repetida", 5), enviar("clave-repetida", 5)]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200, 200]);
    expect(new Set(res.map((r) => r.valor!.id)).size).toBe(1);
    expect(res.filter((r) => !r.valor!.repetida)).toHaveLength(1);
    expect(await pedidos()).toHaveLength(1);
    expect(await reservado()).toBe(5);
    expect(await visitas()).toMatchObject([{ Resultado: "CON_PEDIDO", PedidoId: BigInt(res[0].valor!.id) }]);
  }, TIMEOUT);

  it("la misma clave con otro contenido no guarda un segundo pedido", async () => {
    const res = await Promise.all([enviar("clave-mezclada", 5), enviar("clave-mezclada", 6)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(await pedidos()).toHaveLength(1);
  }, TIMEOUT);

  it("dos agregados por el último stock: entra uno, y nunca se reserva de más", async () => {
    await dejarStock(8);
    const previo = await enviar("pedido-previo", 5);
    expect(previo.status, previo.message).toBe(200);
    const id = previo.valor!.id;
    const res = await Promise.all([agregar(id, "agregado-uno", 2), agregar(id, "agregado-dos", 2)]);
    expect(res.map((r) => r.status).filter((s) => s === 200), JSON.stringify(res)).toHaveLength(1);
    expect(res.find((r) => r.status !== 200)!.status).toBeLessThan(500);
    expect(await reservado()).toBe(7);
    const [guardado] = await pedidos();
    expect(guardado.Detalles.reduce((t, d) => t + Number(d.CantidadPedida), 0)).toBe(7);
    expect(Number(guardado.Total)).toBe(7 * PRECIO);
  }, TIMEOUT);

  it("el mismo agregado dos veces suma una sola vez", async () => {
    const id = (await enviar("pedido-previo", 5)).valor!.id;
    const res = await Promise.all([agregar(id, "agregado-igual", 2), agregar(id, "agregado-igual", 2)]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200]);
    expect(await reservado()).toBe(7);
  }, TIMEOUT);

  it("dos visitas a la vez: queda una", async () => {
    const res = await Promise.all([visitar("uno"), visitar("dos"), visitar("tres")]);
    expect(res.map((r) => r.status), JSON.stringify(res)).toEqual([200, 200, 200]);
    expect(await visitas()).toHaveLength(1);
  }, TIMEOUT);

  it("registrar la visita mientras se envía el pedido: siempre queda con pedido", async () => {
    for (let ronda = 1; ronda <= 3; ronda++) {
      await dejarStock(100);
      const [envio, registro] = await Promise.all([enviar(`con-visita-${ronda}`, 5), visitar("cerrado")]);
      expect([envio.status, registro.status], `ronda ${ronda}`).toEqual([200, 200]);
      expect(await visitas()).toMatchObject([{ Resultado: "CON_PEDIDO", Notas: "cerrado" }]);
    }
  }, TIMEOUT);

  it("un cliente de otro preventista da 404 y no guarda nada", async () => {
    const res = await correr(() =>
      pedido.enviarPedidoCalle(ctx(1), {
        clave: "de-otro-prev", clienteId: Number(F.clientes[0]), renglones: renglones(5),
        condicionPago: "CONTRA_ENTREGA", formaEntrega: "REPARTO", notas: undefined,
      }),
    );
    expect(res.status).toBe(404);
    expect(await pedidos()).toHaveLength(0);
    expect(await prisma.operacionCalle.count({ where: { TenantId: F.tenant } })).toBe(0);
  }, TIMEOUT);
});
