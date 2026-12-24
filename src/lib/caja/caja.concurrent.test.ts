/**
 * SPEC-CAJA-001 T18: concurrencia y gate financiero/fiscal en PostgreSQL DEV.
 *
 * Usa Prisma REAL y los locks reales (`pg_advisory_xact_lock`). Se llama a los
 * handlers de las rutas con `getAuthContext` mockeado (la identidad sale del
 * header `x-test-user`); Supabase, el correo, `after` y ARCA están mockeados.
 * NUNCA se llama a ARCA real.
 *
 * SE SALTEA salvo que exista `CAJA_DB_TESTS=1`, para que `pnpm test` nunca toque
 * la base. Correrlo SERIAL, sin otros procesos usando la base, con el `.env` de
 * DEV cargado:
 *
 *   set -a; . ./.env; set +a    (o `node --env-file=.env`)
 *   CAJA_DB_TESTS=1 npx vitest run src/lib/caja/caja.concurrent.test.ts
 *
 * Datos: un comercio propio y aislado ("CAJA-001 concurrencia"), con sus
 * sucursales, roles, usuarios, cliente, artículo y concepto de gasto. Se reutiliza
 * si ya existe. NUNCA se lee ni se modifica otro comercio. Las filas
 * transaccionales del comercio propio (cajas, comprobantes, pagos, gastos...) se
 * borran al empezar y al terminar (salvo `CAJA_DB_CONSERVAR=1`); los datos
 * maestros quedan para la próxima corrida. No se aplican migraciones, ni seeds.
 *
 * Los mocks de ARCA NO acreditan seguridad fiscal ni habilitan COMPARTIDA en
 * producción: eso lo decide el gate de SPEC-FISC-003 (plan, "Gate de integridad").
 *
 * SPEC-CAJA-002 T15 amplía el archivo (secciones 11 a 16): aperturas POR_USUARIO
 * (escenarios 3 a 6), escritura vs cierre (18), revocación de un titular sin frenar
 * a otro (24), cierre simultáneo de las últimas cajas con pendientes (32), revocación
 * vs último cierre en los dos órdenes (43 y 44) y D1 (el lock `caja:{t}:{s}` es
 * compartido para las escrituras y exclusivo para apertura y cierre). Cada escenario
 * nuevo deja el comercio propio en POR_USUARIO (herencia de A, B y D) y lo restaura al
 * terminar (`afterEach` + `resetear`). Las secciones 1 a 10 son la regresión de CAJA-001
 * con D1.
 */
import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from "vitest";
import { appendFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave, bloquearClaveCompartida } from "@/lib/db/lock";
import { claveAuthRol, claveAuthUsuario } from "@/lib/caja/autorizacionCaja";
import { claveCajaConfig, claveCajaSucursal } from "@/lib/caja/sesionCaja";
import {
  construirAgregado,
  construirSnapshotV1,
  leerFilasMonetarias,
  resumirCaja,
} from "@/lib/caja/resumenFinanciero";
import { presentarCierre, resumenDesdeCaja } from "@/lib/caja/presentacionCierre";
import {
  ESTADO_FACTURA,
  SET_PERMISSIONS,
  GET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { createError } from "@/lib/errors/types";
import { SimuladorArca } from "@/lib/facturacion/fiscal.testutils";
import type { ArcaCredenciales } from "@/lib/services/wsfev1.client";

const ACTIVO = process.env.CAJA_DB_TESTS === "1";
const TIMEOUT = 600_000;

// ---------------------------------------------------------------------------
// Mocks (solo identidad, Supabase, correo, `after` y ARCA)
// ---------------------------------------------------------------------------

const ctrl = vi.hoisted(() => {
  // Con tanta latencia al pooler remoto, el pool por defecto de Prisma se queda corto
  // para los escenarios paralelos: se amplía sólo cuando el archivo está activo.
  if (
    process.env.CAJA_DB_TESTS === "1" &&
    process.env.DATABASE_URL &&
    !process.env.DATABASE_URL.includes("connection_limit")
  ) {
    const sep = process.env.DATABASE_URL.includes("?") ? "&" : "?";
    process.env.DATABASE_URL += `${sep}connection_limit=20&pool_timeout=60`;
  }
  return {
    arcaHabilitada: false,
    /** WSFEv1 simulado (sin red): lo crea el `beforeAll` y el test decide cómo responde. */
    sim: null as unknown as import("@/lib/facturacion/fiscal.testutils").SimuladorArca,
  };
});

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/lib/caja/emailCierre", () => ({ enviarEmailCierreCaja: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({})),
}));
vi.mock("@/lib/auth/updateUserPermissions", () => ({
  actualizarPermisosUsuariosDelRol: vi.fn(async () => undefined),
}));
// El estado de ARCA lo controla el test; autorizarComprobante queda REAL.
vi.mock("@/lib/services/facturacion.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/facturacion.service")>()),
  isFacturacionElectronicaHabilitada: vi.fn(async () => ctrl.arcaHabilitada),
}));
vi.mock("@/lib/services/arca.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/arca.service")>()),
  getArcaConfig: vi.fn(),
  getPuntoVentaSucursal: vi.fn(),
}));
// WSFEv1 simulado (FISC-003): sólo se reemplaza la fábrica del cliente; el clasificador, las
// validaciones y los errores tipados son los reales. Nada sale a la red.
vi.mock("@/lib/services/wsfev1.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/wsfev1.client")>()),
  crearClienteWsfe: vi.fn((cred: ArcaCredenciales) => ctrl.sim.clientePara(cred)),
}));

// ---------------------------------------------------------------------------
// Módulos que tocan Prisma: se importan recién cuando el archivo está activo
// ---------------------------------------------------------------------------

type PrismaCliente = typeof import("@/DB/prisma").default;
let prisma: PrismaCliente;
const M = {} as {
  caja: typeof import("@/app/api/caja/route");
  comprobantes: typeof import("@/app/api/comprobantes/route");
  gastos: typeof import("@/app/api/gastos/route");
  cobros: typeof import("@/app/api/cobros/[id]/route");
  empleados: typeof import("@/app/api/empleados/route");
  roles: typeof import("@/app/api/roles/route");
  configuracion: typeof import("@/app/api/configuracion/route");
  crearVenta: typeof import("@/lib/ventas/crearVenta");
  servicios: typeof import("@/lib/services/comprobantes");
  handler: typeof import("@/lib/errors/handler");
  facturacion: typeof import("@/lib/services/facturacion.service");
  recuperacion: typeof import("@/lib/facturacion/recuperacion");
  arca: typeof import("@/lib/services/arca.service");
  auth: typeof import("@/lib/auth/getAuthUser");
};

// ---------------------------------------------------------------------------
// Fixture: comercio propio
// ---------------------------------------------------------------------------

const NOMBRE_TENANT = "CAJA-001 concurrencia";
/** CUIT ficticio de la sección 10 (ARCA simulado): distinto del de los otros archivos de concurrencia. */
const CUIT_ARCA = "20300040049";
/** Factura B según ARCA (el tipo local 2). */
const CBTE_TIPO_FACTURA_B = 6;

interface U {
  key: string;
  id: bigint;
  empleadoId: bigint;
  authUserId: string;
  esAdmin: boolean;
}

const F = {
  tenantId: BigInt(0),
  suc: {} as Record<"A" | "B" | "C" | "D", bigint>,
  u: {} as Record<"admin" | "c1" | "c2" | "c3" | "rev", U>,
  rol: {} as Record<"admin" | "cajero" | "revocable", bigint>,
  clienteId: BigInt(0),
  articuloId: BigInt(0),
  conceptoId: BigInt(0),
  marcasSk: [] as bigint[],
};

const PERMISOS_CAJERO = [
  "caja:page",
  "caja:get",
  "caja:set",
  "ventas:page",
  "ventas:get",
  "ventas:set",
  "clientes:page",
  "clientes:get",
];

const ACCESO: Record<keyof typeof F.u, Array<"A" | "B" | "C" | "D">> = {
  admin: ["A", "B", "C", "D"],
  c1: ["A", "C", "D"],
  c2: ["B", "C", "D"],
  c3: ["A", "B", "C", "D"],
  rev: ["A", "B"],
};

const informe: string[] = [];
const anotar = (linea: string) => {
  informe.push(linea);
  console.info(`[T18] ${linea}`);
  // El reporter oculta los logs de los tests que pasan: con CAJA_DB_INFORME=<archivo> quedan todos los tiempos.
  if (process.env.CAJA_DB_INFORME) appendFileSync(process.env.CAJA_DB_INFORME, `${linea}\n`);
};

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resultado normalizado de un pedido: estado HTTP, cuerpo y duración. */
interface Resp {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  ms: number;
}

async function ejecutar(fn: () => Promise<Response>): Promise<Resp> {
  const t0 = Date.now();
  const res = await fn();
  const body = await res.json().catch(() => null);
  return { status: res.status, body, ms: Date.now() - t0 };
}

/** Para llamadas directas a funciones de negocio: el error pasa por el `handleError` real. */
async function ejecutarDirecto<T>(fn: () => Promise<T>): Promise<Resp & { valor?: T }> {
  const t0 = Date.now();
  try {
    const valor = await fn();
    return { status: 201, body: null, ms: Date.now() - t0, valor };
  } catch (error) {
    const res = M.handler.handleError(error);
    return { status: res.status, body: await res.json(), ms: Date.now() - t0 };
  }
}

function peticion(
  url: string,
  u: U,
  opts: { method?: string; body?: unknown; sucursalId?: bigint } = {},
): NextRequest {
  return new NextRequest(`http://localhost:3000${url}`, {
    method: opts.method ?? "GET",
    headers: {
      "content-type": "application/json",
      "x-test-user": u.key,
      ...(opts.sucursalId ? { "x-sucursal-id": String(opts.sucursalId) } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

// --- acciones sobre las rutas reales ---------------------------------------

const abrir = (u: U, suc: bigint, montoInicial = 1000) =>
  ejecutar(() =>
    M.caja.POST(
      peticion(`/api/caja?sucursalId=${suc}`, u, {
        method: "POST",
        body: { montoInicial },
        sucursalId: suc,
      }),
    ),
  );

const cerrar = (
  u: U,
  suc: bigint,
  body: {
    montoCierre: number;
    motivoDiferencia?: string;
    cajaId?: number;
    motivoCierreExcepcional?: string;
  },
) =>
  ejecutar(() =>
    M.caja.PATCH(
      peticion(`/api/caja?accion=cerrar&sucursalId=${suc}`, u, {
        method: "PATCH",
        body,
        sucursalId: suc,
      }),
    ),
  );

type Pago = { tipoPago: number; monto: number };

function cuerpoVenta(
  pagos: Pago[],
  tipo: number = TIPO_COMPROBANTE_VENTA.FACTURA_B,
  totalExplicito?: number,
) {
  // La venta diferida no lleva formas de pago: el total se indica aparte.
  const total = totalExplicito ?? Math.round(pagos.reduce((a, p) => a + p.monto, 0) * 100) / 100;
  return {
    tipoComprobante: tipo,
    clienteId: Number(F.clienteId),
    descuento: 0,
    detalles: [
      {
        articuloId: Number(F.articuloId),
        codigo: "CAJA001",
        descripcion: "Artículo CAJA-001",
        cantidad: 1,
        precio: total,
        iva: 21,
        subtotal: total,
        costo: 0,
      },
    ],
    formasPago: pagos,
  };
}

const vender = (
  u: U,
  suc: bigint,
  pagos: Pago[],
  tipo: number = TIPO_COMPROBANTE_VENTA.FACTURA_B,
  totalExplicito?: number,
) =>
  ejecutar(() =>
    M.comprobantes.POST(
      peticion("/api/comprobantes", u, {
        method: "POST",
        body: cuerpoVenta(pagos, tipo, totalExplicito),
        sucursalId: suc,
      }),
    ),
  );

const gastar = (u: U, suc: bigint, pagos: Pago[]) =>
  ejecutar(() =>
    M.gastos.POST(
      peticion(`/api/gastos?sucursalId=${suc}`, u, {
        method: "POST",
        body: {
          conceptoGastoId: Number(F.conceptoId),
          descripcion: "Gasto CAJA-001",
          pagos,
        },
        sucursalId: suc,
      }),
    ),
  );

const cobrar = (u: U, suc: bigint, comprobanteId: number, pagos: Pago[]) =>
  ejecutar(() =>
    M.cobros.POST(
      peticion(`/api/cobros/${comprobanteId}`, u, {
        method: "POST",
        body: { formasPago: pagos },
        sucursalId: suc,
      }),
      { params: Promise.resolve({ id: String(comprobanteId) }) },
    ),
  );

const bloquearUsuario = (admin: U, objetivo: U, bloquear = true) =>
  ejecutar(() =>
    M.empleados.PATCH(
      peticion("/api/empleados", admin, {
        method: "PATCH",
        body: { usuarioId: Number(objetivo.id), bloquear },
      }),
    ),
  );

/** Venta directa (`crearVenta` real) que se queda "en vuelo" dentro de su transacción hasta abrir el gate. */
function nuevoGate() {
  let abrirGate!: () => void;
  const abierta = new Promise<void>((r) => {
    abrirGate = r;
  });
  let entrar!: () => void;
  const enVuelo = new Promise<void>((r) => {
    entrar = r;
  });
  return { abrir: abrirGate, abierta, entrar, enVuelo };
}
type Gate = ReturnType<typeof nuevoGate>;

function ventaEnVuelo(
  u: U,
  suc: bigint,
  pagos: Pago[],
  gate: Gate,
  tipo: number = TIPO_COMPROBANTE_VENTA.FACTURA_B,
  totalExplicito?: number,
) {
  const datos = M.servicios.createComprobanteBaseSchema.parse(cuerpoVenta(pagos, tipo, totalExplicito));
  return ejecutarDirecto(() =>
    M.crearVenta.crearVenta({
      tenantId: F.tenantId,
      usuarioId: u.id,
      empleadoId: u.empleadoId,
      sucursalId: suc,
      datos,
      alConfirmar: async () => {
        gate.entrar();
        await gate.abierta;
      },
    }),
  );
}

/** Espera a que la operación en vuelo haya llegado al gancho (con sus locks tomados). */
async function esperarEnVuelo(promesa: Promise<Resp>, gate: Gate) {
  await Promise.race([
    gate.enVuelo,
    promesa.then((r) => {
      throw new Error(`La operación terminó antes de llegar al gancho: ${r.status} ${JSON.stringify(r.body)}`);
    }),
  ]);
}

/** Mantiene una transacción de prueba con locks tomados hasta liberar el gate. */
function retener(
  tomar: (tx: Prisma.TransactionClient) => Promise<void>,
  alLiberar?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const gate = nuevoGate();
  const tx = prisma.$transaction(
    async (t) => {
      await tomar(t);
      gate.entrar();
      await gate.abierta;
      if (alLiberar) await alLiberar(t);
    },
    { timeout: 60_000, maxWait: 60_000 },
  );
  return { gate, tx };
}

/** ¿Hay una transacción esperando el lock advisory de esa clave? (consulta a pg_locks) */
async function hayEspera(clave: string): Promise<boolean> {
  const r = await prisma.$queryRaw<{ n: bigint }[]>`
    WITH h AS (SELECT hashtextextended(${clave}, 0) AS k)
    SELECT count(*)::bigint AS n FROM pg_locks l, h
    WHERE l.locktype = 'advisory' AND NOT l.granted
      AND l.classid::bigint = ((h.k >> 32) & 4294967295)
      AND l.objid::bigint = (h.k & 4294967295)`;
  return Number(r[0]?.n ?? 0) > 0;
}

async function hayEsperaDeFila(): Promise<boolean> {
  const r = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*)::bigint AS n FROM pg_locks
    WHERE locktype = 'transactionid' AND NOT granted`;
  return Number(r[0]?.n ?? 0) > 0;
}

async function esperarHasta(cond: () => Promise<boolean>, maxMs = 20_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (await cond()) return Date.now() - t0;
    await dormir(300);
  }
  throw new Error("Se agotó la espera de la condición (no apareció el lock en espera)");
}

async function lockLibre(clave: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const r = await tx.$queryRaw<{ ok: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${clave}, 0)) AS ok`;
    return r[0].ok;
  });
}

// --- SPEC-CAJA-002 T15: ayudas para POR_USUARIO ------------------------------

/** Las sucursales A, B y D heredan la modalidad del comercio; C conserva su COMPARTIDA propia. */
const usarPorUsuario = () =>
  prisma.configuracion.updateMany({
    where: { TenantId: F.tenantId },
    data: { ModalidadCajaPredeterminada: "POR_USUARIO" },
  });

const activarPuestoSeparado = () =>
  prisma.configuracion.updateMany({
    where: { TenantId: F.tenantId },
    data: { PuestoCajaSeparado: true },
  });

/** Abre la caja propia del usuario y comprueba que nació POR_USUARIO. */
async function abrirPropia(u: U, suc: bigint, monto = 1000): Promise<bigint> {
  const r = await abrir(u, suc, monto);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.caja.ModalidadCaja).toBe("POR_USUARIO");
  expect(BigInt(r.body.caja.UsuarioAperturaId)).toBe(u.id);
  return BigInt(r.body.caja.Id);
}

/** Crea una venta diferida (pendiente de cobro) y devuelve su comprobante. */
async function crearPendiente(u: U, suc: bigint, total = 250): Promise<bigint> {
  const r = await vender(u, suc, [], TIPO_COMPROBANTE_VENTA.FACTURA_B, total);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return BigInt(r.body.comprobante.id);
}

const estadoDe = async (comprobanteId: bigint) =>
  (await prisma.comprobante_Factura.findUniqueOrThrow({ where: { Id: comprobanteId } })).Estado;

const pendientesDe = (suc: bigint) =>
  prisma.comprobante.count({
    where: {
      TenantId: F.tenantId,
      SucursalId: suc,
      EstaEliminado: false,
      Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE },
    },
  });

/** ¿Terminó ya la promesa? (para afirmar que una operación sigue esperando). */
function seguimiento(p: Promise<unknown>) {
  const s = { terminado: false };
  void p.then(
    () => {
      s.terminado = true;
    },
    () => {
      s.terminado = true;
    },
  );
  return s;
}

/** Revocación que ya tomó `auth-usuario` exclusivo y todavía no confirmó (se confirma al soltar el gate). */
function revocacionEnVuelo(objetivo: U) {
  return retener(
    async (tx) => {
      await bloquearClave(tx, claveAuthUsuario(F.tenantId, objetivo.id));
    },
    async (tx) => {
      await tx.usuario.update({ where: { Id: objetivo.id }, data: { EstaBloqueado: true } });
    },
  );
}

/** Revocación completa con el protocolo de locks (auth-usuario exclusivo), sin pasar por la ruta. */
async function revocarRapido(objetivo: U) {
  await prisma.$transaction(
    async (tx) => {
      await bloquearClave(tx, claveAuthUsuario(F.tenantId, objetivo.id));
      await tx.usuario.update({ where: { Id: objetivo.id }, data: { EstaBloqueado: true } });
    },
    { timeout: 60_000, maxWait: 60_000 },
  );
}

