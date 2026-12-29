/**
 * SPEC-CALLE-003 T13 (R1 a R4, R8, D15 a D17): cobrar, gastar, rendir, anular y recibir a la vez,
 * contra PostgreSQL de prueba y con las funciones reales. Solo se simulan los avisos. La misma parada
 * marcada por la oficina y por el teléfono está en `src/lib/pedidos/pedidos.concurrent.test.ts`.
 *
 * SE SALTEA salvo que exista `CALLE_DB_TESTS=1`, para que `pnpm test` nunca toque la base. Con
 * autorización, y con la base por el puerto 5432 (por el 6543 la latencia vence los locks):
 *
 *   CALLE_DB_TESTS=1 node --env-file=.env node_modules/vitest/vitest.mjs run \
 *     src/lib/calle/rendicion.concurrent.test.ts
 *
 * Datos: un proveedor con un preventista, dos cajeros con su caja cada uno y un cliente, con un
 * nombre único por corrida. Al terminar se borran, también si algo falla, por el id de ese comercio.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { fechaStringADb } from "@/lib/utils/rangoFechas";
import type { ContextoCalle } from "./contexto";

const ACTIVO = process.env.CALLE_DB_TESTS === "1";
const TIMEOUT = 120_000;

vi.hoisted(() => {
  const url = process.env.DATABASE_URL;
  if (process.env.CALLE_DB_TESTS === "1" && url && !url.includes("connection_limit")) {
    process.env.DATABASE_URL = `${url}${url.includes("?") ? "&" : "?"}connection_limit=10&pool_timeout=30`;
  }
});
vi.mock("@/lib/notificaciones/notificar", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notificaciones/notificar")>()),
  notificarAdministradores: vi.fn(async () => undefined),
  notificarUsuarios: vi.fn(async () => undefined),
}));

let prisma: typeof import("@/DB/prisma").default;
let cobro: typeof import("./cobro");
let gasto: typeof import("./gasto");
let rendicion: typeof import("./rendicion");
let recibir: typeof import("./recibir");
let handleError: typeof import("@/lib/errors/handler").handleError;

/** Único por corrida: identifica lo que se borra al final. */
const COMERCIO = `CALLE-003 concurrencia ${Date.now().toString(36)}`;

const F = { tenant: 0n, deposito: 0n, preventista: 0n, cajeros: [] as bigint[], cliente: 0n, concepto: 0n };
const ctx = (): ContextoCalle => ({
  tenantId: F.tenant,
  usuarioId: F.preventista,
  deposito: { id: F.deposito, nombre: "Central" },
  isAdministrador: false,
  permissions: ["calle_preventa:set"],
});

/* ------------------------------ Datos ------------------------------ */

const EN_CERO = {
  TotalEntradaEfectivo: 0, TotalSalidaEfectivo: 0, TotalEntradaTarjeta: 0, TotalSalidaTarjeta: 0,
  TotalEntradaCheque: 0, TotalSalidaCheque: 0, TotalEntradaCtaCte: 0, TotalSalidaCtaCte: 0,
  TotalEntradaTransf: 0, TotalSalidaTransf: 0,
};

async function crearDatos() {
  const [plan, localidad, condicionIva] = await Promise.all([
    prisma.planSaaS.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.localidad.findFirstOrThrow({ orderBy: { Id: "asc" } }),
    prisma.condicionIva.findFirstOrThrow({ orderBy: { Id: "asc" } }),
  ]);
  await prisma.$transaction(
    async (tx) => {
      const { Id: TenantId } = await tx.tenant.create({
        data: { Nombre: COMERCIO, Tipo: "PROVEEDOR", PlanId: plan.Id, OnboardingCompleto: true },
      });
      const { Id: SucursalId } = await tx.sucursal.create({
        data: { TenantId, Nombre: "Central", EsPrincipal: true },
      });
      F.tenant = TenantId;
      F.deposito = SucursalId;
      await tx.perfilProveedor.create({
        data: { TenantId, DepositoPedidosId: SucursalId, ModuloPreventaActivo: true, PreventistaCobra: true },
      });
      const comun = { TenantId, EstaEliminado: false };
      // La lee la foto de cada recibo
      await tx.configuracion.create({
        data: {
          ...comun, RazonSocial: COMERCIO, Cuit: "20111111112", Direccion: "Prueba", LocalidadId: localidad.Id,
          FacturaDescuentaStock: true, PresupuestoDescuentaStock: false, RemitoDescuentaStock: false,
          ActualizaCostoDesdeCompra: false, ModificaPrecioVentaDesdeCompra: false, Imprimir: false,
          TipoFormaPagoPorDefectoVenta: 1, TipoFormaPagoPorDefectoCompra: 1,
          UnificarRenglonesIngresarMismoProducto: false, IngresoManualCajaInicial: true, PuestoCajaSeparado: false,
          ActivarRetiroDeCaja: false, MontoMaximoRetiroCaja: 0, ActivarBascula: false, EtiquetaPorPeso: false,
        },
      });
      const persona = (Nombre: string) =>
        tx.persona.create({
          data: { ...comun, Nombre, Apellido: "CALLE-003", Direccion: "Prueba", LocalidadId: localidad.Id },
        });
      const usuario = async (nombre: string, Legajo: number) => {
        const { Id } = await persona(nombre);
        await tx.persona_Empleado.create({ data: { Id, Legajo } });
        const creado = await tx.usuario.create({
          data: {
            ...comun, EmpleadoId: Id, Nombre: `calle003_${Legajo}_${Date.now().toString(36)}`, EstaBloqueado: false,
            AuthUserId: randomUUID(),
          },
        });
        return creado.Id;
      };
      F.preventista = await usuario("Preventista", 1);
      const { Id: Perfil_Id } = await tx.perfiles.create({
        data: { ...comun, Descripcion: "Administrador", Tipo: "ADMINISTRADOR" },
      });
      for (const n of [1, 2]) {
        const Usuario_Id = await usuario(`Cajero ${n}`, n + 1);
        await tx.perfilUsuario.create({ data: { TenantId, Perfil_Id, Usuario_Id } });
        F.cajeros.push(Usuario_Id);
      }
      const lista = await tx.listaPrecio.create({ data: { ...comun, Nombre: "Lista", PorDefecto: true } });
      const { Id: clienteId } = await persona("Cliente");
      F.cliente = clienteId;
      await tx.persona_Cliente.create({
        data: {
          Id: clienteId, CondicionIvaId: condicionIva.Id, ActivarCtaCte: true, TieneLimiteCompra: false,
          MontoMaximoCtaCte: 0, ListaPrecioId: lista.Id,
        },
      });
      await tx.carteraCliente.create({
        data: {
          PersonaClienteId: clienteId, TenantId, PreventistaUsuarioId: F.preventista,
          DiasVisita: [1, 2, 3, 4, 5, 6, 7], FechaReferencia: fechaStringADb(hoyArgentina()),
        },
      });
      F.concepto = (await tx.conceptoGastos.create({ data: { ...comun, Descripcion: "Nafta" } })).Id;
    },
    { timeout: 60_000, maxWait: 20_000 },
  );
}

/** Borra cobros, gastos, rendiciones y cajas del comercio de prueba. */
async function vaciar() {
  if (!F.tenant) throw new Error("Falta el comercio de prueba");
  const where = { TenantId: F.tenant };
  await prisma.operacionCalle.deleteMany({ where });
  await prisma.rendicionCalleMedio.deleteMany({ where: { Rendicion: where } });
  await prisma.movimientoRendicion.deleteMany({ where });
  await prisma.gastoCalle.deleteMany({ where });
  await prisma.comprobante_CuentaCorriente.deleteMany({ where: { Comprobante: where } });
  await prisma.movimiento_CuentaCorriente.deleteMany({ where: { Movimiento: where } });
  await prisma.formaPago_Cheque.deleteMany({ where: { FormaPago: where } });
  await prisma.formaPago_CtaCte.deleteMany({ where: { FormaPago: where } });
  await prisma.formaPago.deleteMany({ where });
  await prisma.movimiento.deleteMany({ where });
  await prisma.gasto.deleteMany({ where });
  await prisma.enlaceComprobante.deleteMany({ where });
  await prisma.comprobante.deleteMany({ where });
  await prisma.rendicionCalle.deleteMany({ where });
  await prisma.detalleCaja.deleteMany({ where });
  await prisma.caja.deleteMany({ where });
}