/** Cobro (por el total) de una venta diferida pendiente: el único "cobro" posible con `PuestoCajaSeparado`. */
async function cobrarPendiente(u: U, suc: bigint, pendienteId: bigint) {
  const total = Number((await prisma.comprobante.findUniqueOrThrow({ where: { Id: pendienteId } })).Total);
  return cobrar(u, suc, Number(pendienteId), [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }]);
}

const quitarCajaSetAlRol = (rolId: bigint, nombre: string) =>
  ejecutar(() =>
    M.roles.PATCH(
      peticion("/api/roles", F.u.admin, {
        method: "PATCH",
        body: {
          Id: Number(rolId),
          nombre,
          tipo: "EMPLEADO",
          permisos: PERMISOS_CAJERO.filter((p) => p !== "caja:set"),
        },
      }),
    ),
  );

const cierreExcepcional = (suc: bigint, cajaId: bigint, montoCierre: number, motivo: string) =>
  cerrar(F.u.admin, suc, {
    montoCierre,
    cajaId: Number(cajaId),
    motivoCierreExcepcional: motivo,
  });

// --- lecturas de verificación ------------------------------------------------

async function cajasAbiertas(suc: bigint) {
  return prisma.caja.findMany({
    where: { TenantId: F.tenantId, SucursalId: suc, FechaCierre: null },
    select: { Id: true, UsuarioAperturaId: true, ModalidadCaja: true },
  });
}

async function contarFilas() {
  const t = F.tenantId;
  const [comprobantes, movimientos, formasPago, gastos, detalles, cajas] = await Promise.all([
    prisma.comprobante.count({ where: { TenantId: t } }),
    prisma.movimiento.count({ where: { TenantId: t } }),
    prisma.formaPago.count({ where: { TenantId: t } }),
    prisma.gasto.count({ where: { TenantId: t } }),
    prisma.detalleComprobante.count({ where: { TenantId: t } }),
    prisma.caja.count({ where: { TenantId: t } }),
  ]);
  return { comprobantes, movimientos, formasPago, gastos, detalles, cajas };
}
type Filas = Awaited<ReturnType<typeof contarFilas>>;

/** Diferencia de filas respecto de una foto previa. */
async function deltaFilas(antes: Filas): Promise<Filas> {
  const d = await contarFilas();
  return {
    comprobantes: d.comprobantes - antes.comprobantes,
    movimientos: d.movimientos - antes.movimientos,
    formasPago: d.formasPago - antes.formasPago,
    gastos: d.gastos - antes.gastos,
    detalles: d.detalles - antes.detalles,
    cajas: d.cajas - antes.cajas,
  };
}

const SIN_CAMBIOS: Filas = {
  comprobantes: 0,
  movimientos: 0,
  formasPago: 0,
  gastos: 0,
  detalles: 0,
  cajas: 0,
};

/**
 * Huérfanos: facturas cobradas sin Movimiento o con pagos que no suman su total,
 * pendientes con pagos o movimientos, pagos sin comprobante ni gasto, gastos cuyos
 * pagos no suman. Devuelve la lista de problemas (vacía = íntegro).
 */
async function auditarHuerfanos(): Promise<string[]> {
  const t = F.tenantId;
  const problemas: string[] = [];

  const facturas = await prisma.comprobante.findMany({
    where: {
      TenantId: t,
      EstaEliminado: false,
      TipoComprobante: {
        in: [
          TIPO_COMPROBANTE_VENTA.FACTURA_A,
          TIPO_COMPROBANTE_VENTA.FACTURA_B,
          TIPO_COMPROBANTE_VENTA.FACTURA_C,
        ],
      },
    },
    select: {
      Id: true,
      Total: true,
      Comprobante_Factura: { select: { Estado: true } },
      Movimiento: { where: { EstaEliminado: false }, select: { Id: true } },
      FormaPago: { where: { EstaEliminado: false }, select: { Monto: true } },
      _count: { select: { DetalleComprobante: true } },
    },
  });
  for (const f of facturas) {
    const estado = f.Comprobante_Factura?.Estado;
    const suma = f.FormaPago.reduce((a, p) => a + Number(p.Monto), 0);
    if (!f.Comprobante_Factura) problemas.push(`Comprobante ${f.Id}: sin fila de factura`);
    if (f._count.DetalleComprobante === 0) problemas.push(`Comprobante ${f.Id}: sin renglones`);
    if (estado === ESTADO_FACTURA.CONFIRMADO) {
      if (f.Movimiento.length !== 1) problemas.push(`Comprobante ${f.Id}: ${f.Movimiento.length} movimientos`);
      if (Math.abs(suma - Number(f.Total)) > 0.005) problemas.push(`Comprobante ${f.Id}: pagos ${suma} != total ${f.Total}`);
    } else if (estado === ESTADO_FACTURA.PENDIENTE) {
      if (f.Movimiento.length || f.FormaPago.length) problemas.push(`Pendiente ${f.Id} con pagos o movimiento`);
    }
  }

  const sueltas = await prisma.formaPago.count({
    where: { TenantId: t, ComprobanteId: null, GastoId: null },
  });
  if (sueltas) problemas.push(`${sueltas} FormaPago sin comprobante ni gasto`);

  const gastos = await prisma.gasto.findMany({
    where: { TenantId: t, EstaEliminado: false },
    select: {
      Id: true,
      Monto: true,
      FormaPago: { where: { EstaEliminado: false }, select: { Monto: true } },
    },
  });
  for (const g of gastos) {
    const suma = g.FormaPago.reduce((a, p) => a + Number(p.Monto), 0);
    if (Math.abs(suma - Number(g.Monto)) > 0.005) problemas.push(`Gasto ${g.Id}: pagos ${suma} != monto ${g.Monto}`);
  }

  const movs = await prisma.movimiento.findMany({
    where: { TenantId: t, EstaEliminado: false },
    select: { Id: true, SucursalId: true, Caja: { select: { SucursalId: true, TenantId: true } } },
  });
  for (const m of movs) {
    if (m.SucursalId !== m.Caja.SucursalId || m.Caja.TenantId !== t) {
      problemas.push(`Movimiento ${m.Id}: sucursal/tenant distinto del de su caja`);
    }
  }
  return problemas;
}

/** Ledger actual de una caja (lo que ve el agregado financiero). */
async function ledgerDe(cajaId: bigint) {
  const caja = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
  const filasLeidas = await leerFilasMonetarias(prisma, { tenantId: F.tenantId, cajaId });
  return {
    caja,
    agregado: construirAgregado(filasLeidas, {
      tenantId: F.tenantId,
      cajaId,
      sucursalId: caja.SucursalId,
      montoInicial: caja.MontoInicial,
    }),
  };
}

/** Una caja cerrada nueva: snapshot = ledger final, esperado = ledger, y nada escrito después del cierre. */
async function verificarCierreConsistente(cajaId: bigint) {
  const { caja, agregado } = await ledgerDe(cajaId);
  expect(caja.FechaCierre).not.toBeNull();
  expect(caja.VersionResumenCierre).toBe(1);
  expect((caja.ResumenFinancieroCierre as { filas: unknown }).filas).toEqual(
    construirSnapshotV1(agregado).filas,
  );
  expect(caja.EfectivoEsperadoCierre?.toFixed(2)).toBe(agregado.efectivoEsperado);
  expect(agregado.integro).toBe(true);

  const cierre = caja.FechaCierre as Date;
  const [movPosteriores, gastosPosteriores] = await Promise.all([
    prisma.movimiento.count({ where: { CajaId: cajaId, Fecha: { gt: cierre } } }),
    prisma.gasto.count({ where: { CajaId: cajaId, Fecha: { gt: cierre } } }),
  ]);
  expect(movPosteriores).toBe(0);
  expect(gastosPosteriores).toBe(0);
  return { caja, agregado };
}

/** Caja que sigue abierta: sin ninguna marca de cierre a medias. */
async function verificarSinCierreParcial(cajaId: bigint) {
  const caja = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
  expect(caja.FechaCierre).toBeNull();
  expect(caja.UsuarioCierreId).toBeNull();
  expect(caja.MontoCierre).toBeNull();
  expect(caja.EfectivoEsperadoCierre).toBeNull();
  expect(caja.DiferenciaCierre).toBeNull();
  expect(caja.ResumenFinancieroCierre).toBeNull();
  expect(caja.VersionResumenCierre).toBeNull();
  expect(caja.TipoCierre).toBeNull();
}

// ---------------------------------------------------------------------------
// Alta del fixture y limpieza (solo filas del comercio propio)
// ---------------------------------------------------------------------------

async function purgarTransaccional(tenantId: bigint) {
  const t = tenantId;
  // Fiscal (FISC-003): eventos, reserva de la serie y intentos antes de la factura y del comprobante.
  await prisma.eventoIntentoFiscal.deleteMany({ where: { TenantId: t } });
  await prisma.$executeRaw`
    UPDATE "SerieFiscal" SET "ReservaActivaIntentoId" = NULL
    WHERE "CuitEmisor" = ${CUIT_ARCA}
       OR "Id" IN (SELECT "SerieFiscalId" FROM "IntentoFacturaElectronica" WHERE "TenantId" = ${t} AND "SerieFiscalId" IS NOT NULL)`;
  await prisma.intentoFacturaElectronica.deleteMany({ where: { TenantId: t } });
  await prisma.serieFiscal.deleteMany({ where: { CuitEmisor: CUIT_ARCA } });
  await prisma.formaPago_CtaCte.deleteMany({ where: { FormaPago: { TenantId: t } } });
  await prisma.formaPago_Tarjeta.deleteMany({ where: { FormaPago: { TenantId: t } } });
  await prisma.formaPago_Cheque.deleteMany({ where: { FormaPago: { TenantId: t } } });
  await prisma.movimiento_CuentaCorriente.deleteMany({ where: { Movimiento: { TenantId: t } } });
  await prisma.movimiento_CuentaCorrienteProveedor.deleteMany({ where: { Movimiento: { TenantId: t } } });
  await prisma.comprobante_CuentaCorriente.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.formaPago.deleteMany({ where: { TenantId: t } });
  await prisma.movimiento.deleteMany({ where: { TenantId: t } });
  await prisma.detalleCaja.deleteMany({ where: { TenantId: t } });
  await prisma.gasto.deleteMany({ where: { TenantId: t } });
  await prisma.detalleComprobante.deleteMany({ where: { TenantId: t } });
  await prisma.facturaElectronicaIva.deleteMany({ where: { FacturaElectronica: { TenantId: t } } });
  await prisma.facturaElectronica.deleteMany({ where: { TenantId: t } });
  await prisma.enlaceComprobante.deleteMany({ where: { TenantId: t } });
  await prisma.comprobante_Factura.deleteMany({ where: { Comprobante: { TenantId: t } } });
  await prisma.comprobante.deleteMany({ where: { TenantId: t } });
  await prisma.caja.deleteMany({ where: { TenantId: t } });
  await prisma.notificacion.deleteMany({ where: { TenantId: t } });
  await prisma.auditoriaEmpleado.deleteMany({ where: { TenantId: t } });
}