/** Cada cajero con su caja abierta y en cero (PQ2), y nadie con plata en la calle. */
async function empezar() {
  await vaciar();
  const { count } = await prisma.caja.createMany({
    data: F.cajeros.map((UsuarioAperturaId) => ({
      ...EN_CERO, TenantId: F.tenant, SucursalId: F.deposito, UsuarioAperturaId, MontoInicial: 0,
      FechaApertura: new Date(), EstaEliminado: false, ModalidadCaja: "POR_USUARIO" as const,
    })),
  });
  expect(count).toBe(2);
}

async function borrarDatos() {
  // Por el nombre único: también sirve si la creación falló a la mitad (es una sola transacción)
  const comercio = await prisma.tenant.findFirst({ where: { Nombre: COMERCIO }, select: { Id: true } });
  if (!comercio) return;
  const where = { TenantId: comercio.Id };
  F.tenant = comercio.Id;
  await vaciar();
  await prisma.contador.deleteMany({ where });
  await prisma.notificacion.deleteMany({ where });
  await prisma.conceptoGastos.deleteMany({ where });
  await prisma.configuracion.deleteMany({ where });
  await prisma.carteraCliente.deleteMany({ where });
  await prisma.perfilProveedor.deleteMany({ where });
  await prisma.perfilUsuario.deleteMany({ where });
  await prisma.perfiles.deleteMany({ where });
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

/** Todos bien, y devuelve lo que respondió cada uno. */
function todosBien<T>(res: Resultado<T>[]): T[] {
  expect(res.map((r) => r.status), JSON.stringify(res)).toEqual(res.map(() => 200));
  return res.map((r) => r.valor!);
}

const cobrar = (clave: string, monto: number, tipoPago: number = TIPO_PAGO.EFECTIVO) =>
  correr(() =>
    cobro.cobrarDeuda(ctx(), {
      clave, clienteId: Number(F.cliente), cobro: { monto, formasPago: [{ tipoPago, monto }] },
    }),
  );
const gastar = (clave: string, monto: number) =>
  correr(() => gasto.registrarGastoCalle(ctx(), { clave, conceptoId: Number(F.concepto), monto, descripcion: undefined }, null));
const rendir = (contado: number) => correr(() => rendicion.rendir(ctx(), contado));
const cajero = (n: number) => ({ tenantId: F.tenant, usuarioId: F.cajeros[n] });
const anular = (n: number, reciboId: number) =>
  correr(() => recibir.anularCobroARendir(cajero(n), reciboId, "Cargado por error"));
const recibirla = (n: number, id: bigint, efectivoEsperado: number, medios: { formaPagoId: number; confirmado: boolean }[] = []) =>
  correr(() =>
    recibir.recibirRendicion(cajero(n), {
      id: Number(id), accion: "RECIBIR", efectivoRecibido: efectivoEsperado, efectivoEsperado, medios,
      observacion: undefined, motivoSinRendir: undefined,
    }),
  );

const rendiciones = () => prisma.rendicionCalle.findMany({ where: { TenantId: F.tenant }, orderBy: { Id: "asc" } });
const recibos = () =>
  prisma.comprobante_CuentaCorriente.findMany({
    where: { Comprobante: { TenantId: F.tenant } },
    include: { Comprobante: { select: { Total: true, Numero: true, EstaEliminado: true } } },
    orderBy: { Id: "asc" },
  });
/** Lo que entró menos lo que salió en efectivo, sumando todas las cajas. */
async function efectivoEnCajas() {
  const cajas = await prisma.caja.findMany({ where: { TenantId: F.tenant } });
  return cajas.reduce((s, c) => s + Number(c.TotalEntradaEfectivo) - Number(c.TotalSalidaEfectivo), 0);
}
const movimientosDeCaja = () => prisma.movimiento.count({ where: { TenantId: F.tenant } });

/* ------------------------------ Casos ------------------------------ */

describe.skipIf(!ACTIVO)("SPEC-CALLE-003: la plata de la calle a la vez, en PostgreSQL", () => {
  beforeAll(async () => {
    prisma = (await import("@/DB/prisma")).default;
    cobro = await import("./cobro");
    gasto = await import("./gasto");
    rendicion = await import("./rendicion");
    recibir = await import("./recibir");
    handleError = (await import("@/lib/errors/handler")).handleError;
    await crearDatos();
  }, TIMEOUT);
  beforeEach(empezar, TIMEOUT);
  afterAll(async () => {
    await borrarDatos();
    await prisma.$disconnect();
  }, TIMEOUT);

  it("los primeros cobros a la vez abren una sola rendición y no tocan ninguna caja", async () => {
    todosBien(await Promise.all([cobrar("cobro-uno", 100), cobrar("cobro-dos", 200), cobrar("cobro-tres", 300)]));
    const [abierta, ...otras] = await rendiciones();
    expect(otras).toHaveLength(0);
    expect(abierta.Estado).toBe("ABIERTA");
    const guardados = await recibos();
    expect(guardados).toHaveLength(3);
    expect(guardados.every((r) => r.RendicionCalleId === abierta.Id && r.MovimientoCuentaCorrienteId === null)).toBe(true);
    expect(new Set(guardados.map((r) => r.Comprobante.Numero)).size).toBe(3);
    expect([await efectivoEnCajas(), await movimientosDeCaja()]).toEqual([0, 0]);
  }, TIMEOUT);

  it("la base no admite una segunda rendición abierta de la misma persona", async () => {
    const data = { TenantId: F.tenant, UsuarioId: F.preventista, SucursalId: F.deposito };
    await prisma.rendicionCalle.create({ data: { ...data, Numero: 900_001 } });
    await expect(prisma.rendicionCalle.create({ data: { ...data, Numero: 900_002 } })).rejects.toMatchObject({ code: "P2002" });
  }, TIMEOUT);

  it("el mismo cobro enviado tres veces a la vez: un solo recibo, y los tres reciben el mismo", async () => {
    const res = todosBien(await Promise.all([1, 2, 3].map(() => cobrar("cobro-repetido", 500))));
    expect(new Set(res.map((r) => r.excedenteId)).size).toBe(1);
    expect(res.filter((r) => !r.repetida)).toHaveLength(1);
    expect(await recibos()).toHaveLength(1);
  }, TIMEOUT);

  it("dos gastos a la vez por el mismo efectivo: entra uno solo (PQ4)", async () => {
    todosBien([await cobrar("cobro-previo", 1000)]);
    const res = await Promise.all([gastar("gasto-uno", 700), gastar("gasto-dos", 700)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 400]);
    expect(await prisma.gastoCalle.count({ where: { TenantId: F.tenant } })).toBe(1);
  }, TIMEOUT);

  it("dos cajeros reciben la misma rendición: entra en una sola caja", async () => {
    todosBien([await cobrar("cobro-previo", 1000), await gastar("gasto-previo", 300), await rendir(700)]);
    const [{ Id }] = await rendiciones();
    const res = await Promise.all([recibirla(0, Id, 700), recibirla(1, Id, 700)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(res.find((r) => r.status === 409)!.message).toMatch(/ya se recibió/);

    const [recibida] = await rendiciones();
    const gano = res.findIndex((r) => r.status === 200);
    expect(recibida).toMatchObject({ Estado: "RECIBIDA", UsuarioRecepcionId: F.cajeros[gano] });
    expect(await efectivoEnCajas()).toBe(700);
    expect(await movimientosDeCaja()).toBe(1);
    const gastos = await prisma.gasto.findMany({ where: { TenantId: F.tenant } });
    expect(gastos.map((g) => [Number(g.Monto), g.CajaId])).toEqual([[300, recibida.CajaId]]);
  }, TIMEOUT);

  it("doble clic en Recibir: entra una sola vez", async () => {
    todosBien([await cobrar("cobro-previo", 1000), await rendir(1000)]);
    const [{ Id }] = await rendiciones();
    const res = await Promise.all([recibirla(0, Id, 1000), recibirla(0, Id, 1000)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(await efectivoEnCajas()).toBe(1000);
  }, TIMEOUT);

  it("anular un cobro y recibir a la vez: o entra, o vuelve a la deuda, nunca las dos", async () => {
    for (let ronda = 1; ronda <= 4; ronda++) {
      if (ronda > 1) await empezar();
      const [a] = todosBien([await cobrar(`anulado-${ronda}`, 400), await cobrar(`queda-${ronda}`, 600)]);
      todosBien([await rendir(1000)]);
      const [{ Id }] = await rendiciones();
      const [anulado, recibido] = await Promise.all([anular(1, a.excedenteId!), recibirla(0, Id, 1000)]);
      const dice = `ronda ${ronda}: ${JSON.stringify([anulado, recibido])}`;

      expect([anulado.status, recibido.status].filter((s) => s === 200), dice).toHaveLength(1);
      const recibo = (await recibos()).find((r) => r.Id === BigInt(a.excedenteId!))!;
      const [final] = await rendiciones();
      if (recibido.status === 200) {
        expect(anulado, dice).toMatchObject({ status: 400, message: "La rendición ya se recibió" });
        expect([recibo.Comprobante.EstaEliminado, final.Estado, await efectivoEnCajas()], dice).toEqual([false, "RECIBIDA", 1000]);
      } else {
        // El cajero la revisa de nuevo y recibe lo que quedó
        expect(recibido, dice).toMatchObject({ status: 409, message: expect.stringMatching(/cambió/) });
        expect([recibo.Comprobante.EstaEliminado, final.Estado, await efectivoEnCajas()], dice).toEqual([true, "ENTREGADA", 0]);
        todosBien([await recibirla(0, Id, 600)]);
        expect(await efectivoEnCajas()).toBe(600);
      }
    }
  }, TIMEOUT);

  it("cobrar mientras se rinde: el cobro queda en la entregada o en una nueva, y no se pierde", async () => {
    for (let ronda = 1; ronda <= 4; ronda++) {
      if (ronda > 1) await empezar();
      todosBien([await cobrar(`previo-${ronda}`, 100)]);
      const [cobrado, rendido] = await Promise.all([cobrar(`durante-${ronda}`, 50), rendir(100)]);
      const dice = `ronda ${ronda}: ${JSON.stringify([cobrado, rendido])}`;
      expect([cobrado.status, rendido.status], dice).toEqual([200, 200]);

      const todas = await rendiciones();
      const total = (id: bigint) =>
        guardados.filter((r) => r.RendicionCalleId === id).reduce((s, r) => s + Number(r.Comprobante.Total), 0);
      const guardados = await recibos();
      expect(guardados, dice).toHaveLength(2);
      expect(todas[0].Estado, dice).toBe("ENTREGADA");
      // Lo que se le dijo al rendir es lo que tiene adentro: después no le entra nada
      expect(total(todas[0].Id), dice).toBe((rendido.valor as { esperado: number }).esperado);
      if (todas.length === 1) expect(total(todas[0].Id), dice).toBe(150);
      else expect([todas.length, todas[1].Estado, total(todas[1].Id)], dice).toEqual([2, "ABIERTA", 50]);
    }
  }, TIMEOUT);

  it("dos 'Rendir' a la vez: la entrega uno solo", async () => {
    todosBien([await cobrar("cobro-previo", 100)]);
    const res = await Promise.all([rendir(100), rendir(100)]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res)).toEqual([200, 409]);
    expect(await rendiciones()).toHaveLength(1);
  }, TIMEOUT);

  it("una rendición de 60 cobros se recibe de una vez, dentro del tiempo de la transacción", async () => {
    // Uno de cada tres por transferencia. De a uno, como los carga la persona
    for (let n = 1; n <= 60; n++) {
      todosBien([await cobrar(`cobro-n-${n}`, 10, n % 3 === 0 ? TIPO_PAGO.TRANSFERENCIA : TIPO_PAGO.EFECTIVO)]);
    }
    todosBien([await rendir(400)]);
    const [{ Id }] = await rendiciones();
    const { cobros } = await rendicion.leerContenido(prisma, Id).then(rendicion.contenidoDe);
    const medios = cobros
      .flatMap((c) => c.lineas)
      .filter((l) => l.tipoPago === TIPO_PAGO.TRANSFERENCIA)
      .map((l) => ({ formaPagoId: l.id, confirmado: true }));
    expect(medios).toHaveLength(20);

    const desde = performance.now();
    todosBien([await recibirla(0, Id, 400, medios)]);
    const ms = Math.round(performance.now() - desde);
    console.info(`[CALLE-003] recibir 60 cobros: ${ms} ms`);
    // La transacción se corta a los 30 s: tiene que sobrar
    expect(ms).toBeLessThan(15_000);
    expect(await movimientosDeCaja()).toBe(60);
    expect((await recibos()).every((r) => r.MovimientoCuentaCorrienteId !== null)).toBe(true);
    expect(await efectivoEnCajas()).toBe(400);
  }, 240_000);
});