async function asegurarFixture() {
  const plan = await prisma.planSaaS.findFirst({ orderBy: { Id: "asc" } });
  if (!plan) throw new Error("No hay planes SaaS en la base de DEV");
  const localidad = await prisma.localidad.findFirst({ orderBy: { Id: "asc" } });
  if (!localidad) throw new Error("No hay localidades en la base de DEV");
  const condIva = await prisma.condicionIva.findFirst({
    where: { Descripcion: { contains: "Consumidor Final", mode: "insensitive" } },
  });
  if (!condIva) throw new Error("No existe la condición de IVA Consumidor Final");
  const iva21 = await prisma.iva.findFirst({ where: { Porcentaje: 21, EstaEliminado: false } });
  if (!iva21) throw new Error("No existe el IVA 21%");

  let tenant = await prisma.tenant.findFirst({ where: { Nombre: NOMBRE_TENANT } });
  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: {
        Nombre: NOMBRE_TENANT,
        PlanId: plan.Id,
        EstaActivo: true,
        OnboardingCompleto: true,
        EstaEliminado: false,
      },
    });
  }
  // Salvaguarda: este archivo jamás debe trabajar sobre otro comercio.
  expect(tenant.Nombre).toBe(NOMBRE_TENANT);
  const T = tenant.Id;
  F.tenantId = T;

  // Sucursales
  for (const [clave, nombre, principal] of [
    ["A", "CAJA-001 Sucursal A", true],
    ["B", "CAJA-001 Sucursal B", false],
    ["C", "CAJA-001 Sucursal C (compartida)", false],
    ["D", "CAJA-001 Sucursal D", false],
  ] as const) {
    const existente = await prisma.sucursal.findFirst({ where: { TenantId: T, Nombre: nombre } });
    const s =
      existente ??
      (await prisma.sucursal.create({
        data: { TenantId: T, Nombre: nombre, EsPrincipal: principal, EstaActiva: true, EstaEliminado: false },
      }));
    F.suc[clave] = s.Id;
  }

  // Roles y permisos (los permisos son del catálogo global: solo se leen)
  const claves = PERMISOS_CAJERO;
  const permisos = await prisma.permiso.findMany({ where: { Clave: { in: claves } } });
  if (permisos.length !== claves.length) {
    throw new Error(
      `Faltan permisos en el catálogo global: ${claves.filter((c) => !permisos.some((p) => p.Clave === c)).join(", ")}`,
    );
  }
  for (const [clave, descripcion, tipo] of [
    ["admin", "CAJA-001 Administrador", "ADMINISTRADOR"],
    ["cajero", "CAJA-001 Cajero", "EMPLEADO"],
    ["revocable", "CAJA-001 Cajero revocable", "EMPLEADO"],
  ] as const) {
    const existente = await prisma.perfiles.findFirst({ where: { TenantId: T, Descripcion: descripcion } });
    const p =
      existente ??
      (await prisma.perfiles.create({
        data: { TenantId: T, Descripcion: descripcion, Tipo: tipo, EstaEliminado: false },
      }));
    F.rol[clave] = p.Id;
  }

  // Usuarios
  const definiciones = [
    ["admin", "Admin", "admin"],
    ["c1", "Cajero Uno", "cajero"],
    ["c2", "Cajero Dos", "cajero"],
    ["c3", "Cajero Tres", "cajero"],
    ["rev", "Cajero Revocable", "revocable"],
  ] as const;
  let legajo = 9000;
  for (const [clave, nombre, rol] of definiciones) {
    legajo += 1;
    const login = `caja001conc_${clave}`;
    let usuario = await prisma.usuario.findFirst({ where: { Nombre: login } });
    if (usuario && usuario.TenantId !== T) {
      throw new Error(`El usuario ${login} existe en otro comercio: no se toca`);
    }
    if (!usuario) {
      const persona = await prisma.persona.create({
        data: {
          TenantId: T,
          Apellido: "CAJA-001",
          Nombre: nombre,
          Direccion: "Prueba de concurrencia",
          LocalidadId: localidad.Id,
          EstaEliminado: false,
        },
      });
      await prisma.persona_Empleado.create({ data: { Id: persona.Id, Legajo: legajo } });
      usuario = await prisma.usuario.create({
        data: {
          EmpleadoId: persona.Id,
          Nombre: login,
          EstaBloqueado: false,
          EstaEliminado: false,
          TenantId: T,
          AuthUserId: `caja001-conc-${clave}`,
        },
      });
    }
    F.u[clave] = {
      key: clave,
      id: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      authUserId: usuario.AuthUserId,
      esAdmin: clave === "admin",
    };
    await prisma.perfilUsuario.createMany({
      data: [{ Perfil_Id: F.rol[rol === "admin" ? "admin" : rol], Usuario_Id: usuario.Id, TenantId: T }],
      skipDuplicates: true,
    });
    await prisma.usuarioSucursal.createMany({
      data: ACCESO[clave].map((s, i) => ({
        UsuarioId: usuario.Id,
        SucursalId: F.suc[s],
        TenantId: T,
        EsDefault: i === 0,
      })),
      skipDuplicates: true,
    });
  }

  // Cliente con cuenta corriente
  let cliente = await prisma.persona.findFirst({
    where: { TenantId: T, Apellido: "CAJA-001", Nombre: "Cliente con cuenta corriente" },
  });
  if (!cliente) {
    cliente = await prisma.persona.create({
      data: {
        TenantId: T,
        Apellido: "CAJA-001",
        Nombre: "Cliente con cuenta corriente",
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidad.Id,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Cliente.create({
      data: {
        Id: cliente.Id,
        CondicionIvaId: condIva.Id,
        ActivarCtaCte: true,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
      },
    });
  }
  F.clienteId = cliente.Id;

  // Catálogos del comercio, artículo y concepto de gasto
  const buscarOCrear = async <R extends { Id: bigint }>(
    buscar: () => Promise<R | null>,
    crear: () => Promise<R>,
  ) => (await buscar()) ?? (await crear());
  const marca = await buscarOCrear(
    () => prisma.marca.findFirst({ where: { TenantId: T, Descripcion: "CAJA-001 marca" } }),
    () => prisma.marca.create({ data: { TenantId: T, Descripcion: "CAJA-001 marca", EstaEliminado: false } }),
  );
  const rubro = await buscarOCrear(
    () => prisma.rubro.findFirst({ where: { TenantId: T, Descripcion: "CAJA-001 rubro" } }),
    () => prisma.rubro.create({ data: { TenantId: T, Descripcion: "CAJA-001 rubro", EstaEliminado: false } }),
  );
  const unidad = await buscarOCrear(
    () => prisma.unidadMedida.findFirst({ where: { TenantId: T, Descripcion: "CAJA-001 unidad" } }),
    () => prisma.unidadMedida.create({ data: { TenantId: T, Descripcion: "CAJA-001 unidad", EstaEliminado: false } }),
  );
  const articulo = await buscarOCrear(
    () => prisma.articulo.findFirst({ where: { TenantId: T, Descripcion: "Artículo CAJA-001" } }),
    () =>
      prisma.articulo.create({
        data: {
          TenantId: T,
          MarcaId: marca.Id,
          RubroId: rubro.Id,
          UnidadMedidaId: unidad.Id,
          IvaId: iva21.Id,
          Codigo: 1,
          CodigoBarra: "CAJA001",
          Descripcion: "Artículo CAJA-001",
          PrecioCosto: 0,
          ActivarLimiteVenta: false,
          LimiteVenta: 0,
          ActivarHoraVenta: false,
          HoraLimiteVentaDesde: new Date(0),
          HoraLimiteVentaHasta: new Date(0),
          PermiteStockNegativo: true,
          DescuentaStock: false,
          StockMinimo: 0,
          VencimientoDias: 0,
          EstaEliminado: false,
        },
      }),
  );
  F.articuloId = articulo.Id;
  const concepto = await buscarOCrear(
    () => prisma.conceptoGastos.findFirst({ where: { TenantId: T, Descripcion: "CAJA-001 gasto" } }),
    () => prisma.conceptoGastos.create({ data: { TenantId: T, Descripcion: "CAJA-001 gasto", EstaEliminado: false } }),
  );
  F.conceptoId = concepto.Id;

  // Dos filas para la prueba de aislamiento serializable (40001)
  F.marcasSk = [];
  for (const d of ["CAJA-001 serializable 1", "CAJA-001 serializable 2"]) {
    const m = await buscarOCrear(
      () => prisma.marca.findFirst({ where: { TenantId: T, Descripcion: d } }),
      () => prisma.marca.create({ data: { TenantId: T, Descripcion: d, EstaEliminado: false } }),
    );
    F.marcasSk.push(m.Id);
  }

  // Configuración del comercio
  const config = await prisma.configuracion.findFirst({ where: { TenantId: T, EstaEliminado: false } });
  if (!config) {
    await prisma.configuracion.create({
      data: {
        TenantId: T,
        RazonSocial: "CAJA-001 concurrencia SRL",
        Cuit: "20111111112",
        Direccion: "Prueba 123",
        LocalidadId: localidad.Id,
        FacturaDescuentaStock: false,
        PresupuestoDescuentaStock: false,
        RemitoDescuentaStock: false,
        ActualizaCostoDesdeCompra: false,
        ModificaPrecioVentaDesdeCompra: false,
        Imprimir: false,
        TipoFormaPagoPorDefectoVenta: 1,
        TipoFormaPagoPorDefectoCompra: 1,
        UnificarRenglonesIngresarMismoProducto: false,
        IngresoManualCajaInicial: true,
        PuestoCajaSeparado: false,
        ActivarRetiroDeCaja: false,
        MontoMaximoRetiroCaja: 0,
        ActivarBascula: false,
        EtiquetaPorPeso: false,
        EstaEliminado: false,
        NotificacionesStockBajo: false,
      },
    });
  }
}

/** Deja el comercio propio en el estado base, sin tocar nada de otro comercio. */
async function resetear() {
  const t = F.tenantId;
  ctrl.arcaHabilitada = false;
  vi.mocked(M.arca.getArcaConfig).mockReset();
  vi.mocked(M.arca.getPuntoVentaSucursal).mockReset();
  ctrl.sim.reiniciar();

  await Promise.all([
    prisma.caja.updateMany({
      where: { TenantId: t, FechaCierre: null },
      data: { FechaCierre: new Date(), UsuarioCierreId: F.u.admin.id, MontoCierre: 0 },
    }),
    prisma.comprobante.updateMany({
      where: {
        TenantId: t,
        EstaEliminado: false,
        Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE },
      },
      data: { EstaEliminado: true },
    }),
    prisma.usuario.updateMany({
      where: { TenantId: t },
      data: { EstaBloqueado: false, EstaEliminado: false },
    }),
    prisma.configuracion.updateMany({
      where: { TenantId: t },
      data: { ModalidadCajaPredeterminada: "TURNO_UNICO", PuestoCajaSeparado: false, AfipHabilitado: false },
    }),
  ]);
  await prisma.sucursal.updateMany({
    where: { TenantId: t },
    data: { EstaActiva: true, EstaEliminado: false, ModalidadCaja: null },
  });
  await prisma.sucursal.update({ where: { Id: F.suc.C }, data: { ModalidadCaja: "COMPARTIDA" } });

  // Permisos canónicos de los dos roles de cajero (por si un test los revocó)
  const permisos = await prisma.permiso.findMany({ where: { Clave: { in: PERMISOS_CAJERO } } });
  for (const rolId of [F.rol.cajero, F.rol.revocable]) {
    const actuales = await prisma.perfilPermiso.findMany({
      where: { PerfilId: rolId },
      select: { PermisoId: true },
    });
    const ok =
      actuales.length === permisos.length &&
      permisos.every((p) => actuales.some((a) => a.PermisoId === p.Id));
    if (!ok) {
      await prisma.perfilPermiso.deleteMany({ where: { PerfilId: rolId } });
      await prisma.perfilPermiso.createMany({
        data: permisos.map((p) => ({ PerfilId: rolId, PermisoId: p.Id, TenantId: t })),
        skipDuplicates: true,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Escenarios
// ---------------------------------------------------------------------------

describe.skipIf(!ACTIVO)(
  "CAJA-001 T18: concurrencia y gate financiero/fiscal (PostgreSQL DEV)",
  { timeout: TIMEOUT },
  () => {
    beforeAll(async () => {
      if (process.env.DATABASE_URL === "postgresql://test:test@localhost:5432/test") {
        throw new Error(
          "DATABASE_URL es el valor por defecto de los tests: cargá el .env de DEV antes de correr CAJA_DB_TESTS=1",
        );
      }
      ctrl.sim = new SimuladorArca();
      ({ default: prisma } = await import("@/DB/prisma"));
      M.caja = await import("@/app/api/caja/route");
      M.comprobantes = await import("@/app/api/comprobantes/route");
      M.gastos = await import("@/app/api/gastos/route");
      M.cobros = await import("@/app/api/cobros/[id]/route");
      M.empleados = await import("@/app/api/empleados/route");
      M.roles = await import("@/app/api/roles/route");
      M.configuracion = await import("@/app/api/configuracion/route");
      M.crearVenta = await import("@/lib/ventas/crearVenta");
      M.servicios = await import("@/lib/services/comprobantes");
      M.handler = await import("@/lib/errors/handler");
      M.facturacion = await import("@/lib/services/facturacion.service");
      M.recuperacion = await import("@/lib/facturacion/recuperacion");
      M.arca = await import("@/lib/services/arca.service");
      M.auth = await import("@/lib/auth/getAuthUser");

      // La identidad de cada pedido sale de su header: permite pedidos paralelos de usuarios distintos.
      const usuarios = new Map<string, U>();
      vi.mocked(M.auth.getAuthContext).mockImplementation((async (opts?: { req?: NextRequest }) => {
        const key = opts?.req?.headers.get("x-test-user") ?? "";
        const u = usuarios.get(key);
        if (!u) throw createError.unauthorized("No autenticado");
        return {
          user: { id: u.authUserId },
          tenantId: Number(F.tenantId),
          usuarioId: Number(u.id),
          sucursalId: Number(opts?.req?.headers.get("x-sucursal-id") ?? 0),
          isSuperAdmin: false,
          isAdministrador: u.esAdmin,
          permissions: [],
        };
      }) as unknown as typeof M.auth.getAuthContext);

      const previo = await prisma.tenant.findFirst({ where: { Nombre: NOMBRE_TENANT } });
      if (previo) await purgarTransaccional(previo.Id);
      await asegurarFixture();
      for (const u of Object.values(F.u)) usuarios.set(u.key, u);

      const host = new URL(process.env.DATABASE_URL ?? "postgresql://?").host;
      anotar(`entorno: ${host}; comercio "${NOMBRE_TENANT}" Id=${F.tenantId}`);
    }, TIMEOUT);

    afterAll(async () => {
      if (prisma && F.tenantId && process.env.CAJA_DB_CONSERVAR !== "1") {
        await resetear();
        await purgarTransaccional(F.tenantId);
      }
      anotar("fin de la corrida");
    }, TIMEOUT);

    beforeEach(async () => {
      await resetear();
    }, TIMEOUT);

    // -----------------------------------------------------------------------
    describe("0. Entorno DEV", () => {
      it("la migración está aplicada, los CHECK existen y el comercio es el propio", async () => {
        const mig = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`
          SELECT migration_name, finished_at FROM "_prisma_migrations"
          WHERE migration_name = '20261210120000_caja_nucleo_transversal'`;
        expect(mig).toHaveLength(1);
        expect(mig[0].finished_at).not.toBeNull();

        const checks = await prisma.$queryRaw<{ conname: string }[]>`
          SELECT conname FROM pg_constraint
          WHERE conname IN (
            'Caja_DiferenciaCierre_consistente_check',
            'Caja_MotivoDiferencia_requerido_check',
            'Caja_MotivoCierreExcepcional_requerido_check')`;
        expect(checks).toHaveLength(3);

        const tenant = await prisma.tenant.findUniqueOrThrow({ where: { Id: F.tenantId } });
        expect(tenant.Nombre).toBe(NOMBRE_TENANT);
        // Todos los usuarios del fixture pertenecen al comercio propio.
        const ajenos = await prisma.usuario.count({
          where: { Id: { in: Object.values(F.u).map((u) => u.id) }, TenantId: { not: F.tenantId } },
        });
        expect(ajenos).toBe(0);
      });
    });

    // -----------------------------------------------------------------------
    describe("1. Aperturas simultáneas", () => {
      it("tres usuarios abren a la vez en la misma sucursal: una abre y las otras dan 409", async () => {
        const res = await Promise.all([
          abrir(F.u.c1, F.suc.A),
          abrir(F.u.c3, F.suc.A),
          abrir(F.u.rev, F.suc.A),
        ]);
        anotar(`1a aperturas simultáneas misma sucursal: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
        const ok = res.filter((r) => r.status === 200);
        const conflictos = res.filter((r) => r.status === 409);
        expect(ok).toHaveLength(1);
        expect(conflictos).toHaveLength(2);

        const abiertas = await cajasAbiertas(F.suc.A);
        expect(abiertas).toHaveLength(1);
        expect(Number(abiertas[0].Id)).toBe(ok[0].body.caja.Id);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("aperturas en sucursales distintas no se esperan entre sí", async () => {
        // Referencia: una apertura sola, en una sucursal que no participa de la prueba paralela.
        const sola = await abrir(F.u.c2, F.suc.C);
        expect(sola.status).toBe(200);

        const t0 = Date.now();
        const res = await Promise.all([
          abrir(F.u.c1, F.suc.A),
          abrir(F.u.c2, F.suc.B),
          abrir(F.u.c3, F.suc.D),
        ]);
        const total = Date.now() - t0;
        anotar(
          `1b aperturas en 3 sucursales distintas: sola=${sola.ms} ms; paralelas=${res.map((r) => r.ms).join("/")} ms; total=${total} ms`,
        );
        expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
        // Si se esperaran, el total sería ~3 veces la apertura sola; en paralelo, ~1 vez.
        expect(total).toBeLessThan(sola.ms * 2);
        for (const s of [F.suc.A, F.suc.B, F.suc.C, F.suc.D]) {
          expect(await cajasAbiertas(s)).toHaveLength(1);
        }
      });
    });

    // -----------------------------------------------------------------------
    describe("2. CAJA-4 por sucursal", () => {
      it("el mismo responsable no abre dos cajas en la misma sucursal (apertura doble simultánea)", async () => {
        const res = await Promise.all([abrir(F.u.c1, F.suc.A), abrir(F.u.c1, F.suc.A)]);
        anotar(`2a CAJA-4 misma sucursal: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
        expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
        const perdedora = res.find((r) => r.status === 409)!;
        expect(JSON.stringify(perdedora.body)).toMatch(/Ya tenés una caja abierta en esta sucursal/);
        const abiertas = await cajasAbiertas(F.suc.A);
        expect(abiertas).toHaveLength(1);
        expect(abiertas[0].UsuarioAperturaId).toBe(F.u.c1.id);
      });

      it("el mismo responsable sí abre en sucursales distintas, en paralelo", async () => {
        const sola = await abrir(F.u.c3, F.suc.B);
        expect(sola.status).toBe(200);

        const t0 = Date.now();
        const res = await Promise.all([
          abrir(F.u.c1, F.suc.A),
          abrir(F.u.c1, F.suc.C),
          abrir(F.u.c1, F.suc.D),
        ]);
        const total = Date.now() - t0;
        anotar(`2b mismo responsable en 3 sucursales: ${res.map((r) => r.ms).join("/")} ms; total=${total} ms (sola=${sola.ms} ms)`);
        expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
        expect(total).toBeLessThan(sola.ms * 2);
        const propias = await prisma.caja.count({
          where: { TenantId: F.tenantId, UsuarioAperturaId: F.u.c1.id, FechaCierre: null },
        });
        expect(propias).toBe(3);

        // Pero una segunda en la misma sucursal sigue prohibida.
        const repetida = await abrir(F.u.c1, F.suc.A);
        expect(repetida.status).toBe(409);
        expect(await cajasAbiertas(F.suc.A)).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    describe("3. Cambio de modalidad predeterminada vs apertura (caja-config)", () => {
      const cuerpoConfig = async (modalidad: "TURNO_UNICO" | "COMPARTIDA") => {
        const c = await prisma.configuracion.findFirstOrThrow({ where: { TenantId: F.tenantId } });
        return {
          razonSocial: c.RazonSocial,
          cuit: c.Cuit,
          direccion: c.Direccion,
          localidadId: Number(c.LocalidadId),
          modalidadCajaPredeterminada: modalidad,
        };
      };
      const cambiarModalidad = async (modalidad: "TURNO_UNICO" | "COMPARTIDA") =>
        ejecutar(async () =>
          M.configuracion.PUT(
            peticion("/api/configuracion", F.u.admin, { method: "PUT", body: await cuerpoConfig(modalidad) }),
          ),
        );

      it("una apertura en curso (caja-config compartido) hace esperar al cambio de modalidad", async () => {
        const retenida = retener((tx) => bloquearClaveCompartida(tx, claveCajaConfig(F.tenantId)));
        await retenida.gate.enVuelo;
        const cambio = cambiarModalidad("COMPARTIDA");
        const t0 = await esperarHasta(() => hayEspera(claveCajaConfig(F.tenantId)));
        let terminado = false;
        void cambio.then(() => (terminado = true));
        await dormir(1000);
        expect(terminado).toBe(false);
        retenida.gate.abrir();
        await retenida.tx;
        const r = await cambio;
        anotar(`3a cambio de modalidad esperó a la apertura en curso: en espera tras ${t0} ms; total ${r.ms} ms; status ${r.status}`);
        expect(r.status).toBe(200);
        const c = await prisma.configuracion.findFirstOrThrow({ where: { TenantId: F.tenantId } });
        expect(c.ModalidadCajaPredeterminada).toBe("COMPARTIDA");
      });

      it("un cambio de modalidad en curso (caja-config exclusivo) hace esperar a la apertura, que ve el valor nuevo", async () => {
        const retenida = retener(
          async (tx) => {
            await bloquearClave(tx, claveCajaConfig(F.tenantId));
          },
          async (tx) => {
            await tx.configuracion.updateMany({
              where: { TenantId: F.tenantId },
              data: { ModalidadCajaPredeterminada: "COMPARTIDA" },
            });
          },
        );
        await retenida.gate.enVuelo;
        const apertura = abrir(F.u.c1, F.suc.A);
        const t0 = await esperarHasta(() => hayEspera(claveCajaConfig(F.tenantId)));
        let terminado = false;
        void apertura.then(() => (terminado = true));
        await dormir(800);
        expect(terminado).toBe(false);
        retenida.gate.abrir();
        await retenida.tx;
        const r = await apertura;
        anotar(`3b apertura esperó al cambio de modalidad: en espera tras ${t0} ms; total ${r.ms} ms; status ${r.status}`);
        expect(r.status).toBe(200);
        // Nunca observa una modalidad a medias: la sucursal A hereda y la caja nace COMPARTIDA.
        expect(r.body.caja.ModalidadCaja).toBe("COMPARTIDA");
      });

      it("carrera real: la caja abierta siempre tiene la modalidad vigente de su sucursal", async () => {
        for (let i = 0; i < 2; i++) {
          if (i > 0) await resetear();
          const [apertura, cambio] = await Promise.all([
            abrir(F.u.c1, F.suc.A),
            cambiarModalidad("COMPARTIDA"),
          ]);
          const config = await prisma.configuracion.findFirstOrThrow({ where: { TenantId: F.tenantId } });
          const abiertas = await prisma.caja.findMany({
            where: { TenantId: F.tenantId, SucursalId: F.suc.A, FechaCierre: null },
          });
          anotar(`3c carrera #${i + 1}: apertura=${apertura.status} (${apertura.ms} ms), cambio=${cambio.status} (${cambio.ms} ms), config=${config.ModalidadCajaPredeterminada}`);
          expect([200, 409]).toContain(apertura.status);
          expect([200, 409]).toContain(cambio.status);
          if (apertura.status === 200 && cambio.status === 200) {
            // El cambio ganó el lock: la apertura vio la modalidad nueva.
            expect(abiertas[0].ModalidadCaja).toBe("COMPARTIDA");
          }
          if (apertura.status === 200 && cambio.status === 409) {
            // La apertura ganó: la modalidad no cambia con una sesión abierta.
            expect(config.ModalidadCajaPredeterminada).toBe("TURNO_UNICO");
            expect(abiertas[0].ModalidadCaja).toBe("TURNO_UNICO");
          }
          // Invariante: ninguna caja abierta contradice la modalidad vigente de su sucursal (hereda).
          for (const c of abiertas) expect(c.ModalidadCaja).toBe(config.ModalidadCajaPredeterminada);
        }
      });
    });

    // -----------------------------------------------------------------------
    describe("4. Revocación vs operación (auth-usuario / auth-rol)", () => {
      it("revocación exclusiva en curso: la escritura nueva espera y, tras revocar, falla con 403 sin dejar filas", async () => {
        expect((await abrir(F.u.rev, F.suc.B)).status).toBe(200);
        const antes = await contarFilas();

        const retenida = retener(
          async (tx) => {
            await bloquearClave(tx, claveAuthUsuario(F.tenantId, F.u.rev.id));
          },
          async (tx) => {
            await tx.usuario.update({ where: { Id: F.u.rev.id }, data: { EstaBloqueado: true } });
          },
        );
        await retenida.gate.enVuelo;
        const venta = vender(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
        const t0 = await esperarHasta(() => hayEspera(claveAuthUsuario(F.tenantId, F.u.rev.id)));
        let terminada = false;
        void venta.then(() => (terminada = true));
        await dormir(800);
        expect(terminada).toBe(false);
        retenida.gate.abrir();
        await retenida.tx;
        const r = await venta;
        anotar(`4a venta esperó a la revocación: en espera tras ${t0} ms; total ${r.ms} ms; status ${r.status}`);
        expect(r.status).toBe(403);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
      });

      it("una venta en vuelo (lock compartido) hace esperar al bloqueo de usuario; después de bloquear, la escritura nueva falla", async () => {
        expect((await abrir(F.u.rev, F.suc.B)).status).toBe(200);
        const cajaB = (await cajasAbiertas(F.suc.B))[0];

        const gate = nuevoGate();
        const enVuelo = ventaEnVuelo(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], gate);
        await esperarEnVuelo(enVuelo, gate);

        const bloqueo = bloquearUsuario(F.u.admin, F.u.rev);
        const t0 = await esperarHasta(() => hayEspera(claveAuthUsuario(F.tenantId, F.u.rev.id)));
        let terminado = false;
        void bloqueo.then(() => (terminado = true));
        await dormir(800);
        // El exclusivo (revocación) espera al compartido (venta en curso).
        expect(terminado).toBe(false);
        gate.abrir();
        const [v, b] = await Promise.all([enVuelo, bloqueo]);
        anotar(`4b bloqueo esperó a la venta en vuelo: en espera tras ${t0} ms; venta=${v.status} (${v.ms} ms); bloqueo=${b.status} (${b.ms} ms)`);
        expect(v.status).toBe(201);
        expect(b.status).toBe(200);
        expect((await prisma.usuario.findUniqueOrThrow({ where: { Id: F.u.rev.id } })).EstaBloqueado).toBe(true);

        // La operación ya serializada quedó completa (con su movimiento y pagos).
        const movs = await prisma.movimiento.count({ where: { CajaId: cajaB.Id } });
        expect(movs).toBe(1);

        // Después de revocar, la escritura nueva falla y no deja nada.
        const antes = await contarFilas();
        const nueva = await vender(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 }]);
        expect(nueva.status).toBe(403);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
        // El bloqueo no cierra ni borra la sesión (plan, ciclo de vida).
        expect(await cajasAbiertas(F.suc.B)).toHaveLength(1);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("cambio de permisos de un rol: espera a la venta en vuelo (auth-rol compartido) y después revoca caja:set", async () => {
        expect((await abrir(F.u.rev, F.suc.B)).status).toBe(200);

        const gate = nuevoGate();
        const enVuelo = ventaEnVuelo(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], gate);
        await esperarEnVuelo(enVuelo, gate);

        const sinCajaSet = PERMISOS_CAJERO.filter((p) => p !== "caja:set");
        const cambioRol = ejecutar(() =>
          M.roles.PATCH(
            peticion("/api/roles", F.u.admin, {
              method: "PATCH",
              body: {
                Id: Number(F.rol.revocable),
                nombre: "CAJA-001 Cajero revocable",
                tipo: "EMPLEADO",
                permisos: sinCajaSet,
              },
            }),
          ),
        );
        const t0 = await esperarHasta(() => hayEspera(claveAuthRol(F.tenantId, F.rol.revocable)));
        let terminado = false;
        void cambioRol.then(() => (terminado = true));
        await dormir(800);
        expect(terminado).toBe(false);
        gate.abrir();
        const [v, c] = await Promise.all([enVuelo, cambioRol]);
        anotar(`4c cambio de rol esperó a la venta en vuelo: en espera tras ${t0} ms; venta=${v.status}; rol=${c.status} (${c.ms} ms)`);
        expect(v.status).toBe(201);
        expect(c.status).toBe(200);

        const antes = await contarFilas();
        const nueva = await vender(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 }]);
        anotar(`4c venta posterior a la revocación del rol: ${nueva.status}`);
        expect(nueva.status).toBe(403);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
      });

      it("carrera real bloqueo vs venta: la venta termina completa o falla con 403 sin filas", async () => {
        expect((await abrir(F.u.rev, F.suc.B)).status).toBe(200);
        const antes = await contarFilas();
        const [venta, bloqueo] = await Promise.all([
          vender(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]),
          bloquearUsuario(F.u.admin, F.u.rev),
        ]);
        anotar(`4d carrera bloqueo vs venta: venta=${venta.status} (${venta.ms} ms), bloqueo=${bloqueo.status} (${bloqueo.ms} ms)`);
        expect(bloqueo.status).toBe(200);
        expect([201, 403, 409]).toContain(venta.status);
        const d = await deltaFilas(antes);
        if (venta.status === 201) {
          expect(d).toMatchObject({ comprobantes: 1, movimientos: 1, formasPago: 1 });
        } else {
          expect(d).toEqual(SIN_CAMBIOS);
        }
        // Lo que llega después del bloqueo ya no escribe.
        const posterior = await vender(F.u.rev, F.suc.B, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 20 }]);
        expect(posterior.status).toBe(403);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("COMPARTIDA: si el responsable queda bloqueado, nadie más opera y sólo queda el cierre excepcional", async () => {
        expect((await abrir(F.u.c1, F.suc.C)).status).toBe(200);
        // La sesión compartida funciona: otro usuario habilitado opera.
        expect((await vender(F.u.c2, F.suc.C, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 }])).status).toBe(201);

        expect((await bloquearUsuario(F.u.admin, F.u.c1)).status).toBe(200);

        const antes = await contarFilas();
        const operador = await vender(F.u.c2, F.suc.C, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
        anotar(`4e COMPARTIDA con responsable bloqueado: venta del operador=${operador.status} ${JSON.stringify(operador.body?.error ?? operador.body)}`);
        expect(operador.status).toBe(403);
        expect(JSON.stringify(operador.body)).toMatch(/suspendida/i);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);

        // El responsable bloqueado tampoco cierra de forma ordinaria.
        const ordinario = await cerrar(F.u.c1, F.suc.C, { montoCierre: 1300, motivoDiferencia: "x" });
        expect(ordinario.status).toBe(403);
        expect(await cajasAbiertas(F.suc.C)).toHaveLength(1);

        // Supervisión (ADMINISTRADOR): cierre excepcional con motivo.
        const cajaId = Number((await cajasAbiertas(F.suc.C))[0].Id);
        const excepcional = await cerrar(F.u.admin, F.suc.C, {
          montoCierre: 1300,
          cajaId,
          motivoCierreExcepcional: "Responsable bloqueado durante la prueba CAJA-001",
        });
        expect(excepcional.status).toBe(200);
        expect(excepcional.body.arqueo.tipoCierre).toBe("EXCEPCIONAL");
        const cerrada = await prisma.caja.findUniqueOrThrow({ where: { Id: BigInt(cajaId) } });
        expect(cerrada.UsuarioAperturaId).toBe(F.u.c1.id); // el responsable no cambia
        expect(cerrada.UsuarioCierreId).toBe(F.u.admin.id);
        await verificarCierreConsistente(BigInt(cajaId));
      });
    });

    // -----------------------------------------------------------------------
    describe("5. Ventas del mismo rol en sucursales distintas", () => {
      it("una venta en vuelo en A no frena a la venta del mismo rol en B (locks de autorización compartidos)", async () => {
        expect((await abrir(F.u.c1, F.suc.A)).status).toBe(200);
        expect((await abrir(F.u.c2, F.suc.B)).status).toBe(200);

        // Se usan tipos distintos (Factura B y C) para que no compartan el lock del contador,
        // que es por comercio y tipo y no tiene que ver con la autorización.
        const gate = nuevoGate();
        const enVuelo = ventaEnVuelo(
          F.u.c1,
          F.suc.A,
          [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }],
          gate,
          TIPO_COMPROBANTE_VENTA.FACTURA_B,
        );
        await esperarEnVuelo(enVuelo, gate);

        const libre = await vender(
          F.u.c2,
          F.suc.B,
          [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }],
          TIPO_COMPROBANTE_VENTA.FACTURA_C,
        );
        // La venta de B terminó MIENTRAS la de A seguía retenida con sus locks compartidos.
        gate.abrir();
        const retenida = await enVuelo;
        anotar(`5a venta en B con la de A en vuelo (mismo rol): B=${libre.status} (${libre.ms} ms), A=${retenida.status} (${retenida.ms} ms)`);
        expect(libre.status).toBe(201);
        expect(retenida.status).toBe(201);
        // No esperó al timeout de locks (5 s de espera = 409 por 55P03).
        expect(JSON.stringify(libre.body)).not.toMatch(/CONCURRENCIA/);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("dos ventas simultáneas del mismo rol en sucursales distintas terminan en paralelo", async () => {
        expect((await abrir(F.u.c1, F.suc.A)).status).toBe(200);
        expect((await abrir(F.u.c2, F.suc.B)).status).toBe(200);

        const sola = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], TIPO_COMPROBANTE_VENTA.FACTURA_C);
        expect(sola.status).toBe(201);

        const t0 = Date.now();
        const [a, b] = await Promise.all([
          vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], TIPO_COMPROBANTE_VENTA.FACTURA_B),
          vender(F.u.c2, F.suc.B, [{ tipoPago: TIPO_PAGO.TARJETA, monto: 200, tipoTarjeta: "DEBITO" }], TIPO_COMPROBANTE_VENTA.FACTURA_C),
        ]);
        const total = Date.now() - t0;
        anotar(`5b ventas paralelas mismo rol: sola=${sola.ms} ms; A=${a.status} (${a.ms} ms), B=${b.status} (${b.ms} ms); total=${total} ms`);
        expect(a.status).toBe(201);
        expect(b.status).toBe(201);
        // Serializadas serían ~2x la venta sola; en paralelo, ~1x. Ninguna llegó al timeout de 5 s de locks.
        expect(total).toBeLessThan(sola.ms * 1.8);
        expect(await auditarHuerfanos()).toEqual([]);
      });
    });

    // -----------------------------------------------------------------------
    describe("6. Venta/gasto vs cierre y doble cierre", () => {
      it("doble cierre simultáneo: un solo cierre gana y no queda estado a medias", async () => {
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);
        expect((await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }])).status).toBe(201);

        const res = await Promise.all([
          cerrar(F.u.c1, F.suc.A, { montoCierre: 1500, motivoDiferencia: "doble cierre" }),
          cerrar(F.u.c1, F.suc.A, { montoCierre: 1500, motivoDiferencia: "doble cierre" }),
        ]);
        anotar(`6a doble cierre simultáneo: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
        expect(res.map((r) => r.status).sort()).toEqual([200, 409]);

        const { caja } = await verificarCierreConsistente(cajaId);
        expect(caja.UsuarioCierreId).toBe(F.u.c1.id);
        expect(caja.TipoCierre).toBe("ORDINARIO");
        expect(caja.EfectivoEsperadoCierre?.toFixed(2)).toBe("1500.00");
        expect(await prisma.caja.count({ where: { Id: cajaId, FechaCierre: { not: null } } })).toBe(1);
      });

      it("una venta en vuelo hace esperar al cierre, que la incluye en su snapshot", async () => {
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);

        const gate = nuevoGate();
        const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 250 }], gate);
        await esperarEnVuelo(enVuelo, gate);

        const cierre = cerrar(F.u.c1, F.suc.A, { montoCierre: 1250, motivoDiferencia: "cierre vs venta" });
        const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
        let terminado = false;
        void cierre.then(() => (terminado = true));
        await dormir(800);
        expect(terminado).toBe(false);
        gate.abrir();
        const [v, c] = await Promise.all([enVuelo, cierre]);
        anotar(`6b cierre esperó a la venta en vuelo: en espera tras ${t0} ms; venta=${v.status}; cierre=${c.status} (${c.ms} ms)`);
        expect(v.status).toBe(201);
        expect(c.status).toBe(200);
        expect(c.body.arqueo.efectivoEsperado).toBe("1250.00");
        expect(c.body.arqueo.diferencia).toBe("0.00");
        const { agregado } = await verificarCierreConsistente(cajaId);
        expect(agregado.totales.entradas).toBe("250.00");
      });

      it("lo que llega después de cerrar da 409 y no deja escrituras parciales", async () => {
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);
        expect((await cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 })).status).toBe(200);
        await verificarCierreConsistente(cajaId);

        const antes = await contarFilas();
        const venta = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
        const gasto = await gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 }]);
        const otroCierre = await cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 });
        anotar(`6c tras el cierre: venta=${venta.status}, gasto=${gasto.status}, segundo cierre=${otroCierre.status}`);
        expect(venta.status).toBe(409);
        expect(gasto.status).toBe(409);
        expect(otroCierre.status).toBe(409);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
        await verificarCierreConsistente(cajaId);
      });

      it("carrera real venta + gasto + cierre: o queda cerrada con todo adentro, o abierta sin cierre parcial", async () => {
        for (let i = 0; i < 2; i++) {
          if (i > 0) await resetear();
          const { body } = await abrir(F.u.c1, F.suc.A, 1000);
          const cajaId = BigInt(body.caja.Id);
          const antes = await contarFilas();

          const [venta, gasto, cierre] = await Promise.all([
            vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 }]),
            gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 }]),
            cerrar(F.u.c1, F.suc.A, { montoCierre: 1000, motivoDiferencia: "carrera CAJA-001" }),
          ]);
          anotar(
            `6d carrera #${i + 1}: venta=${venta.status} (${venta.ms} ms), gasto=${gasto.status} (${gasto.ms} ms), cierre=${cierre.status} (${cierre.ms} ms)`,
          );
          for (const r of [venta, gasto, cierre]) expect([200, 201, 409]).toContain(r.status);

          // Sin escrituras parciales: las filas nuevas son exactamente las de las operaciones exitosas.
          const d = await deltaFilas(antes);
          expect(d.comprobantes).toBe(venta.status === 201 ? 1 : 0);
          expect(d.movimientos).toBe(venta.status === 201 ? 1 : 0);
          expect(d.formasPago).toBe((venta.status === 201 ? 1 : 0) + (gasto.status === 200 ? 1 : 0));
          expect(d.gastos).toBe(gasto.status === 200 ? 1 : 0);

          if (cierre.status === 200) {
            const { agregado } = await verificarCierreConsistente(cajaId);
            // Lo que entró antes del cierre está en el snapshot; lo que llegó después, no existe.
            const entradas = venta.status === 201 ? "300.00" : "0.00";
            expect(agregado.totales.entradas).toBe(entradas);
          } else {
            expect(cierre.status).toBe(409);
            await verificarSinCierreParcial(cajaId);
          }
          expect(await auditarHuerfanos()).toEqual([]);
        }
      });

      it("dos bajas simultáneas del mismo gasto: sólo una descuenta y la otra da 409", async () => {
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);
        const alta = await gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
        expect(alta.status).toBe(200);
        const gastoId = alta.body.gasto.Id;

        const baja = () =>
          ejecutar(() =>
            M.gastos.DELETE(
              peticion(`/api/gastos?id=${gastoId}&sucursalId=${F.suc.A}`, F.u.c1, {
                method: "DELETE",
                sucursalId: F.suc.A,
              }),
            ),
          );
        const res = await Promise.all([baja(), baja()]);
        anotar(`6e dos bajas del mismo gasto: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
        expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
        const caja = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
        // La salida se descontó una sola vez (no quedó en negativo ni se restó dos veces).
        expect(Number(caja.TotalSalidaEfectivo)).toBe(0);
        const { agregado } = await ledgerDe(cajaId);
        expect(agregado.efectivoEsperado).toBe("1000.00");
      });
    });

    // -----------------------------------------------------------------------
    describe("7. Pendiente (venta diferida) vs cierre", () => {
      const activarDiferida = () =>
        prisma.configuracion.updateMany({
          where: { TenantId: F.tenantId },
          data: { PuestoCajaSeparado: true },
        });

      it("una pendiente en vuelo hace esperar al cierre, que la ve y se bloquea (COBROS_PENDIENTES); se cobra y recién ahí cierra", async () => {
        await activarDiferida();
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);

        const gate = nuevoGate();
        const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, [], gate, TIPO_COMPROBANTE_VENTA.FACTURA_B, 250);
        await esperarEnVuelo(enVuelo, gate);

        const cierre = cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 });
        const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
        let terminado = false;
        void cierre.then(() => (terminado = true));
        await dormir(800);
        expect(terminado).toBe(false);
        gate.abrir();
        const [v, c] = await Promise.all([enVuelo, cierre]);
        anotar(`7a cierre esperó a la pendiente en vuelo: en espera tras ${t0} ms; pendiente=${v.status}; cierre=${c.status} ${c.body?.error?.details?.codigo}`);
        expect(v.status).toBe(201);
        expect(c.status).toBe(409);
        expect(c.body.error.details.codigo).toBe("COBROS_PENDIENTES");
        await verificarSinCierreParcial(cajaId);

        // Se cobra la pendiente (en la misma sucursal) y recién ahí se puede cerrar.
        const pendiente = await prisma.comprobante.findFirstOrThrow({
          where: { TenantId: F.tenantId, EstaEliminado: false, Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE } },
        });
        expect(pendiente.SucursalId).toBe(F.suc.A);
        const cobro = await cobrar(F.u.c1, F.suc.A, Number(pendiente.Id), [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: Number(pendiente.Total) },
        ]);
        expect(cobro.status, JSON.stringify(cobro.body)).toBe(200);
        const cierre2 = await cerrar(F.u.c1, F.suc.A, {
          montoCierre: 1000 + Number(pendiente.Total),
        });
        expect(cierre2.status).toBe(200);
        await verificarCierreConsistente(cajaId);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("un cierre en curso (lock de sucursal) hace esperar a la pendiente, que queda fuera de la caja cerrada", async () => {
        await activarDiferida();
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);
        const antes = await contarFilas();

        // Simula el cierre en curso: tiene el lock de sucursal y cierra la caja antes de soltarlo.
        const retenida = retener(
          async (tx) => {
            await bloquearClave(tx, claveCajaSucursal(F.tenantId, F.suc.A));
          },
          async (tx) => {
            await tx.caja.updateMany({
              where: { Id: cajaId, FechaCierre: null },
              data: { FechaCierre: new Date(), UsuarioCierreId: F.u.c1.id, MontoCierre: 1000 },
            });
          },
        );
        await retenida.gate.enVuelo;
        const diferida = vender(F.u.c1, F.suc.A, [], TIPO_COMPROBANTE_VENTA.FACTURA_B, 250);
        const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
        let terminada = false;
        void diferida.then(() => (terminada = true));
        await dormir(800);
        expect(terminada).toBe(false);
        retenida.gate.abrir();
        await retenida.tx;
        const r = await diferida;
        anotar(`7b pendiente esperó al cierre: en espera tras ${t0} ms; pendiente=${r.status} (${r.ms} ms)`);
        // La diferida no necesita caja abierta: se crea, pero fuera de la caja que se cerró.
        expect(r.status).toBe(201);
        const d = await deltaFilas(antes);
        expect(d).toMatchObject({ comprobantes: 1, movimientos: 0, formasPago: 0 });
        expect(await prisma.movimiento.count({ where: { CajaId: cajaId } })).toBe(0);
        const pendiente = await prisma.comprobante.findFirstOrThrow({
          where: { TenantId: F.tenantId, Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE } },
        });
        expect(pendiente.SucursalId).toBe(F.suc.A);
        // Y bloquea el cierre de la sesión SIGUIENTE de esa sucursal.
        expect((await abrir(F.u.c1, F.suc.A, 500)).status).toBe(200);
        const cierre = await cerrar(F.u.c1, F.suc.A, { montoCierre: 500 });
        expect(cierre.status).toBe(409);
        expect(cierre.body.error.details.codigo).toBe("COBROS_PENDIENTES");
      });

      it("dos cobros simultáneos de la misma pendiente: se cobra una sola vez", async () => {
        await activarDiferida();
        expect((await abrir(F.u.c1, F.suc.A, 1000)).status).toBe(200);
        const creada = await vender(F.u.c1, F.suc.A, [], TIPO_COMPROBANTE_VENTA.FACTURA_B, 250);
        expect(creada.status).toBe(201);
        const comprobanteId = creada.body.comprobante.id as number;
        const total = creada.body.comprobante.total as number;

        const res = await Promise.all([
          cobrar(F.u.c1, F.suc.A, comprobanteId, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }]),
          cobrar(F.u.c1, F.suc.A, comprobanteId, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }]),
        ]);
        anotar(`7c dos cobros simultáneos: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
        expect(res.filter((r) => r.status === 200)).toHaveLength(1);
        expect(res.filter((r) => r.status !== 200).every((r) => r.status === 409 || r.status === 400)).toBe(true);
        const pagos = await prisma.formaPago.findMany({
          where: { TenantId: F.tenantId, ComprobanteId: BigInt(comprobanteId), EstaEliminado: false },
        });
        expect(pagos).toHaveLength(1);
        expect(await prisma.movimiento.count({ where: { ComprobanteId: BigInt(comprobanteId) } })).toBe(1);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("carrera real pendiente + cierre: o bloquea el cierre o queda después de él, nunca omitida por la carrera", async () => {
        await activarDiferida();
        const { body } = await abrir(F.u.c1, F.suc.A, 1000);
        const cajaId = BigInt(body.caja.Id);
        const [pendiente, cierre] = await Promise.all([
          vender(F.u.c1, F.suc.A, [], TIPO_COMPROBANTE_VENTA.FACTURA_B, 250),
          cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 }),
        ]);
        anotar(`7d carrera pendiente vs cierre: pendiente=${pendiente.status} (${pendiente.ms} ms), cierre=${cierre.status} (${cierre.ms} ms)`);
        expect([201, 409]).toContain(pendiente.status);
        expect([200, 409]).toContain(cierre.status);
        const filaPendiente = await prisma.comprobante.findFirst({
          where: {
            TenantId: F.tenantId,
            EstaEliminado: false,
            Comprobante_Factura: { Estado: ESTADO_FACTURA.PENDIENTE },
          },
        });
        // La pendiente existe si y solo si la venta respondió 201.
        expect(Boolean(filaPendiente)).toBe(pendiente.status === 201);
        if (filaPendiente) expect(filaPendiente.SucursalId).toBe(F.suc.A);
        if (cierre.status === 200) {
          await verificarCierreConsistente(cajaId);
          if (filaPendiente) {
            // El cierre no la vio (se serializó antes): la pendiente quedó fuera de la caja cerrada
            // y bloquea el cierre de la sesión SIGUIENTE; nunca se pierde.
            expect(await prisma.movimiento.count({ where: { ComprobanteId: filaPendiente.Id } })).toBe(0);
            expect((await abrir(F.u.c1, F.suc.A, 500)).status).toBe(200);
            const cierre2 = await cerrar(F.u.c1, F.suc.A, { montoCierre: 500 });
            expect(cierre2.status).toBe(409);
            expect(cierre2.body.error.details.codigo).toBe("COBROS_PENDIENTES");
          }
        } else {
          // El cierre fue rechazado (ve la pendiente o no pudo tomar el lock): la caja sigue abierta y entera.
          await verificarSinCierreParcial(cajaId);
          if (pendiente.status === 201) {
            expect(cierre.body.error.details?.codigo ?? cierre.body.error.code).toBeDefined();
          }
        }
        expect(await auditarHuerfanos()).toEqual([]);
      });
    });

    // -----------------------------------------------------------------------
    describe("8. Traducción de conflictos a 409", () => {
      it("55P03: un lock retenido más de 5 s hace vencer la espera y la ruta responde 409", async () => {
        const retenida = retener((tx) => bloquearClave(tx, claveCajaSucursal(F.tenantId, F.suc.A)));
        await retenida.gate.enVuelo;
        const antes = await contarFilas();
        const r = await abrir(F.u.c1, F.suc.A);
        retenida.gate.abrir();
        await retenida.tx;
        anotar(`8a lock_timeout real: apertura=${r.status} tras ${r.ms} ms; code=${r.body?.error?.code}; motivo=${r.body?.error?.details?.motivo}`);
        expect(r.status).toBe(409);
        expect(r.body.error.code).toBe("CONFLICT");
        expect(r.body.error.details.motivo).toBe("CONCURRENCIA");
        // Esperó los 5 s del lock_timeout (más el trabajo previo): ni inmediato ni colgado.
        expect(r.ms).toBeGreaterThanOrEqual(4500);
        expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
        expect(await cajasAbiertas(F.suc.A)).toHaveLength(0);
      });

      it("40P01: un deadlock real de Postgres se traduce a 409 con el handleError real", async () => {
        const k1 = `caja001-t18-deadlock-1:${Date.now()}`;
        const k2 = `caja001-t18-deadlock-2:${Date.now()}`;
        const a = nuevoGate();
        const b = nuevoGate();
        const tx1 = prisma.$transaction(
          async (tx) => {
            await bloquearClave(tx, k1);
            a.entrar();
            await b.enVuelo;
            await bloquearClave(tx, k2);
          },
          { timeout: 60_000, maxWait: 60_000 },
        );
        const tx2 = prisma.$transaction(
          async (tx) => {
            await bloquearClave(tx, k2);
            b.entrar();
            await a.enVuelo;
            await bloquearClave(tx, k1);
          },
          { timeout: 60_000, maxWait: 60_000 },
        );
        const res = await Promise.allSettled([tx1, tx2]);
        const rechazados = res.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        anotar(`8b deadlock real: ${rechazados.length} transacción abortada; error=${String((rechazados[0]?.reason as { code?: string })?.code)} ${JSON.stringify((rechazados[0]?.reason as { meta?: unknown })?.meta)}`);
        expect(rechazados).toHaveLength(1);
        expect(M.handler.isConcurrencyError(rechazados[0].reason)).toBe(true);
        const respuesta = M.handler.handleError(rechazados[0].reason);
        expect(respuesta.status).toBe(409);
        const cuerpo = await respuesta.json();
        expect(cuerpo.error.code).toBe("CONFLICT");
        expect(cuerpo.error.details.motivo).toBe("CONCURRENCIA");
      });

      it("40001/P2034: un conflicto de serialización real se traduce a 409", async () => {
        const [m1, m2] = F.marcasSk;
        const lectura = (tx: Prisma.TransactionClient) =>
          tx.marca.findMany({ where: { TenantId: F.tenantId, Descripcion: { startsWith: "CAJA-001 serializable" } } });
        const leyoA = nuevoGate();
        const leyoB = nuevoGate();
        const opciones = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000, maxWait: 60_000 };
        const escrituraA = nuevoGate();
        const tx1 = prisma.$transaction(async (tx) => {
          await lectura(tx);
          leyoA.entrar();
          await leyoB.enVuelo;
          await tx.marca.update({ where: { Id: m1 }, data: { EstaEliminado: false } });
          escrituraA.entrar();
        }, opciones);
        const tx2 = prisma.$transaction(async (tx) => {
          await lectura(tx);
          leyoB.entrar();
          await leyoA.enVuelo;
          // La segunda escribe recién cuando la primera ya confirmó: cierra el ciclo de dependencias.
          await escrituraA.enVuelo;
          await dormir(1500);
          await tx.marca.update({ where: { Id: m2 }, data: { EstaEliminado: false } });
        }, opciones);
        const res = await Promise.allSettled([tx1, tx2]);
        const rechazados = res.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        anotar(`8c serializable real: ${rechazados.length} abortada; code=${String((rechazados[0]?.reason as { code?: string })?.code)}`);
        expect(rechazados).toHaveLength(1);
        expect(M.handler.isConcurrencyError(rechazados[0].reason)).toBe(true);
        const respuesta = M.handler.handleError(rechazados[0].reason);
        expect(respuesta.status).toBe(409);
        expect((await respuesta.json()).error.details.motivo).toBe("CONCURRENCIA");
      });


      it("reclamo con 0 filas: una caja cerrada por fuera del protocolo hace fallar la venta y el gasto con 409 sin filas", async () => {
        /**
         * Cierre "rebelde": cierra la fila de la caja SIN pasar por el lock advisory y la
         * retiene sin confirmar. La operación autoriza (ve la caja abierta, porque lo del
         * rebelde no está confirmado), llega al reclamo condicional (`FechaCierre IS NULL`),
         * espera el lock de la fila y, al confirmar el rebelde, el reclamo afecta 0 filas.
         */
        const conCierreRebelde = async (cajaId: bigint, operacion: () => Promise<Resp>) => {
          const rebelde = retener(async (tx) => {
            await tx.caja.updateMany({
              where: { Id: cajaId, FechaCierre: null },
              data: { FechaCierre: new Date(), UsuarioCierreId: F.u.c1.id, MontoCierre: 1000 },
            });
          });
          await rebelde.gate.enVuelo;
          const pedido = operacion();
          const t0 = await esperarHasta(hayEsperaDeFila);
          await dormir(500);
          rebelde.gate.abrir();
          await rebelde.tx;
          const r = await pedido;
          return { r, t0 };
        };

        // --- Venta
        const apertura = await abrir(F.u.c1, F.suc.A, 1000);
        expect(apertura.status).toBe(200);
        const antesVenta = await contarFilas();
        const venta = await conCierreRebelde(BigInt(apertura.body.caja.Id), () =>
          vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]),
        );
        anotar(`8d reclamo 0 filas (venta): ${venta.r.status} ${JSON.stringify(venta.r.body)}`);
        expect(venta.r.status).toBe(409);
        expect(JSON.stringify(venta.r.body)).toMatch(/La caja se cerró mientras se registraba/);
        expect(await deltaFilas(antesVenta)).toEqual(SIN_CAMBIOS);

        // --- Gasto (caja nueva, porque la anterior quedó cerrada por el rebelde)
        const segunda = await abrir(F.u.c1, F.suc.A, 1000);
        expect(segunda.status).toBe(200);
        const antesGasto = await contarFilas();
        const gasto = await conCierreRebelde(BigInt(segunda.body.caja.Id), () =>
          gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 }]),
        );
        anotar(`8d reclamo 0 filas (gasto): ${gasto.r.status} ${JSON.stringify(gasto.r.body)}`);
        expect(gasto.r.status).toBe(409);
        expect(await deltaFilas(antesGasto)).toEqual(SIN_CAMBIOS);
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("traducción de los códigos: 55P03, 40P01, 40001, P2034 y P2010 con meta.code dan 409; un error común no", async () => {
        const casos: unknown[] = [
          { code: "55P03" },
          { code: "40P01" },
          { code: "40001" },
          { code: "P2034" },
          { code: "P2010", meta: { code: "55P03" } },
          { code: "P2010", meta: { code: "40P01" } },
          { code: "P2010", meta: { code: "40001" } },
        ];
        for (const e of casos) {
          const res = M.handler.handleError(e);
          expect(res.status, JSON.stringify(e)).toBe(409);
          expect((await res.json()).error.details.motivo).toBe("CONCURRENCIA");
        }
        expect(M.handler.handleError(new Error("otro error")).status).toBe(500);
        expect(M.handler.handleError({ code: "P2010", meta: { code: "23505" } }).status).not.toBe(409);
      });
    });

    // -----------------------------------------------------------------------
    describe("9. Fixture financiero: pagos mixtos, arqueo, snapshot y reportes", () => {
      const clave = (f: { usuarioId: string | null; tipoPago: number; direccion: string }) =>
        `${f.usuarioId}|${f.tipoPago}|${f.direccion}`;
      const mapa = (filas: Array<{ usuarioId: string | null; tipoPago: number; direccion: string; monto: string }>) =>
        Object.fromEntries(filas.map((f) => [clave(f), f.monto]));

      it("COMPARTIDA con efectivo, tarjeta, transferencia, cuenta corriente y gasto: agregado, esperado, snapshot v1 y arqueo", async () => {
        const abierta = await abrir(F.u.c1, F.suc.C, 1000);
        expect(abierta.status).toBe(200);
        expect(abierta.body.caja.ModalidadCaja).toBe("COMPARTIDA");
        const cajaId = BigInt(abierta.body.caja.Id);

        const v1 = await vender(F.u.c1, F.suc.C, [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 400 },
          { tipoPago: TIPO_PAGO.TARJETA, monto: 300, tipoTarjeta: "DEBITO" },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 200 },
          { tipoPago: TIPO_PAGO.CUENTA_CORRIENTE, monto: 100 },
        ]);
        // Dos líneas del mismo medio e importe son dos pagos legítimos (no se deduplican por monto).
        const v2 = await vender(F.u.c2, F.suc.C, [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 250 },
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 250 },
        ]);
        const g1 = await gastar(F.u.c2, F.suc.C, [
          { tipoPago: TIPO_PAGO.EFECTIVO, monto: 120 },
          { tipoPago: TIPO_PAGO.TRANSFERENCIA, monto: 30 },
        ]);
        anotar(`9 fixture: venta mixta=${v1.status} (${v1.ms} ms), venta 2x efectivo=${v2.status} (${v2.ms} ms), gasto mixto=${g1.status} (${g1.ms} ms)`);
        expect(v1.status).toBe(201);
        expect(v2.status).toBe(201);
        expect(g1.status).toBe(200);

        const u1 = String(F.u.c1.id);
        const u2 = String(F.u.c2.id);
        const esperadoPorMedio = {
          [`${u1}|1|ENTRADA`]: "400.00",
          [`${u1}|2|ENTRADA`]: "300.00",
          [`${u1}|5|ENTRADA`]: "200.00",
          [`${u2}|1|ENTRADA`]: "500.00",
          [`${u2}|1|SALIDA`]: "120.00",
          [`${u2}|5|SALIDA`]: "30.00",
        };

        // Caja abierta: agregado desde el ledger (API real).
        const abiertaApi = await ejecutar(() =>
          M.caja.GET(peticion(`/api/caja?id=${cajaId}`, F.u.admin)),
        );
        expect(abiertaApi.status).toBe(200);
        const rf = abiertaApi.body.resumenFinanciero;
        expect(rf.origen).toBe("LEDGER");
        expect(rf.integro).toBe(true);
        expect(mapa(rf.filas)).toEqual(esperadoPorMedio); // la cuenta corriente NO es dinero
        expect(rf.efectivoEsperado).toBe("1780.00"); // 1000 + 400 + 500 - 120
        expect(rf.totales).toMatchObject({ entradas: "1400.00", salidas: "150.00", neto: "1250.00" });
        expect(rf.cuentaCorriente).toMatchObject({ creditoOtorgado: "100.00", creditoRecibido: "0.00" });
        expect(abiertaApi.body.inconsistencias).toEqual([]);
        expect(abiertaApi.body.desfases).toEqual([]); // acumuladores y DetalleCaja concilian con el ledger
        const { agregado } = await ledgerDe(cajaId);
        expect(agregado.cantidadFormasPago).toBe(7); // cada FormaPago.Id una sola vez

        // El resto de los actores: el operador de una COMPARTIDA no cierra la caja ajena...
        const ajeno = await cerrar(F.u.c2, F.suc.C, { montoCierre: 1780 });
        expect(ajeno.status).toBe(403);
        await verificarSinCierreParcial(cajaId);
        // ...y una diferencia sin motivo no cierra nada.
        const sinMotivo = await cerrar(F.u.c1, F.suc.C, { montoCierre: 1770 });
        expect(sinMotivo.status).toBe(400);
        await verificarSinCierreParcial(cajaId);

        // Cierre del responsable con un faltante de 10.
        const cierre = await cerrar(F.u.c1, F.suc.C, {
          montoCierre: 1770,
          motivoDiferencia: "Faltante de $10 en la prueba CAJA-001",
        });
        expect(cierre.status).toBe(200);
        expect(cierre.body.arqueo).toEqual({
          efectivoEsperado: "1780.00",
          montoContado: "1770.00",
          diferencia: "-10.00",
          motivoDiferencia: "Faltante de $10 en la prueba CAJA-001",
          tipoCierre: "ORDINARIO",
          motivoCierreExcepcional: null,
        });
        expect(mapa(cierre.body.resumenFinanciero.filas)).toEqual(esperadoPorMedio);

        // Lo persistido: arqueo (respeta los CHECK) y snapshot v1 = el agregado de antes del cierre.
        const caja = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
        expect(caja.MontoCierre?.toFixed(2)).toBe("1770.00"); // MontoCierre = contado
        expect(caja.EfectivoEsperadoCierre?.toFixed(2)).toBe("1780.00");
        expect(caja.DiferenciaCierre?.toFixed(2)).toBe("-10.00");
        expect(caja.DiferenciaCierre?.toFixed(2)).toBe(
          caja.MontoCierre!.minus(caja.EfectivoEsperadoCierre!).toFixed(2),
        );
        expect(caja.MotivoDiferencia).toBe("Faltante de $10 en la prueba CAJA-001");
        expect(caja.TipoCierre).toBe("ORDINARIO");
        expect(caja.UsuarioCierreId).toBe(F.u.c1.id);
        expect(caja.UsuarioAperturaId).toBe(F.u.c1.id);
        expect(caja.VersionResumenCierre).toBe(1);
        expect(caja.ResumenFinancieroCierre).toEqual({ filas: rf.filas }); // exactamente `filas`, sin totales
        await verificarCierreConsistente(cajaId);

        // Después de cerrar la API sirve el snapshot, no el ledger.
        const cerradaApi = await ejecutar(() =>
          M.caja.GET(peticion(`/api/caja?id=${cajaId}`, F.u.admin)),
        );
        expect(cerradaApi.body.resumenFinanciero.origen).toBe("SNAPSHOT");
        expect(cerradaApi.body.resumenFinanciero.filas).toEqual(rf.filas);
        expect(cerradaApi.body.resumenFinanciero.efectivoEsperado).toBe("1780.00");

        // `presentarCierre` sobre el snapshot coincide con el agregado de la caja abierta.
        const antes = presentarCierre(
          { origen: "LEDGER", version: 1, ...rf } as Parameters<typeof presentarCierre>[0],
          abiertaApi.body.caja,
        );
        const despuesFila = presentarCierre(resumenDesdeCaja(caja), caja);
        const despuesApi = presentarCierre(cerradaApi.body.resumenFinanciero, cerradaApi.body.caja);
        for (const despues of [despuesFila, despuesApi]) {
          expect(despues.origen).toBe("SNAPSHOT");
          expect(despues.legacy).toBe(false);
          expect(despues.totales).toEqual(antes.totales);
          expect(despues.porMedio).toEqual(antes.porMedio);
          expect(despues.porUsuario).toEqual(antes.porUsuario);
          expect(despues.arqueo).toMatchObject({
            esperado: "1780.00",
            contado: "1770.00",
            diferencia: "-10.00",
            tipoCierre: "ORDINARIO",
          });
        }
        expect(despuesFila.totales).toEqual({ entradas: "1400.00", salidas: "150.00", neto: "1250.00" });
        expect(await auditarHuerfanos()).toEqual([]);
      });

      it("cierre excepcional de supervisión y CHECK de la base sobre el arqueo", async () => {
        const abierta = await abrir(F.u.c1, F.suc.C, 1000);
        expect(abierta.status).toBe(200);
        const cajaId = Number(abierta.body.caja.Id);
        expect((await vender(F.u.c2, F.suc.C, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }])).status).toBe(201);

        // Ni el ADMINISTRADOR ni el operador cierran de forma ordinaria una caja ajena.
        expect((await cerrar(F.u.admin, F.suc.C, { montoCierre: 1200 })).status).toBe(403);
        // Sin permiso de supervisión no hay cierre excepcional.
        const sinPermiso = await cerrar(F.u.c2, F.suc.C, {
          montoCierre: 1200,
          cajaId,
          motivoCierreExcepcional: "No debería poder",
        });
        expect(sinPermiso.status).toBe(403);
        await verificarSinCierreParcial(BigInt(cajaId));

        const excepcional = await cerrar(F.u.admin, F.suc.C, {
          montoCierre: 1200,
          cajaId,
          motivoCierreExcepcional: "Cierre de supervisión por la prueba CAJA-001",
        });
        expect(excepcional.status).toBe(200);
        const caja = await prisma.caja.findUniqueOrThrow({ where: { Id: BigInt(cajaId) } });
        expect(caja.TipoCierre).toBe("EXCEPCIONAL");
        expect(caja.MotivoCierreExcepcional).toBe("Cierre de supervisión por la prueba CAJA-001");
        expect(caja.UsuarioAperturaId).toBe(F.u.c1.id);
        expect(caja.UsuarioCierreId).toBe(F.u.admin.id);
        expect(caja.DiferenciaCierre?.toFixed(2)).toBe("0.00");
        expect(caja.MotivoDiferencia).toBeNull();
        await verificarCierreConsistente(BigInt(cajaId));

        // La base rechaza arqueos incoherentes aunque alguien escriba por fuera de la API.
        await expect(
          prisma.$executeRaw`UPDATE "Caja" SET "DiferenciaCierre" = 5 WHERE "Id" = ${BigInt(cajaId)}`,
        ).rejects.toThrow(/Caja_DiferenciaCierre_consistente_check/);
        await expect(
          prisma.$executeRaw`UPDATE "Caja" SET "MontoCierre" = 1190, "DiferenciaCierre" = -10 WHERE "Id" = ${BigInt(cajaId)}`,
        ).rejects.toThrow(/Caja_MotivoDiferencia_requerido_check/);
        await expect(
          prisma.$executeRaw`UPDATE "Caja" SET "MotivoCierreExcepcional" = '   ' WHERE "Id" = ${BigInt(cajaId)}`,
        ).rejects.toThrow(/Caja_MotivoCierreExcepcional_requerido_check/);
        const intacta = await prisma.caja.findUniqueOrThrow({ where: { Id: BigInt(cajaId) } });
        expect(intacta.MontoCierre?.toFixed(2)).toBe("1200.00");
        expect(intacta.DiferenciaCierre?.toFixed(2)).toBe("0.00");
      });
    });

    // -----------------------------------------------------------------------
    describe("10. Regresión fiscal con ARCA simulado (nunca ARCA real)", () => {
      it("ARCA se autoriza después del commit y sin locks; si no responde queda Por verificar, no se reemite y el cierre no depende de ARCA", async () => {
        ctrl.arcaHabilitada = true;
        const arca = M.arca;
        vi.mocked(arca.getArcaConfig).mockResolvedValue({
          cuit: Number(CUIT_ARCA),
          cert: "cert-mock",
          key: "key-mock",
          production: false,
        });
        vi.mocked(arca.getPuntoVentaSucursal).mockResolvedValue(9);
        const serie = { cuit: CUIT_ARCA, produccion: false, pv: 9, tipo: CBTE_TIPO_FACTURA_B };
        // ARCA ya tiene autorizado hasta el 100: el próximo número es el 101
        ctrl.sim.sembrar(serie, 100);

        const observado = { llamadas: 0, lockLibre: false, comprobantes: 0, pagos: 0, movimientos: 0 };
        // Las filas se cuentan como diferencia contra el estado previo (otros escenarios dejan filas en el comercio).
        const base = await contarFilas();
        ctrl.sim.alSolicitar(async () => {
          observado.llamadas += 1;
          // Desde otra conexión: la venta ya está confirmada y su lock de sucursal liberado.
          observado.lockLibre = await lockLibre(claveCajaSucursal(F.tenantId, F.suc.D));
          const f = await contarFilas();
          observado.comprobantes = f.comprobantes - base.comprobantes;
          observado.pagos = f.formasPago - base.formasPago;
          observado.movimientos = f.movimientos - base.movimientos;
          // Resultado incierto: el cliente corta por timeout aunque ARCA sí lo procesó.
          return { tipo: "timeout" as const, procesa: true };
        });

        const apertura = await abrir(F.u.c1, F.suc.D, 500);
        expect(apertura.status).toBe(200);
        const cajaId = BigInt(apertura.body.caja.Id);

        const venta = await vender(F.u.c1, F.suc.D, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }]);
        anotar(`10 venta con ARCA caído: ${venta.status} (${venta.ms} ms) estadoVisible=${venta.body?.comprobante?.fiscal?.estadoVisible}`);
        // La venta sigue siendo válida aunque ARCA no conteste.
        expect(venta.status).toBe(201);
        expect(venta.body.comprobante.fiscal.estadoVisible).toBe("Por verificar");
        // Compatibilidad: sin CAE nunca es AUTORIZADO ni RECHAZADO (un timeout no es un rechazo de ARCA)
        expect(venta.body.comprobante.arcaStatus).toBe("PENDIENTE");
        expect(venta.body.comprobante.fiscal.cae).toBeUndefined();
        expect(String(venta.body.comprobante.arcaErrores)).toMatch(/verificar/i);
        expect(observado.llamadas).toBe(1);
        // Post-commit: sin lock de sucursal y con la venta, su pago y su movimiento ya confirmados.
        expect(observado.lockLibre).toBe(true);
        expect(observado.comprobantes).toBe(1);
        expect(observado.pagos).toBe(1);
        expect(observado.movimientos).toBe(1);

        const comprobanteId = BigInt(venta.body.comprobante.id);
        const fe = await prisma.facturaElectronica.findUniqueOrThrow({ where: { ComprobanteId: comprobanteId } });
        expect(fe.Estado).toBe("PENDIENTE");
        expect(fe.EstadoTecnico).toBe("RESULTADO_INCIERTO");
        expect(fe.CbteNumero).toBe(101);
        const factura = await prisma.comprobante_Factura.findUniqueOrThrow({ where: { Id: comprobanteId } });
        expect(factura.Estado).toBe(ESTADO_FACTURA.CONFIRMADO); // el cobro no depende de ARCA

        // El cierre se decide por el cobro financiero, no por el estado ARCA.
        const cierre = await cerrar(F.u.c1, F.suc.D, { montoCierre: 1500 });
        expect(cierre.status).toBe(200);
        expect(cierre.body.arqueo.efectivoEsperado).toBe("1500.00");
        await verificarCierreConsistente(cajaId);
        const cajaCerrada = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
        const fotoCaja = JSON.stringify(cajaCerrada);
        const fotoFilas = await contarFilas();

        // Recuperación 1: la consulta a ARCA falla -> sigue Por verificar, con el número reservado y sin reemitir.
        ctrl.sim.alSolicitar(undefined);
        ctrl.sim.alConsultar(() => ({ tipo: "error", error: new Error("consulta caída") }));
        const r1 = await M.recuperacion.recuperarAutorizacion(comprobanteId, F.tenantId, F.u.admin.id);
        expect(r1).toMatchObject({ success: false, accion: "ERROR_CONSULTA", estadoVisible: "Por verificar" });
        const fe1 = await prisma.facturaElectronica.findUniqueOrThrow({ where: { ComprobanteId: comprobanteId } });
        expect(fe1.Id).toBe(fe.Id);
        expect(fe1.Estado).toBe("PENDIENTE");
        expect(fe1.CbteNumero).toBe(101);
        expect(ctrl.sim.solicitudesDe(serie)).toHaveLength(1);

        // Recuperación 2: la consulta confirma que es nuestro comprobante -> se recupera el CAE sin reemitir.
        ctrl.sim.alConsultar(undefined);
        const caeArca = ctrl.sim.emisionesDe(serie)[0].cae;
        const r2 = await M.recuperacion.recuperarAutorizacion(comprobanteId, F.tenantId, F.u.admin.id);
        expect(r2).toMatchObject({ success: true, accion: "CONSOLIDADO", cae: caeArca });
        expect(ctrl.sim.solicitudesDe(serie)).toHaveLength(1);
        const fe2 = await prisma.facturaElectronica.findUniqueOrThrow({ where: { ComprobanteId: comprobanteId } });
        expect(fe2.Estado).toBe("AUTORIZADO");
        expect(fe2.CbteNumero).toBe(101);

        // Ya autorizada: otra llamada devuelve el CAE guardado y tampoco reemite.
        const r3 = await M.facturacion.autorizarComprobante(comprobanteId, F.tenantId, F.suc.D);
        expect(r3.success).toBe(true);
        expect(r3.cae).toBe(caeArca);
        expect(ctrl.sim.solicitudesDe(serie)).toHaveLength(1);

        // La recuperación fiscal no cambió la caja cerrada, ni sus pagos, ni sus movimientos.
        const cajaDespues = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaId } });
        expect(JSON.stringify(cajaDespues)).toBe(fotoCaja);
        expect(await contarFilas()).toEqual(fotoFilas);
        expect(await auditarHuerfanos()).toEqual([]);
      });
    });

    // -----------------------------------------------------------------------
    // SPEC-CAJA-002 T15: POR_USUARIO y D1 (lock de sucursal compartido para escrituras)
    // -----------------------------------------------------------------------
    describe("CAJA-002 T15: POR_USUARIO y locks D1 en PostgreSQL", () => {
      // Antes de cada escenario: el `beforeEach` de arriba ya reseteó el comercio; acá queda
      // en POR_USUARIO (A, B y D heredan; C conserva COMPARTIDA). Después se restaura.
      beforeEach(async () => {
        await usarPorUsuario();
      }, TIMEOUT);
      afterEach(async () => {
        await resetear();
      }, TIMEOUT);

      // ---------------------------------------------------------------------
      describe("11. Aperturas POR_USUARIO (escenarios 3 a 6)", () => {
        it("esc. 3: dos cajeros abren a la vez su caja en la misma sucursal: quedan las dos, cada una con su titular", async () => {
          const res = await Promise.all([abrir(F.u.c1, F.suc.A), abrir(F.u.c3, F.suc.A)]);
          anotar(`11a aperturas simultáneas de dos cajeros (misma sucursal): ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
          expect(res.map((r) => r.status), JSON.stringify(res.map((r) => r.body))).toEqual([200, 200]);
          for (const r of res) expect(r.body.caja.ModalidadCaja).toBe("POR_USUARIO");

          const abiertas = await cajasAbiertas(F.suc.A);
          expect(abiertas).toHaveLength(2);
          expect(new Set(abiertas.map((c) => c.UsuarioAperturaId))).toEqual(
            new Set([F.u.c1.id, F.u.c3.id]),
          );
          expect(abiertas.every((c) => c.ModalidadCaja === "POR_USUARIO")).toBe(true);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("esc. 3: tres cajeros a la vez: ninguna caja se duplica, cada 409 es de espera de locks y los reintentos abren", async () => {
          const usuarios = [F.u.c1, F.u.c3, F.u.rev];
          const res = await Promise.all(usuarios.map((u) => abrir(u, F.suc.A)));
          anotar(`11b aperturas simultáneas de tres cajeros: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
          for (const r of res) expect([200, 409]).toContain(r.status);
          // El único motivo válido de un 409 acá es la espera de locks; nunca CAJA-4 (son tres usuarios distintos).
          for (const r of res.filter((x) => x.status === 409)) {
            expect(r.body.error.details.motivo).toBe("CONCURRENCIA");
          }
          const abiertas = await cajasAbiertas(F.suc.A);
          expect(abiertas).toHaveLength(res.filter((r) => r.status === 200).length);
          expect(new Set(abiertas.map((c) => c.UsuarioAperturaId)).size).toBe(abiertas.length);

          // Los que perdieron por timeout de locks reintentan en serie y abren su propia caja.
          for (const [i, u] of usuarios.entries()) {
            if (res[i].status === 409) await abrirPropia(u, F.suc.A);
          }
          const final = await cajasAbiertas(F.suc.A);
          expect(final).toHaveLength(3);
          expect(new Set(final.map((c) => c.UsuarioAperturaId))).toEqual(
            new Set(usuarios.map((u) => u.id)),
          );
        });

        it("esc. 4: el mismo usuario no abre una segunda caja en la sucursal; la de otro cajero no le impide abrir la suya", async () => {
          // Las notificaciones de otros escenarios (TURNO_UNICO) quedan en el comercio: se compara contra la cantidad previa.
          const notificacionesAntes = await prisma.notificacion.count({ where: { TenantId: F.tenantId } });
          await abrirPropia(F.u.c1, F.suc.A);
          await abrirPropia(F.u.c3, F.suc.A); // hay una caja ajena abierta y no impide abrir
          const segundaC1 = await abrir(F.u.c1, F.suc.A);
          const segundaC3 = await abrir(F.u.c3, F.suc.A);
          anotar(`11c segunda apertura del mismo usuario: c1=${segundaC1.status}, c3=${segundaC3.status}`);
          expect(segundaC1.status).toBe(409);
          expect(segundaC3.status).toBe(409);
          expect(JSON.stringify(segundaC1.body)).toMatch(/Ya tenés una caja abierta en esta sucursal/);
          expect(JSON.stringify(segundaC3.body)).toMatch(/Ya tenés una caja abierta en esta sucursal/);

          const abiertas = await cajasAbiertas(F.suc.A);
          expect(abiertas).toHaveLength(2);
          expect(new Set(abiertas.map((c) => c.UsuarioAperturaId))).toEqual(
            new Set([F.u.c1.id, F.u.c3.id]),
          );
          // En POR_USUARIO es normal que otros tengan caja abierta: no se avisa a nadie.
          expect(await prisma.notificacion.count({ where: { TenantId: F.tenantId } })).toBe(notificacionesAntes);
        });

        it("esc. 5: el mismo usuario abre en otra sucursal y cada operación va a la caja de la sucursal en que se hace", async () => {
          const cajaA = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaD = await abrirPropia(F.u.c1, F.suc.D, 2000);
          const cajaA3 = await abrirPropia(F.u.c3, F.suc.A, 500);

          const propias = await prisma.caja.findMany({
            where: { TenantId: F.tenantId, UsuarioAperturaId: F.u.c1.id, FechaCierre: null },
            select: { SucursalId: true },
          });
          expect(new Set(propias.map((c) => c.SucursalId))).toEqual(new Set([F.suc.A, F.suc.D]));

          const vA = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
          const vD = await vender(F.u.c1, F.suc.D, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }]);
          expect(vA.status).toBe(201);
          expect(vD.status).toBe(201);
          const movA = await prisma.movimiento.findMany({ where: { ComprobanteId: BigInt(vA.body.comprobante.id) } });
          const movD = await prisma.movimiento.findMany({ where: { ComprobanteId: BigInt(vD.body.comprobante.id) } });
          expect(movA).toHaveLength(1);
          expect(movD).toHaveLength(1);
          expect(movA[0]).toMatchObject({ CajaId: cajaA, UsuarioId: F.u.c1.id, SucursalId: F.suc.A });
          expect(movD[0]).toMatchObject({ CajaId: cajaD, UsuarioId: F.u.c1.id, SucursalId: F.suc.D });
          // La caja de otro cajero en la misma sucursal no recibe nada.
          expect(await prisma.movimiento.count({ where: { CajaId: cajaA3 } })).toBe(0);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("esc. 6: dos aperturas simultáneas del mismo usuario en la misma sucursal: una sola caja y 409 para la otra", async () => {
          const res = await Promise.all([abrir(F.u.c1, F.suc.A), abrir(F.u.c1, F.suc.A)]);
          anotar(`11d aperturas simultáneas del mismo usuario (misma sucursal): ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
          expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
          const perdedora = res.find((r) => r.status === 409)!;
          expect(JSON.stringify(perdedora.body)).toMatch(/Ya tenés una caja abierta en esta sucursal/);
          const propias = await prisma.caja.count({
            where: { TenantId: F.tenantId, SucursalId: F.suc.A, UsuarioAperturaId: F.u.c1.id, FechaCierre: null },
          });
          expect(propias).toBe(1);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("esc. 6 (CAJA-4 por sucursal): las aperturas simultáneas del mismo usuario en sucursales distintas se permiten las dos", async () => {
          // La spec dice "misma o distinta sucursal", pero CAJA2-D03 y el escenario 5 fijan CAJA-4 por sucursal:
          // en sucursales distintas no hay conflicto.
          const res = await Promise.all([abrir(F.u.c3, F.suc.B), abrir(F.u.c3, F.suc.D)]);
          anotar(`11e aperturas simultáneas del mismo usuario (B y D): ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
          expect(res.map((r) => r.status), JSON.stringify(res.map((r) => r.body))).toEqual([200, 200]);
          const propias = await prisma.caja.findMany({
            where: { TenantId: F.tenantId, UsuarioAperturaId: F.u.c3.id, FechaCierre: null },
            select: { SucursalId: true },
          });
          expect(new Set(propias.map((c) => c.SucursalId))).toEqual(new Set([F.suc.B, F.suc.D]));
        });

        it("esc. 6: carrera mixta (el mismo usuario dos veces y otro a la vez): jamás dos cajas del mismo titular", async () => {
          const res = await Promise.all([
            abrir(F.u.c1, F.suc.A),
            abrir(F.u.c1, F.suc.A),
            abrir(F.u.c3, F.suc.A),
          ]);
          anotar(`11f carrera mixta c1+c1+c3: ${res.map((r) => `${r.status} (${r.ms} ms)`).join(", ")}`);
          for (const r of res) expect([200, 409]).toContain(r.status);
          const abiertas = await cajasAbiertas(F.suc.A);
          const porUsuario = new Map<bigint, number>();
          for (const c of abiertas) {
            porUsuario.set(c.UsuarioAperturaId, (porUsuario.get(c.UsuarioAperturaId) ?? 0) + 1);
          }
          for (const n of porUsuario.values()) expect(n).toBe(1);
          // Las dos peticiones de c1 jamás ganan juntas.
          expect(res.slice(0, 2).filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
          // Cada 200 es una caja; cada 409 es CAJA-4 o espera de locks.
          expect(abiertas).toHaveLength(res.filter((r) => r.status === 200).length);
          for (const r of res.filter((x) => x.status === 409)) {
            const texto = JSON.stringify(r.body);
            expect(/Ya tenés una caja abierta en esta sucursal|CONCURRENCIA/.test(texto)).toBe(true);
          }
          expect(await auditarHuerfanos()).toEqual([]);
        });
      });

      // ---------------------------------------------------------------------
      describe("12. Escritura vs cierre en POR_USUARIO (escenario 18)", () => {
        it("una venta en vuelo del titular hace esperar a SU cierre, que la incluye; la caja de otro cajero no se toca", async () => {
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 700);

          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 250 }], gate);
          await esperarEnVuelo(enVuelo, gate);

          const cierre = cerrar(F.u.c1, F.suc.A, { montoCierre: 1250 });
          const seg = seguimiento(cierre);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
          await dormir(800);
          expect(seg.terminado).toBe(false);
          gate.abrir();
          const [v, c] = await Promise.all([enVuelo, cierre]);
          anotar(`12a cierre esperó a la venta en vuelo: en espera tras ${t0} ms; venta=${v.status}; cierre=${c.status} (${c.ms} ms)`);
          expect(v.status).toBe(201);
          expect(c.status, JSON.stringify(c.body)).toBe(200);
          expect(c.body.arqueo.efectivoEsperado).toBe("1250.00");
          const { agregado } = await verificarCierreConsistente(cajaC1);
          expect(agregado.totales.entradas).toBe("250.00");

          // La caja del otro cajero sigue abierta, intacta y sin movimientos.
          await verificarSinCierreParcial(cajaC3);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC3 } })).toBe(0);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("un cierre en curso hace esperar a las escrituras: la de su titular da 409 sin filas y la de otro cajero se registra", async () => {
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
          const antes = await contarFilas();

          // Cierre en curso de la caja de c1: tiene el lock exclusivo de sucursal y la cierra antes de soltarlo.
          const retenida = retener(
            async (tx) => {
              await bloquearClave(tx, claveCajaSucursal(F.tenantId, F.suc.A));
            },
            async (tx) => {
              await tx.caja.updateMany({
                where: { Id: cajaC1, FechaCierre: null },
                data: { FechaCierre: new Date(), UsuarioCierreId: F.u.c1.id, MontoCierre: 1000 },
              });
            },
          );
          await retenida.gate.enVuelo;
          const ventaC1 = vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], TIPO_COMPROBANTE_VENTA.FACTURA_B);
          const ventaC3 = vender(F.u.c3, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 200 }], TIPO_COMPROBANTE_VENTA.FACTURA_C);
          const seg1 = seguimiento(ventaC1);
          const seg3 = seguimiento(ventaC3);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
          await dormir(800);
          expect(seg1.terminado).toBe(false);
          expect(seg3.terminado).toBe(false);
          retenida.gate.abrir();
          await retenida.tx;
          const [r1, r3] = await Promise.all([ventaC1, ventaC3]);
          anotar(`12b escrituras esperaron al cierre en curso: en espera tras ${t0} ms; c1=${r1.status} (${r1.ms} ms), c3=${r3.status} (${r3.ms} ms)`);

          // La del titular que cerró: caja cerrada, sin escritura posterior.
          expect(r1.status).toBe(409);
          expect(JSON.stringify(r1.body)).toMatch(/No tenés una caja abierta en esta sucursal/);
          // La del otro cajero entra normalmente en SU caja.
          expect(r3.status, JSON.stringify(r3.body)).toBe(201);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC1 } })).toBe(0);
          const movC3 = await prisma.movimiento.findMany({ where: { CajaId: cajaC3 } });
          expect(movC3).toHaveLength(1);
          expect(movC3[0].UsuarioId).toBe(F.u.c3.id);
          const d = await deltaFilas(antes);
          expect(d).toMatchObject({ comprobantes: 1, movimientos: 1, formasPago: 1 });
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("carrera real del titular (venta + gasto + cierre) con la venta de otro cajero: sin cierre parcial ni escrituras sueltas", async () => {
          for (let i = 0; i < 2; i++) {
            if (i > 0) {
              await resetear();
              await usarPorUsuario();
            }
            const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
            const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
            const antes = await contarFilas();

            const [venta, gasto, cierre, ajena] = await Promise.all([
              vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 300 }], TIPO_COMPROBANTE_VENTA.FACTURA_B),
              gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 }]),
              cerrar(F.u.c1, F.suc.A, { montoCierre: 1000, motivoDiferencia: "carrera CAJA-002" }),
              vender(F.u.c3, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 150 }], TIPO_COMPROBANTE_VENTA.FACTURA_C),
            ]);
            anotar(
              `12c carrera #${i + 1}: venta=${venta.status} (${venta.ms} ms), gasto=${gasto.status} (${gasto.ms} ms), cierre=${cierre.status} (${cierre.ms} ms), venta ajena=${ajena.status} (${ajena.ms} ms)`,
            );
            for (const r of [venta, gasto, cierre]) expect([200, 201, 409]).toContain(r.status);
            expect([201, 409]).toContain(ajena.status);

            // Las filas nuevas son exactamente las de las operaciones que respondieron bien.
            const d = await deltaFilas(antes);
            const ventas = (venta.status === 201 ? 1 : 0) + (ajena.status === 201 ? 1 : 0);
            expect(d.comprobantes).toBe(ventas);
            expect(d.movimientos).toBe(ventas);
            expect(d.gastos).toBe(gasto.status === 200 ? 1 : 0);
            expect(d.formasPago).toBe(ventas + (gasto.status === 200 ? 1 : 0));

            if (cierre.status === 200) {
              const { agregado } = await verificarCierreConsistente(cajaC1);
              expect(agregado.totales.entradas).toBe(venta.status === 201 ? "300.00" : "0.00");
            } else {
              expect(cierre.status).toBe(409);
              await verificarSinCierreParcial(cajaC1);
            }
            // La caja del otro cajero nunca queda cerrada ni a medias; su venta, si entró, es suya.
            await verificarSinCierreParcial(cajaC3);
            expect(await prisma.movimiento.count({ where: { CajaId: cajaC3 } })).toBe(ajena.status === 201 ? 1 : 0);
            expect(await auditarHuerfanos()).toEqual([]);
          }
        });
      });

      // ---------------------------------------------------------------------
      describe("13. Revocación de un titular sin frenar a otro (escenario 24)", () => {
        it("una revocación en curso (auth-usuario exclusivo) no frena las escrituras de otro cajero; después la del revocado da 403", async () => {
          const cajaRev = await abrirPropia(F.u.rev, F.suc.A, 1000);
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);

          const revocacion = revocacionEnVuelo(F.u.rev);
          await revocacion.gate.enVuelo;
          const segRevocacion = seguimiento(revocacion.tx);

          // Mientras la revocación de Laura está en curso, Sofía vende y gasta sin esperar.
          const v1 = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }], TIPO_COMPROBANTE_VENTA.FACTURA_B);
          const g1 = await gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 }]);
          anotar(`13a con la revocación de Laura en curso: venta de Sofía=${v1.status} (${v1.ms} ms), gasto=${g1.status} (${g1.ms} ms)`);
          expect(v1.status, JSON.stringify(v1.body)).toBe(201);
          expect(g1.status, JSON.stringify(g1.body)).toBe(200);
          expect(segRevocacion.terminado).toBe(false);

          // La venta de Laura, en cambio, espera a su revocación y al confirmar falla.
          const ventaRev = vender(F.u.rev, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 50 }], TIPO_COMPROBANTE_VENTA.FACTURA_C);
          const segVentaRev = seguimiento(ventaRev);
          await esperarHasta(() => hayEspera(claveAuthUsuario(F.tenantId, F.u.rev.id)));
          await dormir(500);
          expect(segVentaRev.terminado).toBe(false);
          revocacion.gate.abrir();
          await revocacion.tx;
          const rRev = await ventaRev;
          expect(rRev.status).toBe(403);

          // Sofía sigue operando y cierra su propia caja sin interrupción.
          const v2 = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 60 }], TIPO_COMPROBANTE_VENTA.FACTURA_B);
          expect(v2.status).toBe(201);
          const cierre = await cerrar(F.u.c1, F.suc.A, { montoCierre: 1120 }); // 1000 + 100 - 40 + 60
          expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
          await verificarCierreConsistente(cajaC1);

          // La caja de Laura no se cerró ni se reasignó: queda abierta, suya y sin movimientos.
          await verificarSinCierreParcial(cajaRev);
          const cajaLaura = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaRev } });
          expect(cajaLaura.UsuarioAperturaId).toBe(F.u.rev.id);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaRev } })).toBe(0);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("tras bloquear a Laura: ella no opera ni cierra; Sofía vende, gasta, cobra y cierra; supervisión cierra la de Laura sin reasignarla", async () => {
          await activarPuestoSeparado();
          const cajaRev = await abrirPropia(F.u.rev, F.suc.A, 1000);
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const pendienteId = await crearPendiente(F.u.c1, F.suc.A, 250);

          const bloqueo = await bloquearUsuario(F.u.admin, F.u.rev);
          expect(bloqueo.status).toBe(200);

          // Laura: suspendida (sólo su caja).
          // Con `PuestoCajaSeparado` la venta es diferida: lo que escribe en la caja es el cobro y el gasto.
          const antes = await contarFilas();
          const cobroLaura = await cobrarPendiente(F.u.rev, F.suc.A, pendienteId);
          const gastoLaura = await gastar(F.u.rev, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }]);
          const cierreLaura = await cerrar(F.u.rev, F.suc.A, { montoCierre: 1000 });
          anotar(`13b Laura bloqueada: cobro=${cobroLaura.status}, gasto=${gastoLaura.status}, cierre ordinario=${cierreLaura.status}`);
          expect(cobroLaura.status).toBe(403);
          expect(gastoLaura.status).toBe(403);
          expect(cierreLaura.status).toBe(403);
          expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);

          // Sofía: opera sin interrupción en su caja (gasto y cobro de la diferida).
          const gasto = await gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 40 }]);
          const cobro = await cobrarPendiente(F.u.c1, F.suc.A, pendienteId);
          expect(gasto.status, JSON.stringify(gasto.body)).toBe(200);
          expect(cobro.status, JSON.stringify(cobro.body)).toBe(200);
          const movCobro = await prisma.movimiento.findMany({ where: { ComprobanteId: pendienteId } });
          expect(movCobro).toHaveLength(1);
          expect(movCobro[0]).toMatchObject({ CajaId: cajaC1, UsuarioId: F.u.c1.id });

          const { agregado } = await ledgerDe(cajaC1);
          const cierre = await cerrar(F.u.c1, F.suc.A, { montoCierre: Number(agregado.efectivoEsperado) });
          expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
          await verificarCierreConsistente(cajaC1);

          // La caja de Laura sigue abierta, es suya, sin movimientos, y sólo la cierra supervisión.
          await verificarSinCierreParcial(cajaRev);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaRev } })).toBe(0);
          const ex = await cierreExcepcional(F.suc.A, cajaRev, 1000, "Laura bloqueada durante la prueba CAJA-002");
          expect(ex.status, JSON.stringify(ex.body)).toBe(200);
          expect(ex.body.arqueo.tipoCierre).toBe("EXCEPCIONAL");
          const cerrada = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaRev } });
          expect(cerrada.UsuarioAperturaId).toBe(F.u.rev.id);
          expect(cerrada.UsuarioCierreId).toBe(F.u.admin.id);
          await verificarCierreConsistente(cajaRev);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("quitarle caja:set al rol de Laura suspende sólo su caja; Sofía (otro rol) sigue operando", async () => {
          const cajaRev = await abrirPropia(F.u.rev, F.suc.A, 1000);
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);

          const cambio = await quitarCajaSetAlRol(F.rol.revocable, "CAJA-001 Cajero revocable");
          expect(cambio.status, JSON.stringify(cambio.body)).toBe(200);

          const antes = await contarFilas();
          const ventaLaura = await vender(F.u.rev, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 100 }]);
          const cierreLaura = await cerrar(F.u.rev, F.suc.A, { montoCierre: 1000 });
          anotar(`13c rol de Laura sin caja:set: venta=${ventaLaura.status}, cierre ordinario=${cierreLaura.status}`);
          expect(ventaLaura.status).toBe(403);
          expect(cierreLaura.status).toBe(403);
          expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);

          const venta = await vender(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 80 }]);
          const gasto = await gastar(F.u.c1, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 30 }]);
          expect(venta.status).toBe(201);
          expect(gasto.status).toBe(200);
          const cierre = await cerrar(F.u.c1, F.suc.A, { montoCierre: 1050 }); // 1000 + 80 - 30
          expect(cierre.status, JSON.stringify(cierre.body)).toBe(200);
          await verificarCierreConsistente(cajaC1);
          await verificarSinCierreParcial(cajaRev);
        });
      });

      // ---------------------------------------------------------------------
      describe("14. Cierre simultáneo de las últimas cajas con pendientes (escenario 32)", () => {
        it("las dos últimas cajas cierran a la vez con una pendiente: exactamente una cierra y la otra queda bloqueada", async () => {
          for (let i = 0; i < 2; i++) {
            if (i > 0) {
              await resetear();
              await usarPorUsuario();
            }
            await activarPuestoSeparado();
            const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
            const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
            const pendienteId = await crearPendiente(F.u.c1, F.suc.A, 250);

            const res = await Promise.all([
              cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 }),
              cerrar(F.u.c3, F.suc.A, { montoCierre: 1000 }),
            ]);
            anotar(`14a cierres simultáneos #${i + 1}: c1=${res[0].status} (${res[0].ms} ms), c3=${res[1].status} (${res[1].ms} ms)`);
            const ganadoras = res.filter((r) => r.status === 200);
            const perdedoras = res.filter((r) => r.status === 409);
            expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
            expect(perdedoras).toHaveLength(1);
            const perdedora = perdedoras[0];
            // No es un timeout de locks: es la regla de la última caja operativa.
            expect(perdedora.body.error.details.codigo).toBe("COBROS_PENDIENTES");
            expect(perdedora.body.error.details.ultimaCajaOperativa).toBe(true);
            // La que cerró primero vio otra caja operativa y dejó la pendiente sin tocar.
            expect(ganadoras[0].body.pendientesInformados).toBe(1);

            const idxGanadora = res.indexOf(ganadoras[0]);
            const cajaGanadora = idxGanadora === 0 ? cajaC1 : cajaC3;
            const cajaPerdedora = idxGanadora === 0 ? cajaC3 : cajaC1;
            const usuarioPerdedora = idxGanadora === 0 ? F.u.c3 : F.u.c1;
            const { caja } = await verificarCierreConsistente(cajaGanadora);
            expect(caja.TipoCierre).toBe("ORDINARIO");
            await verificarSinCierreParcial(cajaPerdedora);
            expect(await cajasAbiertas(F.suc.A)).toHaveLength(1);
            expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);

            // Reintentar no sirve: sigue siendo la última con pendientes. Sólo la excepcional de supervisión.
            const reintento = await cerrar(usuarioPerdedora, F.suc.A, { montoCierre: 1000 });
            expect(reintento.status).toBe(409);
            expect(reintento.body.error.details.codigo).toBe("COBROS_PENDIENTES");
            const ex = await cierreExcepcional(F.suc.A, cajaPerdedora, 1000, "Última caja con pendientes (prueba CAJA-002)");
            expect(ex.status, JSON.stringify(ex.body)).toBe(200);
            expect(ex.body.pendientesExceptuados).toBe(1);
            expect(ex.body.arqueo.tipoCierre).toBe("EXCEPCIONAL");
            expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);
            expect(await pendientesDe(F.suc.A)).toBe(1);
            await verificarCierreConsistente(cajaPerdedora);
            expect(await auditarHuerfanos()).toEqual([]);
          }
        });

        it("con una tercera caja suspendida (no operativa) las dos últimas operativas siguen la misma regla", async () => {
          await activarPuestoSeparado();
          const cajaRev = await abrirPropia(F.u.rev, F.suc.A, 1000);
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
          const pendienteId = await crearPendiente(F.u.c1, F.suc.A, 250);
          expect((await bloquearUsuario(F.u.admin, F.u.rev)).status).toBe(200);

          const res = await Promise.all([
            cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 }),
            cerrar(F.u.c3, F.suc.A, { montoCierre: 1000 }),
          ]);
          anotar(`14b cierres simultáneos con una caja suspendida: c1=${res[0].status} (${res[0].ms} ms), c3=${res[1].status} (${res[1].ms} ms)`);
          const ganadoras = res.filter((r) => r.status === 200);
          const perdedoras = res.filter((r) => r.status === 409);
          expect(ganadoras, JSON.stringify(res.map((r) => r.body))).toHaveLength(1);
          expect(perdedoras).toHaveLength(1);
          // La suspendida no cuenta como operativa: la segunda es la última.
          expect(perdedoras[0].body.error.details.codigo).toBe("COBROS_PENDIENTES");
          expect(ganadoras[0].body.pendientesInformados).toBe(1);

          const idxGanadora = res.indexOf(ganadoras[0]);
          await verificarCierreConsistente(idxGanadora === 0 ? cajaC1 : cajaC3);
          await verificarSinCierreParcial(idxGanadora === 0 ? cajaC3 : cajaC1);
          await verificarSinCierreParcial(cajaRev);
          expect(await cajasAbiertas(F.suc.A)).toHaveLength(2);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);
        });
      });

      // ---------------------------------------------------------------------
      describe("15. Revocación vs último cierre operativo (escenarios 43 y 44)", () => {
        /** Martín (rev) y Ana (c1) con su caja abierta y una venta diferida pendiente en la sucursal. */
        async function prepararAnaYMartin() {
          await activarPuestoSeparado();
          const cajaMartin = await abrirPropia(F.u.rev, F.suc.A, 1000);
          const cajaAna = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const pendienteId = await crearPendiente(F.u.c1, F.suc.A, 250);
          return { cajaAna, cajaMartin, pendienteId };
        }

        it("esc. 43: la revocación de Martín confirma primero; Ana ve los pendientes y su cierre ordinario se bloquea; sólo queda el excepcional", async () => {
          const { cajaAna, cajaMartin, pendienteId } = await prepararAnaYMartin();

          const bloqueo = await bloquearUsuario(F.u.admin, F.u.rev);
          expect(bloqueo.status).toBe(200);

          const cierreAna = await cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 });
          anotar(`15a (43) cierre de Ana tras la revocación de Martín: ${cierreAna.status} ${cierreAna.body?.error?.details?.codigo} (${cierreAna.ms} ms)`);
          expect(cierreAna.status).toBe(409);
          expect(cierreAna.body.error.details.codigo).toBe("COBROS_PENDIENTES");
          expect(cierreAna.body.error.details.ultimaCajaOperativa).toBe(true);
          await verificarSinCierreParcial(cajaAna);

          // Martín queda suspendido: no opera ni cierra de forma ordinaria.
          const antes = await contarFilas();
          expect((await cobrarPendiente(F.u.rev, F.suc.A, pendienteId)).status).toBe(403);
          expect((await gastar(F.u.rev, F.suc.A, [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 10 }])).status).toBe(403);
          expect((await cerrar(F.u.rev, F.suc.A, { montoCierre: 1000 })).status).toBe(403);
          expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);

          // Sólo la supervisión cierra: excepcional, con motivo, y la pendiente queda intacta.
          const ex = await cierreExcepcional(F.suc.A, cajaAna, 1000, "Último cierre con Martín revocado (prueba CAJA-002)");
          expect(ex.status, JSON.stringify(ex.body)).toBe(200);
          expect(ex.body.pendientesExceptuados).toBe(1);
          expect(ex.body.arqueo.tipoCierre).toBe("EXCEPCIONAL");
          const cerrada = await prisma.caja.findUniqueOrThrow({ where: { Id: cajaAna } });
          expect(cerrada.UsuarioAperturaId).toBe(F.u.c1.id);
          expect(cerrada.UsuarioCierreId).toBe(F.u.admin.id);
          expect(cerrada.MotivoCierreExcepcional).toMatch(/prueba CAJA-002/);
          await verificarCierreConsistente(cajaAna);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);

          // La caja de Martín sigue abierta y suya, a la espera de la supervisión o de su restitución.
          await verificarSinCierreParcial(cajaMartin);
          expect((await prisma.caja.findUniqueOrThrow({ where: { Id: cajaMartin } })).UsuarioAperturaId).toBe(F.u.rev.id);
        });

        it("esc. 43: Ana ya había pedido el cierre y esperaba el lock; la revocación de Martín confirma en medio y Ana re-evalúa y se bloquea", async () => {
          const { cajaAna, cajaMartin, pendienteId } = await prepararAnaYMartin();

          // Otra operación exclusiva de la sucursal en curso: Ana queda en la cola del lock.
          const retenida = retener((tx) => bloquearClave(tx, claveCajaSucursal(F.tenantId, F.suc.A)));
          await retenida.gate.enVuelo;
          const cierreAna = cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 });
          const seg = seguimiento(cierreAna);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));

          // La revocación (auth-usuario exclusivo) confirma mientras Ana espera: no comparte locks con ella.
          const tRev = Date.now();
          await revocarRapido(F.u.rev);
          const msRevocacion = Date.now() - tRev;
          expect(seg.terminado).toBe(false);
          retenida.gate.abrir();
          await retenida.tx;
          const r = await cierreAna;
          anotar(`15b (43) Ana en cola (espera tras ${t0} ms), revocación de Martín=${msRevocacion} ms; cierre de Ana=${r.status} ${r.body?.error?.details?.codigo} (${r.ms} ms)`);
          // Re-evaluó DENTRO del lock: ve a Martín suspendido, es la última operativa y se bloquea.
          expect(r.status).toBe(409);
          expect(r.body.error.details.codigo).toBe("COBROS_PENDIENTES");
          await verificarSinCierreParcial(cajaAna);
          await verificarSinCierreParcial(cajaMartin);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);
        });

        it("esc. 44: el cierre de Ana se serializa antes de que confirme la revocación de Martín; el cierre es terminal y la revocación no se frena", async () => {
          const { cajaAna, cajaMartin, pendienteId } = await prepararAnaYMartin();

          // La revocación de Martín ya tiene sus locks pero todavía no confirmó.
          const revocacion = revocacionEnVuelo(F.u.rev);
          await revocacion.gate.enVuelo;

          // Ana cierra: Martín aún es operativo, así que es una caja válida para cerrar con pendientes en la sucursal.
          const cierreAna = await cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 });
          anotar(`15c (44) cierre de Ana con la revocación de Martín sin confirmar: ${cierreAna.status} (${cierreAna.ms} ms); pendientesInformados=${cierreAna.body?.pendientesInformados}`);
          expect(cierreAna.status, JSON.stringify(cierreAna.body)).toBe(200);
          expect(cierreAna.body.pendientesInformados).toBe(1);
          expect(cierreAna.body.arqueo.tipoCierre).toBe("ORDINARIO");
          const fotoCierre = JSON.stringify(await prisma.caja.findUniqueOrThrow({ where: { Id: cajaAna } }));

          // Ahora confirma la revocación: no se bloquea ni se revierte, y no toca el cierre ya confirmado.
          revocacion.gate.abrir();
          await revocacion.tx;
          expect((await prisma.usuario.findUniqueOrThrow({ where: { Id: F.u.rev.id } })).EstaBloqueado).toBe(true);
          expect(JSON.stringify(await prisma.caja.findUniqueOrThrow({ where: { Id: cajaAna } }))).toBe(fotoCierre);
          await verificarCierreConsistente(cajaAna);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);

          // Martín queda suspendido (no opera ni cierra de forma ordinaria) y su caja sigue abierta, sin mutación retroactiva.
          const antes = await contarFilas();
          expect((await cobrarPendiente(F.u.rev, F.suc.A, pendienteId)).status).toBe(403);
          expect((await cerrar(F.u.rev, F.suc.A, { montoCierre: 1000 })).status).toBe(403);
          expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
          await verificarSinCierreParcial(cajaMartin);

          // Recuperación posterior: supervisión, sin tocar el cierre de Ana.
          const ex = await cierreExcepcional(F.suc.A, cajaMartin, 1000, "Martín revocado después del cierre de Ana (prueba CAJA-002)");
          expect(ex.status, JSON.stringify(ex.body)).toBe(200);
          expect(ex.body.pendientesExceptuados).toBe(1);
          expect(JSON.stringify(await prisma.caja.findUniqueOrThrow({ where: { Id: cajaAna } }))).toBe(fotoCierre);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);
        });

        it("esc. 43/44: carrera real del cierre de Ana con la revocación de Martín: el resultado es uno de los dos órdenes y siempre consistente", async () => {
          const { cajaAna, cajaMartin, pendienteId } = await prepararAnaYMartin();

          const [cierreAna, bloqueo] = await Promise.all([
            cerrar(F.u.c1, F.suc.A, { montoCierre: 1000 }),
            bloquearUsuario(F.u.admin, F.u.rev),
          ]);
          anotar(`15d carrera cierre de Ana vs revocación de Martín: cierre=${cierreAna.status} ${cierreAna.body?.error?.details?.codigo ?? ""} (${cierreAna.ms} ms); revocación=${bloqueo.status} (${bloqueo.ms} ms)`);
          // La revocación nunca se bloquea ni se revierte por motivos comerciales.
          expect(bloqueo.status).toBe(200);
          expect((await prisma.usuario.findUniqueOrThrow({ where: { Id: F.u.rev.id } })).EstaBloqueado).toBe(true);

          if (cierreAna.status === 200) {
            // Orden 44: el cierre de Ana se serializó antes y es terminal.
            expect(cierreAna.body.pendientesInformados).toBe(1);
            await verificarCierreConsistente(cajaAna);
          } else {
            // Orden 43: Ana ve a Martín suspendido y se bloquea por ser la última operativa.
            expect(cierreAna.status).toBe(409);
            expect(cierreAna.body.error.details.codigo).toBe("COBROS_PENDIENTES");
            await verificarSinCierreParcial(cajaAna);
          }
          // En los dos órdenes: Martín suspendido, su caja abierta y la pendiente sin tocar.
          const antes = await contarFilas();
          expect((await cobrarPendiente(F.u.rev, F.suc.A, pendienteId)).status).toBe(403);
          expect(await deltaFilas(antes)).toEqual(SIN_CAMBIOS);
          await verificarSinCierreParcial(cajaMartin);
          expect(await estadoDe(pendienteId)).toBe(ESTADO_FACTURA.PENDIENTE);
          expect(await auditarHuerfanos()).toEqual([]);
        });
      });

      // ---------------------------------------------------------------------
      describe("16. D1: escrituras de distintos cajeros no se esperan; apertura y cierre sí", () => {
        const ef = (monto: number): Pago[] => [{ tipoPago: TIPO_PAGO.EFECTIVO, monto }];

        it("D1: la venta (y el gasto) de un cajero avanza sin esperar mientras la venta de otro cajero de la misma sucursal sigue abierta", async () => {
          await abrirPropia(F.u.c1, F.suc.A);
          await abrirPropia(F.u.c3, F.suc.A);
          // Referencia: la misma venta sola.
          const sola = await vender(F.u.c3, F.suc.A, ef(100), TIPO_COMPROBANTE_VENTA.FACTURA_C);
          expect(sola.status).toBe(201);

          // Tipos distintos (B y C) para no compartir el lock del contador, que no es el de la sucursal.
          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, ef(100), gate, TIPO_COMPROBANTE_VENTA.FACTURA_B);
          await esperarEnVuelo(enVuelo, gate);
          const seg = seguimiento(enVuelo);

          const libre = await vender(F.u.c3, F.suc.A, ef(200), TIPO_COMPROBANTE_VENTA.FACTURA_C);
          const gasto = await gastar(F.u.c3, F.suc.A, ef(30));
          const hayEsperaDeSucursal = await hayEspera(claveCajaSucursal(F.tenantId, F.suc.A));
          // La venta de c1 sigue retenida con su lock compartido: las de c3 terminaron mientras tanto.
          const retenidaSigue = !seg.terminado;
          gate.abrir();
          const retenida = await enVuelo;
          anotar(
            `16a D1 dos cajeros, misma sucursal: venta sola=${sola.ms} ms; venta con otra en vuelo=${libre.status} (${libre.ms} ms); gasto=${gasto.status} (${gasto.ms} ms); retenida=${retenida.status} (${retenida.ms} ms); espera en caja:=${hayEsperaDeSucursal}`,
          );
          expect(retenidaSigue).toBe(true);
          expect(libre.status, JSON.stringify(libre.body)).toBe(201);
          expect(gasto.status, JSON.stringify(gasto.body)).toBe(200);
          expect(retenida.status).toBe(201);
          expect(hayEsperaDeSucursal).toBe(false);
          // Si esperara, daría 409 a los 5 s de lock_timeout; el margen es generoso (2x la venta sola + 2 s).
          expect(JSON.stringify(libre.body)).not.toMatch(/CONCURRENCIA/);
          expect(libre.ms).toBeLessThan(sola.ms * 2 + 2000);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        it("D1: una apertura (exclusiva) espera a la venta en vuelo de otro cajero y recién después abre", async () => {
          await abrirPropia(F.u.c1, F.suc.A);
          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, ef(100), gate);
          await esperarEnVuelo(enVuelo, gate);

          const apertura = abrir(F.u.c3, F.suc.A);
          const seg = seguimiento(apertura);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
          await dormir(800);
          expect(seg.terminado).toBe(false);
          gate.abrir();
          const [v, a] = await Promise.all([enVuelo, apertura]);
          anotar(`16b D1 apertura esperó a la venta en vuelo: en espera tras ${t0} ms; venta=${v.status}; apertura=${a.status} (${a.ms} ms)`);
          expect(v.status).toBe(201);
          expect(a.status, JSON.stringify(a.body)).toBe(200);
          expect(a.body.caja.ModalidadCaja).toBe("POR_USUARIO");
          expect(await cajasAbiertas(F.suc.A)).toHaveLength(2);
        });

        it("D1: el cierre (exclusivo) de un cajero espera a la venta en vuelo de otro de la sucursal; ninguna de las dos cajas se mezcla", async () => {
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.A, ef(100), gate);
          await esperarEnVuelo(enVuelo, gate);

          const cierre = cerrar(F.u.c3, F.suc.A, { montoCierre: 1000 });
          const seg = seguimiento(cierre);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
          await dormir(800);
          expect(seg.terminado).toBe(false);
          gate.abrir();
          const [v, c] = await Promise.all([enVuelo, cierre]);
          anotar(`16c D1 cierre esperó a la venta en vuelo de otro cajero: en espera tras ${t0} ms; venta=${v.status}; cierre=${c.status} (${c.ms} ms)`);
          expect(v.status).toBe(201);
          expect(c.status, JSON.stringify(c.body)).toBe(200);
          await verificarCierreConsistente(cajaC3);
          // La venta de c1 quedó en la caja de c1, que sigue abierta con su movimiento.
          await verificarSinCierreParcial(cajaC1);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC1 } })).toBe(1);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC3 } })).toBe(0);
        });

        it("D1: una apertura o cierre en curso (exclusivo) hace esperar a las escrituras de los dos cajeros, que luego avanzan juntas sin esperarse", async () => {
          const cajaC1 = await abrirPropia(F.u.c1, F.suc.A, 1000);
          const cajaC3 = await abrirPropia(F.u.c3, F.suc.A, 1000);
          const retenida = retener((tx) => bloquearClave(tx, claveCajaSucursal(F.tenantId, F.suc.A)));
          await retenida.gate.enVuelo;

          const v1 = vender(F.u.c1, F.suc.A, ef(100), TIPO_COMPROBANTE_VENTA.FACTURA_B);
          const v3 = vender(F.u.c3, F.suc.A, ef(200), TIPO_COMPROBANTE_VENTA.FACTURA_C);
          const seg1 = seguimiento(v1);
          const seg3 = seguimiento(v3);
          const t0 = await esperarHasta(() => hayEspera(claveCajaSucursal(F.tenantId, F.suc.A)));
          await dormir(800);
          expect(seg1.terminado).toBe(false);
          expect(seg3.terminado).toBe(false);
          retenida.gate.abrir();
          await retenida.tx;
          const [r1, r3] = await Promise.all([v1, v3]);
          anotar(`16d D1 dos escrituras esperaron a la operación exclusiva: en espera tras ${t0} ms; c1=${r1.status} (${r1.ms} ms), c3=${r3.status} (${r3.ms} ms)`);
          expect(r1.status, JSON.stringify(r1.body)).toBe(201);
          expect(r3.status, JSON.stringify(r3.body)).toBe(201);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC1 } })).toBe(1);
          expect(await prisma.movimiento.count({ where: { CajaId: cajaC3 } })).toBe(1);
          expect(await auditarHuerfanos()).toEqual([]);
        });

        /** COMPARTIDA (sucursal C): c1 es el responsable; c2, un operador. */
        async function abrirCompartida() {
          const apertura = await abrir(F.u.c1, F.suc.C, 1000);
          expect(apertura.status, JSON.stringify(apertura.body)).toBe(200);
          expect(apertura.body.caja.ModalidadCaja).toBe("COMPARTIDA");
          return BigInt(apertura.body.caja.Id);
        }

        it("D1 en COMPARTIDA: el lock de sucursal es compartido (sin espera advisory), pero dos escrituras de la MISMA caja se ordenan por su fila", async () => {
          // Plan D1: "dos escrituras sobre la misma caja ya se ordenan por la fila de Caja en el reclamo".
          // El lock de sucursal compartido no las serializa; la fila de Caja (updateMany del reclamo) sí.
          const cajaC = await abrirCompartida();
          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.C, ef(100), gate, TIPO_COMPROBANTE_VENTA.FACTURA_B);
          await esperarEnVuelo(enVuelo, gate);
          const seg = seguimiento(enVuelo);

          const operador = vender(F.u.c2, F.suc.C, ef(200), TIPO_COMPROBANTE_VENTA.FACTURA_C);
          const segOperador = seguimiento(operador);
          const t0 = await esperarHasta(hayEsperaDeFila);
          const esperaAdvisory = await hayEspera(claveCajaSucursal(F.tenantId, F.suc.C));
          await dormir(500);
          expect(segOperador.terminado).toBe(false);
          expect(seg.terminado).toBe(false);
          gate.abrir();
          const [retenida, op] = await Promise.all([enVuelo, operador]);
          anotar(`16e D1 COMPARTIDA: el operador esperó la fila de Caja (tras ${t0} ms) y NO el lock de sucursal (espera advisory=${esperaAdvisory}); operador=${op.status} (${op.ms} ms); retenida=${retenida.status} (${retenida.ms} ms)`);
          expect(esperaAdvisory).toBe(false);
          expect(retenida.status).toBe(201);
          expect(op.status, JSON.stringify(op.body)).toBe(201);
          // Las dos entraron en la misma caja compartida, cada una a nombre de quien la hizo.
          const movs = await prisma.movimiento.findMany({ where: { CajaId: cajaC } });
          expect(new Set(movs.map((m) => m.UsuarioId))).toEqual(new Set([F.u.c1.id, F.u.c2.id]));
          expect(await auditarHuerfanos()).toEqual([]);
        });

        /**
         * HALLAZGO (producción, `handler.ts:40-50`): la espera por la fila de Caja (reclamo `updateMany`)
         * vence con `lock_timeout` (55P03) y Prisma la reporta como `PrismaClientUnknownRequestError` SIN
         * `code` ni `meta.code`: `isConcurrencyError` no la reconoce y el cliente recibe 500 en lugar del 409
         * CONCURRENCIA. Antes de D1 el que esperaba lo hacía en el lock advisory (`$executeRaw` -> P2010 con
         * `meta.code`), que sí se traduce. El 55P03 del ORM se mapea en `isConcurrencyError` (handler.ts).
         */
        it("D1 en COMPARTIDA: si el operador espera más de 5 s la fila de Caja, la respuesta es 409 CONCURRENCIA", async () => {
          await abrirCompartida();
          const gate = nuevoGate();
          const enVuelo = ventaEnVuelo(F.u.c1, F.suc.C, ef(100), gate, TIPO_COMPROBANTE_VENTA.FACTURA_B);
          await esperarEnVuelo(enVuelo, gate);
          try {
            const operador = vender(F.u.c2, F.suc.C, ef(200), TIPO_COMPROBANTE_VENTA.FACTURA_C);
            await esperarHasta(hayEsperaDeFila);
            await dormir(6500); // más que el lock_timeout de 5 s
            const op = await operador;
            anotar(`16e' operador tras >5 s de espera por la fila de Caja: ${op.status} ${JSON.stringify(op.body?.error ?? op.body)}`);
            expect(op.status).toBe(409);
            expect(op.body.error.details.motivo).toBe("CONCURRENCIA");
          } finally {
            gate.abrir();
            await enVuelo;
          }
        });

        it("medición: dos ventas simultáneas del mismo tipo de dos cajeros (comparten el lock del contador, no el de la sucursal)", async () => {
          await abrirPropia(F.u.c1, F.suc.A);
          await abrirPropia(F.u.c3, F.suc.A);
          const sola = await vender(F.u.c1, F.suc.A, ef(100), TIPO_COMPROBANTE_VENTA.FACTURA_B);
          expect(sola.status).toBe(201);

          const t0 = Date.now();
          const [a, b] = await Promise.all([
            vender(F.u.c1, F.suc.A, ef(100), TIPO_COMPROBANTE_VENTA.FACTURA_B),
            vender(F.u.c3, F.suc.A, ef(200), TIPO_COMPROBANTE_VENTA.FACTURA_B),
          ]);
          const total = Date.now() - t0;
          anotar(`16f medición mismo tipo, dos cajeros: sola=${sola.ms} ms; c1=${a.status} (${a.ms} ms), c3=${b.status} (${b.ms} ms); total=${total} ms`);
          for (const r of [a, b]) {
            expect([201, 409]).toContain(r.status);
            if (r.status === 409) expect(r.body.error.details.motivo).toBe("CONCURRENCIA");
          }
          expect(await auditarHuerfanos()).toEqual([]);
        });
      });
    });
  },
);
