/**
 * SPEC-FISC-003 T14: concurrencia fiscal en PostgreSQL REAL con ARCA simulado.
 *
 * Usa Prisma REAL y el coordinador de series real (`serieFiscal.ts`, `facturacion.service.ts`,
 * `recuperacion.ts`, `lotes.ts`): el SQL crudo, el lease, el fencing, los índices únicos
 * parciales y los CHECK corren contra la base de prueba. WSFEv1 es un simulador
 * (`fiscal.testutils.ts`) enchufado en lugar de `crearClienteWsfe`: NUNCA sale a la red.
 * Sólo se mockean la identidad (`getAuthContext`), Supabase, el correo, `after`, el rate limit,
 * la lectura de credenciales (`getArcaConfig`) y el flag "ARCA habilitada".
 *
 * Se SALTEA salvo que exista `FISC_DB_TESTS=1`, para que `pnpm test` nunca toque la base.
 * Correrlo SERIAL, sin otros procesos usando la base, con el `.env` de prueba cargado:
 *
 *   set -a; . ./.env; set +a
 *   FISC_DB_TESTS=1 npx vitest run src/lib/facturacion/fiscal.concurrent.test.ts
 *
 * Datos: un comercio propio "FISC-003 concurrencia" (más "FISC-003 concurrencia B" para el
 * escenario de dos comercios con el mismo CUIT), con sucursales, roles, usuarios, cliente y
 * configuración propios; se reutilizan si ya existen. Las series fiscales usan un CUIT
 * FICTICIO (`CUIT_A`/`CUIT_X`) y un punto de venta propio por escenario (6001...), así que
 * no chocan con los CUIT de homologación que comparten los comercios 1/3 y 2/4 (caracterización
 * §4). NUNCA se lee ni se modifica otro comercio. Las filas transaccionales del comercio propio
 * (comprobantes, facturas electrónicas, intentos, eventos, lotes, series de los CUIT ficticios,
 * cajas, ventas...) se borran al empezar y al terminar (salvo `FISC_DB_CONSERVAR=1`); los datos
 * maestros quedan para la próxima corrida. Dentro de una corrida NO se borra evidencia fiscal
 * antes de las aserciones. No se aplican migraciones ni seeds.
 *
 * Tiempos: con la base remota (≈260 ms por consulta) una autorización completa ronda 10-15 s.
 * `FISC_DB_INFORME=<archivo>` deja en un archivo las líneas de resultado con sus tiempos.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { appendFileSync, readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { Prisma } from "../../../prisma/generated/prisma";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { createError } from "@/lib/errors/types";
import { ArcaTransporteError } from "@/lib/services/wsfev1.client";
import type { ArcaCredenciales } from "@/lib/services/wsfev1.client";
import {
  SimuladorArca,
  crearCompuerta,
  dormir,
  voucherDePrueba,
  type Compuerta,
  type SerieArca,
} from "./fiscal.testutils";

const ACTIVO = process.env.FISC_DB_TESTS === "1";
const TIMEOUT = 900_000;

// ---------------------------------------------------------------------------
// Mocks (identidad, Supabase, correo, `after`, rate limit, credenciales y ARCA)
// ---------------------------------------------------------------------------

type Gancho = (args: unknown[]) => unknown;

const ctrl = vi.hoisted(() => {
  // Con tanta latencia al pooler remoto, el pool por defecto de Prisma se queda corto
  // para los escenarios paralelos: se amplía sólo cuando el archivo está activo.
  if (
    process.env.FISC_DB_TESTS === "1" &&
    process.env.DATABASE_URL &&
    !process.env.DATABASE_URL.includes("connection_limit")
  ) {
    const sep = process.env.DATABASE_URL.includes("?") ? "&" : "?";
    process.env.DATABASE_URL += `${sep}connection_limit=20&pool_timeout=60`;
  }
  return {
    sim: null as unknown as import("./fiscal.testutils").SimuladorArca,
    cfg: new Map<string, { cuit: number; cert: string; key: string; production: boolean }>(),
    arcaHabilitada: false,
    /** Ganchos que corren ANTES de la función real del coordinador (con los argumentos sin `db`). */
    hooks: {} as Record<string, Gancho | undefined>,
    /** Ganchos que corren DESPUÉS. */
    despues: {} as Record<string, Gancho | undefined>,
  };
});

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(async () => undefined),
}));
vi.mock("@/lib/caja/emailCierre", () => ({ enviarEmailCierreCaja: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({})),
}));
// El estado de ARCA lo controla el test; autorizarComprobante queda REAL.
vi.mock("@/lib/services/facturacion.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/facturacion.service")>()),
  isFacturacionElectronicaHabilitada: vi.fn(async () => ctrl.arcaHabilitada),
}));
// Credenciales ficticias; el punto de venta de la sucursal se lee de la base (real).
vi.mock("@/lib/services/arca.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/arca.service")>()),
  getArcaConfig: vi.fn(),
}));
// WSFEv1 simulado: lo único que se reemplaza del cliente es la fábrica; el clasificador, las
// validaciones y los errores tipados son los reales.
vi.mock("@/lib/services/wsfev1.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/wsfev1.client")>()),
  crearClienteWsfe: vi.fn((cred: ArcaCredenciales) => ctrl.sim.clientePara(cred)),
}));

/** Envuelve una función async con ganchos que el test activa para "pausar" un proceso en un punto exacto. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function envolver<T extends (...args: any[]) => Promise<any>>(nombre: string, fn: T): T {
  return (async (...args: Parameters<T>) => {
    await ctrl.hooks[nombre]?.(args.slice(1));
    const resultado = await fn(...args);
    await ctrl.despues[nombre]?.(args.slice(1));
    return resultado;
  }) as T;
}

vi.mock("@/lib/facturacion/serieFiscal", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/facturacion/serieFiscal")>();
  return {
    ...o,
    adquirirLease: envolver("adquirirLease", o.adquirirLease),
    reservarNumero: envolver("reservarNumero", o.reservarNumero),
    renovarLease: envolver("renovarLease", o.renovarLease),
    consolidar: envolver("consolidar", o.consolidar),
  };
});
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>();
  return {
    ...o,
    resolverAutorizacionFiscal: envolver("resolverAutorizacionFiscal", o.resolverAutorizacionFiscal),
  };
});

// ---------------------------------------------------------------------------
// Módulos que tocan Prisma: se importan recién cuando el archivo está activo
// ---------------------------------------------------------------------------

type PrismaCliente = typeof import("@/DB/prisma").default;
let prisma: PrismaCliente;
const M = {} as {
  serie: typeof import("@/lib/facturacion/serieFiscal");
  facturacion: typeof import("@/lib/services/facturacion.service");
  recuperacion: typeof import("@/lib/facturacion/recuperacion");
  lotes: typeof import("@/lib/facturacion/lotes");
  caja: typeof import("@/app/api/caja/route");
  crearVenta: typeof import("@/lib/ventas/crearVenta");
  servicios: typeof import("@/lib/services/comprobantes");
  reprocesar: typeof import("@/app/api/facturacion/electronica/[id]/reprocesar/route");
  recuperar: typeof import("@/app/api/facturacion/electronica/[id]/recuperar/route");
  verificar: typeof import("@/app/api/facturacion/electronica/[id]/verificar/route");
  intentos: typeof import("@/app/api/facturacion/electronica/[id]/intentos/route");
  handler: typeof import("@/lib/errors/handler");
  arca: typeof import("@/lib/services/arca.service");
  auth: typeof import("@/lib/auth/getAuthUser");
};

// ---------------------------------------------------------------------------
// Fixture: comercios propios
// ---------------------------------------------------------------------------

const NOMBRE_TENANT = "FISC-003 concurrencia";
const NOMBRE_TENANT_B = "FISC-003 concurrencia B";
/** CUIT ficticio de los comercios propios (ningún comercio real lo usa: se verifica en el escenario 0). */
const CUIT_A = "20300030031";
/** Segundo CUIT ficticio, para los escenarios que cambian la configuración fiscal. */
const CUIT_X = "20300030058";
const CUITS_PROPIOS = [CUIT_A, CUIT_X];
/** Factura B de ARCA (el tipo local 2). */
const CBTE_TIPO_B = 6;
const PV_BASE = 6000;

interface U {
  key: string;
  id: bigint;
  empleadoId: bigint;
  authUserId: string;
  esAdmin: boolean;
  tenantId: bigint;
}

const F = {
  tenantId: BigInt(0),
  tenantB: BigInt(0),
  suc: {} as Record<"A" | "B" | "C" | "D", bigint>,
  sucB: BigInt(0),
  u: {} as Record<"admin" | "c1" | "c2" | "rev" | "adminB", U>,
  rol: {} as Record<"admin" | "cajero", bigint>,
  clienteId: BigInt(0),
  clienteB: BigInt(0),
  articuloId: BigInt(0),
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

const ACCESO: Record<"admin" | "c1" | "c2" | "rev", Array<"A" | "B" | "C" | "D">> = {
  admin: ["A", "B", "C", "D"],
  c1: ["A", "C", "D"],
  c2: ["A", "B", "C", "D"],
  rev: ["A", "B"],
};

const informe: string[] = [];
const anotar = (linea: string) => {
  informe.push(linea);
  console.info(`[T14] ${linea}`);
  // El reporter oculta los logs de los tests que pasan: con FISC_DB_INFORME=<archivo> quedan todos.
  if (process.env.FISC_DB_INFORME) appendFileSync(process.env.FISC_DB_INFORME, `${linea}\n`);
};

/** Compuertas creadas por el test: al terminar cada test se abren todas, pase lo que pase. */
const compuertas: Compuerta[] = [];
const nuevaCompuerta = () => {
  const g = crearCompuerta();
  compuertas.push(g);
  return g;
};
/** Promesas largas del test: se espera que terminen antes de pasar al siguiente. */
const pendientes: Promise<unknown>[] = [];
const rastrear = <T>(p: Promise<T>): Promise<T> => {
  pendientes.push(p.catch(() => undefined));
  return p;
};

/** Espera una compuerta con tope, para que un test colgado falle en vez de bloquearse. */
async function alcanzar(g: Compuerta, ms = 120_000): Promise<void> {
  await Promise.race([
    g.alcanzada,
    dormir(ms).then(() => {
      throw new Error(`Nadie llegó a la compuerta en ${ms} ms`);
    }),
  ]);
}

// --- Resp (rutas) ----------------------------------------------------------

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

const conId = (id: bigint) => ({ params: Promise.resolve({ id: String(id) }) });

// --- Comprobantes y series --------------------------------------------------

interface Comp {
  id: bigint;
  tenantId: bigint;
  sucursalId: bigint;
}

let numeroComprobante = 100_000;
let pvActual = PV_BASE;

/** Fecha de hoy en Argentina como `YYYYMMDD`. */
const hoyArca = () => diaComprobante(new Date()).replace(/-/g, "");

/**
 * Crea `n` facturas B de $1000 (consumidor final, IVA 21 incluido) directamente en la base:
 * es mucho más rápido que pasar por la venta y alcanza para `autorizarComprobante`.
 */
async function crearComprobantes(
  n: number,
  opts: {
    tenant?: "A" | "B";
    sucursalId?: bigint;
    total?: number;
    fecha?: Date;
    tipoComprobante?: number;
  } = {},
): Promise<Comp[]> {
  const esB = opts.tenant === "B";
  const tenantId = esB ? F.tenantB : F.tenantId;
  const sucursalId = opts.sucursalId ?? (esB ? F.sucB : F.suc.A);
  const u = esB ? F.u.adminB : F.u.admin;
  const total = opts.total ?? 1000;
  const iva = Math.round((total - total / 1.21) * 100) / 100;

  const creados = await prisma.comprobante.createManyAndReturn({
    data: Array.from({ length: n }, () => ({
      EmpleadoId: u.empleadoId,
      UsuarioId: u.id,
      Fecha: opts.fecha ?? new Date(),
      Numero: ++numeroComprobante,
      SubTotal: total,
      Descuento: 0,
      Total: total,
      Iva21: iva,
      Iva105: 0,
      TipoComprobante: opts.tipoComprobante ?? TIPO_COMPROBANTE_VENTA.FACTURA_B,
      EstaEliminado: false,
      TenantId: tenantId,
      SucursalId: sucursalId,
    })),
    select: { Id: true },
  });
  await prisma.comprobante_Factura.createMany({
    data: creados.map((c) => ({
      Id: c.Id,
      ClienteId: esB ? F.clienteB : F.clienteId,
      Estado: ESTADO_FACTURA.CONFIRMADO,
    })),
  });
  await prisma.detalleComprobante.createMany({
    data: creados.map((c) => ({
      ComprobanteId: c.Id,
      ArticuloId: null,
      Codigo: "FISC003",
      Descripcion: "Artículo FISC-003",
      Cantidad: 1,
      Iva: 21,
      Precio: total,
      SubTotal: total,
      EstaEliminado: false,
      Costo: 0,
      TenantId: tenantId,
    })),
  });
  return creados.map((c) => ({ id: c.Id, tenantId, sucursalId }));
}

/** Una serie nueva para el escenario: PV propio en todas las sucursales de los comercios propios. */
async function nuevaSerie(): Promise<SerieArca & { cuit: string }> {
  pvActual += 1;
  await prisma.sucursal.updateMany({
    where: { Id: { in: [F.suc.A, F.suc.B, F.suc.C, F.suc.D, F.sucB] } },
    data: { PuntoVentaAfip: pvActual },
  });
  return { cuit: CUIT_A, produccion: false, pv: pvActual, tipo: CBTE_TIPO_B };
}

type Serie = Awaited<ReturnType<typeof nuevaSerie>>;

const claveDe = (s: Serie) =>
  M.serie.claveSerie({
    cuitEmisor: s.cuit,
    entornoProduccion: s.produccion,
    puntoVenta: s.pv,
    cbteTipo: s.tipo,
  });

const serieDe = (s: Serie) =>
  prisma.serieFiscal.findUnique({
    where: {
      CuitEmisor_EntornoProduccion_PuntoVenta_CbteTipo: {
        CuitEmisor: String(s.cuit),
        EntornoProduccion: s.produccion,
        PuntoVenta: s.pv,
        CbteTipo: s.tipo,
      },
    },
  });

const cantidadDeSeries = (s: { cuit: string; produccion: boolean; pv: number; tipo: number }) =>
  prisma.serieFiscal.count({
    where: { CuitEmisor: s.cuit, EntornoProduccion: s.produccion, PuntoVenta: s.pv, CbteTipo: s.tipo },
  });

const feDe = (comprobanteId: bigint) =>
  prisma.facturaElectronica.findUnique({ where: { ComprobanteId: comprobanteId } });

const intentosDe = (comprobanteId: bigint) =>
  prisma.intentoFacturaElectronica.findMany({
    where: { ComprobanteId: comprobanteId },
    orderBy: { IntentoNumero: "asc" },
  });

const eventosDe = (intentoId: bigint) =>
  prisma.eventoIntentoFiscal.findMany({ where: { IntentoId: intentoId }, orderBy: { Id: "asc" } });

/** Simula que pasó el tiempo: el lease de la serie queda vencido (sin que nadie lo haya reclamado). */
const vencerLease = (serieId: bigint) =>
  prisma.$executeRaw`UPDATE "SerieFiscal" SET "LeaseExpiraEn" = (now() AT TIME ZONE 'UTC') - interval '5 seconds' WHERE "Id" = ${serieId}`;

const vencerLeaseLote = (loteId: bigint) =>
  prisma.$executeRaw`UPDATE "LoteAutorizacionFiscal" SET "LeaseExpiraEn" = (now() AT TIME ZONE 'UTC') - interval '5 seconds' WHERE "Id" = ${loteId}`;

/** Lo que importa del estado fiscal de un comprobante y su serie, para comparar antes/después. */
async function foto(s: Serie, c: Comp) {
  const [serie, fe, intentos] = await Promise.all([serieDe(s), feDe(c.id), intentosDe(c.id)]);
  return {
    serie: serie && {
      LeaseOwner: serie.LeaseOwner,
      FenceToken: serie.FenceToken,
      Reserva: serie.ReservaActivaIntentoId,
      Ultimo: serie.UltimoCbteAutorizado,
    },
    fe: fe && {
      Id: fe.Id,
      Estado: fe.Estado,
      EstadoTecnico: fe.EstadoTecnico,
      CAE: fe.CAE,
      CbteNumero: fe.CbteNumero,
      IntentoVigenteId: fe.IntentoVigenteId,
      Resultado: fe.Resultado,
    },
    intentos: intentos.map((i) => ({
      Id: i.Id,
      TipoAccion: i.TipoAccion,
      EstadoIntento: i.EstadoIntento,
      CbteNumero: i.CbteNumero,
      Resultado: i.Resultado,
    })),
  };
}

/** Autoriza un comprobante con el servicio real (el simulador hace de ARCA). */
const emitir = (c: Comp, opciones: Parameters<typeof M.facturacion.autorizarComprobante>[3] = {}) =>
  M.facturacion.autorizarComprobante(c.id, c.tenantId, c.sucursalId, {
    procesoOrigen: "TEST",
    usuarioId: c.tenantId === F.tenantB ? F.u.adminB.id : F.u.admin.id,
    ...opciones,
  });

/** Reintenta como lo haría un operador o un lote cuando la serie está ocupada (409 reintentable). */
async function emitirConReintento(c: Comp, max = 40) {
  for (let vuelta = 1; vuelta <= max; vuelta++) {
    const r = await emitir(c);
    // OJO: con otra emision NORMAL en vuelo el servicio responde SERIE_OCUPADA (lease vigente). Un
    // SERIE_CON_RESERVA_ACTIVA es una serie aguardando verificacion y NO es reintentable: el escenario
    // "un incierto bloquea" no usa este helper.
    const reintentable =
      !r.success &&
      (r.motivo === "SERIE_OCUPADA" ||
        (r.motivo === "LEASE_PERDIDO" && r.estadoVisible !== "Por verificar"));
    if (!reintentable) return { r, vueltas: vuelta };
    await dormir(400 + Math.floor(Math.random() * 400));
  }
  throw new Error(`El comprobante ${c.id} no pudo autorizarse en ${max} intentos`);
}

/** Deja un comprobante `Por verificar` (timeout) y devuelve su intento. */
async function dejarIncierto(c: Comp, procesa: boolean) {
  ctrl.sim.alSolicitar(() => ({ tipo: "timeout", procesa }));
  const r = await emitir(c);
  ctrl.sim.alSolicitar(undefined);
  expect(r.success).toBe(false);
  expect(r.estadoVisible).toBe("Por verificar");
  expect(r.motivo).toBe("RESULTADO_INCIERTO");
  const intentos = await intentosDe(c.id);
  expect(intentos).toHaveLength(1);
  expect(intentos[0].EstadoIntento).toBe("RESULTADO_INCIERTO");
  return intentos[0];
}

const esViolacionUnica = (e: unknown) => {
  const x = e as { code?: string; message?: string };
  return x?.code === "P2002" || /23505|unique/i.test(x?.message ?? "");
};
const esViolacionCheck = (e: unknown) => {
  const x = e as { code?: string; message?: string };
  return /23514|check constraint|P2004|constraint/i.test(`${x?.code ?? ""} ${x?.message ?? ""}`);
};
async function falla(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  throw new Error("Se esperaba un error y la operación terminó bien");
}

// ---------------------------------------------------------------------------
// Alta del fixture y limpieza (sólo filas de los comercios propios)
// ---------------------------------------------------------------------------

async function purgar(tenantIds: bigint[]) {
  const T = { in: tenantIds };
  const ids = Prisma.join(tenantIds);

  // 1. Fiscal: eventos, reservas, intentos, lotes, series de los CUIT ficticios
  await prisma.eventoIntentoFiscal.deleteMany({ where: { TenantId: T } });
  await prisma.$executeRaw`
    UPDATE "SerieFiscal" SET "ReservaActivaIntentoId" = NULL
    WHERE "CuitEmisor" IN (${Prisma.join(CUITS_PROPIOS)})
       OR "Id" IN (SELECT "SerieFiscalId" FROM "IntentoFacturaElectronica" WHERE "TenantId" IN (${ids}) AND "SerieFiscalId" IS NOT NULL)`;
  await prisma.loteAutorizacionFiscalItem.deleteMany({ where: { Lote: { TenantId: T } } });
  await prisma.intentoFacturaElectronica.deleteMany({ where: { TenantId: T } });
  await prisma.loteAutorizacionFiscal.deleteMany({ where: { TenantId: T } });
  await prisma.serieFiscal.deleteMany({ where: { CuitEmisor: { in: CUITS_PROPIOS } } });

  // 2. Facturas electrónicas, ventas y cajas
  await prisma.facturaElectronicaIva.deleteMany({ where: { FacturaElectronica: { TenantId: T } } });
  await prisma.facturaElectronica.deleteMany({ where: { TenantId: T } });
  await prisma.formaPago_CtaCte.deleteMany({ where: { FormaPago: { TenantId: T } } });
  await prisma.formaPago_Tarjeta.deleteMany({ where: { FormaPago: { TenantId: T } } });
  await prisma.formaPago_Cheque.deleteMany({ where: { FormaPago: { TenantId: T } } });
  await prisma.movimiento_CuentaCorriente.deleteMany({ where: { Movimiento: { TenantId: T } } });
  await prisma.movimiento_CuentaCorrienteProveedor.deleteMany({ where: { Movimiento: { TenantId: T } } });
  await prisma.comprobante_CuentaCorriente.deleteMany({ where: { Comprobante: { TenantId: T } } });
  await prisma.formaPago.deleteMany({ where: { TenantId: T } });
  await prisma.movimiento.deleteMany({ where: { TenantId: T } });
  await prisma.detalleCaja.deleteMany({ where: { TenantId: T } });
  await prisma.gasto.deleteMany({ where: { TenantId: T } });
  await prisma.detalleComprobante.deleteMany({ where: { TenantId: T } });
  await prisma.enlaceComprobante.deleteMany({ where: { TenantId: T } });
  await prisma.comprobante_Factura.deleteMany({ where: { Comprobante: { TenantId: T } } });
  await prisma.comprobante.deleteMany({ where: { TenantId: T } });
  await prisma.caja.deleteMany({ where: { TenantId: T } });
  await prisma.notificacion.deleteMany({ where: { TenantId: T } });
  await prisma.auditoriaEmpleado.deleteMany({ where: { TenantId: T } });
}

async function asegurarUsuario(
  tenantId: bigint,
  login: string,
  authUserId: string,
  nombre: string,
  legajo: number,
  localidadId: bigint,
) {
  let usuario = await prisma.usuario.findFirst({ where: { Nombre: login } });
  if (usuario && usuario.TenantId !== tenantId) {
    throw new Error(`El usuario ${login} existe en otro comercio: no se toca`);
  }
  if (!usuario) {
    const persona = await prisma.persona.create({
      data: {
        TenantId: tenantId,
        Apellido: "FISC-003",
        Nombre: nombre,
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidadId,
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
        TenantId: tenantId,
        AuthUserId: authUserId,
      },
    });
  }
  return usuario;
}

async function asegurarCliente(tenantId: bigint, nombre: string, condIvaId: bigint, localidadId: bigint) {
  let cliente = await prisma.persona.findFirst({
    where: { TenantId: tenantId, Apellido: "FISC-003", Nombre: nombre },
  });
  if (!cliente) {
    cliente = await prisma.persona.create({
      data: {
        TenantId: tenantId,
        Apellido: "FISC-003",
        Nombre: nombre,
        Direccion: "Prueba de concurrencia",
        LocalidadId: localidadId,
        EstaEliminado: false,
      },
    });
    await prisma.persona_Cliente.create({
      data: {
        Id: cliente.Id,
        CondicionIvaId: condIvaId,
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
      },
    });
  }
  return cliente.Id;
}

async function asegurarFixture() {
  const plan = await prisma.planSaaS.findFirst({ orderBy: { Id: "asc" } });
  if (!plan) throw new Error("No hay planes SaaS en la base de prueba");
  const localidad = await prisma.localidad.findFirst({ orderBy: { Id: "asc" } });
  if (!localidad) throw new Error("No hay localidades en la base de prueba");
  const condIva = await prisma.condicionIva.findFirst({
    where: { Descripcion: { contains: "Consumidor Final", mode: "insensitive" } },
  });
  if (!condIva) throw new Error("No existe la condición de IVA Consumidor Final");
  const iva21 = await prisma.iva.findFirst({ where: { Porcentaje: 21, EstaEliminado: false } });
  if (!iva21) throw new Error("No existe el IVA 21%");

  const asegurarTenant = async (nombre: string) => {
    let tenant = await prisma.tenant.findFirst({ where: { Nombre: nombre } });
    if (!tenant) {
      tenant = await prisma.tenant.create({
        data: { Nombre: nombre, PlanId: plan.Id, EstaActivo: true, OnboardingCompleto: true, EstaEliminado: false },
      });
    }
    // Salvaguarda: este archivo jamás debe trabajar sobre otro comercio.
    expect(tenant.Nombre).toBe(nombre);
    return tenant.Id;
  };
  F.tenantId = await asegurarTenant(NOMBRE_TENANT);
  F.tenantB = await asegurarTenant(NOMBRE_TENANT_B);
  const T = F.tenantId;

  // Sucursales del comercio propio y la del comercio B
  for (const [clave, nombre, principal] of [
    ["A", "FISC-003 Sucursal A", true],
    ["B", "FISC-003 Sucursal B", false],
    ["C", "FISC-003 Sucursal C", false],
    ["D", "FISC-003 Sucursal D", false],
  ] as const) {
    const existente = await prisma.sucursal.findFirst({ where: { TenantId: T, Nombre: nombre } });
    const s =
      existente ??
      (await prisma.sucursal.create({
        data: { TenantId: T, Nombre: nombre, EsPrincipal: principal, EstaActiva: true, EstaEliminado: false },
      }));
    F.suc[clave] = s.Id;
  }
  const sucB =
    (await prisma.sucursal.findFirst({ where: { TenantId: F.tenantB, Nombre: "FISC-003 B Sucursal" } })) ??
    (await prisma.sucursal.create({
      data: { TenantId: F.tenantB, Nombre: "FISC-003 B Sucursal", EsPrincipal: true, EstaActiva: true, EstaEliminado: false },
    }));
  F.sucB = sucB.Id;

  // Roles y permisos (los permisos son del catálogo global: sólo se leen)
  const permisos = await prisma.permiso.findMany({ where: { Clave: { in: PERMISOS_CAJERO } } });
  if (permisos.length !== PERMISOS_CAJERO.length) {
    throw new Error(
      `Faltan permisos en el catálogo global: ${PERMISOS_CAJERO.filter((c) => !permisos.some((p) => p.Clave === c)).join(", ")}`,
    );
  }
  for (const [clave, descripcion, tipo] of [
    ["admin", "FISC-003 Administrador", "ADMINISTRADOR"],
    ["cajero", "FISC-003 Cajero", "EMPLEADO"],
  ] as const) {
    const existente = await prisma.perfiles.findFirst({ where: { TenantId: T, Descripcion: descripcion } });
    const p =
      existente ??
      (await prisma.perfiles.create({
        data: { TenantId: T, Descripcion: descripcion, Tipo: tipo, EstaEliminado: false },
      }));
    F.rol[clave] = p.Id;
  }
  await prisma.perfilPermiso.deleteMany({ where: { PerfilId: F.rol.cajero } });
  await prisma.perfilPermiso.createMany({
    data: permisos.map((p) => ({ PerfilId: F.rol.cajero, PermisoId: p.Id, TenantId: T })),
    skipDuplicates: true,
  });

  // Usuarios del comercio propio
  let legajo = 9100;
  for (const [clave, nombre, rol] of [
    ["admin", "Admin", "admin"],
    ["c1", "Cajero Uno", "cajero"],
    ["c2", "Cajero Dos", "cajero"],
    ["rev", "Usuario Revocable", null],
  ] as const) {
    legajo += 1;
    const usuario = await asegurarUsuario(T, `fisc003conc_${clave}`, `fisc003-conc-${clave}`, nombre, legajo, localidad.Id);
    F.u[clave] = {
      key: clave,
      id: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      authUserId: usuario.AuthUserId,
      esAdmin: clave === "admin",
      tenantId: T,
    };
    if (rol) {
      await prisma.perfilUsuario.createMany({
        data: [{ Perfil_Id: F.rol[rol], Usuario_Id: usuario.Id, TenantId: T }],
        skipDuplicates: true,
      });
    }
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
  const uB = await asegurarUsuario(F.tenantB, "fisc003conc_adminB", "fisc003-conc-adminB", "Admin B", 9200, localidad.Id);
  F.u.adminB = {
    key: "adminB",
    id: uB.Id,
    empleadoId: uB.EmpleadoId,
    authUserId: uB.AuthUserId,
    esAdmin: true,
    tenantId: F.tenantB,
  };

  // Clientes (consumidor final) y artículo
  F.clienteId = await asegurarCliente(T, "Consumidor final", condIva.Id, localidad.Id);
  F.clienteB = await asegurarCliente(F.tenantB, "Consumidor final B", condIva.Id, localidad.Id);

  const buscarOCrear = async <R extends { Id: bigint }>(buscar: () => Promise<R | null>, crear: () => Promise<R>) =>
    (await buscar()) ?? (await crear());
  const marca = await buscarOCrear(
    () => prisma.marca.findFirst({ where: { TenantId: T, Descripcion: "FISC-003 marca" } }),
    () => prisma.marca.create({ data: { TenantId: T, Descripcion: "FISC-003 marca", EstaEliminado: false } }),
  );
  const rubro = await buscarOCrear(
    () => prisma.rubro.findFirst({ where: { TenantId: T, Descripcion: "FISC-003 rubro" } }),
    () => prisma.rubro.create({ data: { TenantId: T, Descripcion: "FISC-003 rubro", EstaEliminado: false } }),
  );
  const unidad = await buscarOCrear(
    () => prisma.unidadMedida.findFirst({ where: { TenantId: T, Descripcion: "FISC-003 unidad" } }),
    () => prisma.unidadMedida.create({ data: { TenantId: T, Descripcion: "FISC-003 unidad", EstaEliminado: false } }),
  );
  const articulo = await buscarOCrear(
    () => prisma.articulo.findFirst({ where: { TenantId: T, Descripcion: "Artículo FISC-003" } }),
    () =>
      prisma.articulo.create({
        data: {
          TenantId: T,
          MarcaId: marca.Id,
          RubroId: rubro.Id,
          UnidadMedidaId: unidad.Id,
          IvaId: iva21.Id,
          Codigo: 1,
          CodigoBarra: "FISC003",
          Descripcion: "Artículo FISC-003",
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

  // Configuración del comercio propio (sin certificados reales: ARCA está simulada)
  const config = await prisma.configuracion.findFirst({ where: { TenantId: T, EstaEliminado: false } });
  if (!config) {
    await prisma.configuracion.create({
      data: {
        TenantId: T,
        RazonSocial: "FISC-003 concurrencia SRL",
        Cuit: CUIT_A,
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

const cfgArca = (cuit: string) => ({ cuit: Number(cuit), cert: "cert-ficticio", key: "key-ficticia", production: false });

/** Deja todo en el estado base antes de cada escenario. */
async function resetear() {
  const t = F.tenantId;
  // Una compuerta de un test anterior que nunca se abrió dejaría procesos colgados
  for (const g of compuertas) g.abrir();
  compuertas.length = 0;
  await Promise.allSettled(pendientes);
  pendientes.length = 0;

  ctrl.hooks = {};
  ctrl.despues = {};
  ctrl.arcaHabilitada = false;
  ctrl.sim.reiniciar();
  ctrl.cfg.set(String(F.tenantId), cfgArca(CUIT_A));
  ctrl.cfg.set(String(F.tenantB), cfgArca(CUIT_A));
  vi.mocked(M.arca.getArcaConfig)
    .mockReset()
    .mockImplementation(async (tenantId: bigint) => ctrl.cfg.get(String(tenantId)) ?? null);
  F.u.rev.esAdmin = false;

  await Promise.all([
    prisma.caja.updateMany({
      where: { TenantId: t, FechaCierre: null },
      data: { FechaCierre: new Date(), UsuarioCierreId: F.u.admin.id, MontoCierre: 0 },
    }),
    prisma.usuario.updateMany({
      where: { TenantId: { in: [t, F.tenantB] } },
      data: { EstaBloqueado: false, EstaEliminado: false },
    }),
    prisma.configuracion.updateMany({
      where: { TenantId: t },
      data: { ModalidadCajaPredeterminada: "TURNO_UNICO", PuestoCajaSeparado: false },
    }),
    // El usuario "revocable" arranca sin roles
    prisma.perfilUsuario.deleteMany({ where: { Usuario_Id: F.u.rev.id } }),
  ]);
}

// ---------------------------------------------------------------------------
// Escenarios
// ---------------------------------------------------------------------------

describe.skipIf(!ACTIVO)(
  "FISC-003 T14: concurrencia fiscal en PostgreSQL con ARCA simulado",
  { timeout: TIMEOUT },
  () => {
    beforeAll(async () => {
      if (process.env.DATABASE_URL === "postgresql://test:test@localhost:5432/test") {
        throw new Error(
          "DATABASE_URL es el valor por defecto de los tests: cargá el .env de prueba antes de correr FISC_DB_TESTS=1",
        );
      }
      ctrl.sim = new SimuladorArca();
      ({ default: prisma } = await import("@/DB/prisma"));
      M.serie = await import("@/lib/facturacion/serieFiscal");
      M.facturacion = await import("@/lib/services/facturacion.service");
      M.recuperacion = await import("@/lib/facturacion/recuperacion");
      M.lotes = await import("@/lib/facturacion/lotes");
      M.caja = await import("@/app/api/caja/route");
      M.crearVenta = await import("@/lib/ventas/crearVenta");
      M.servicios = await import("@/lib/services/comprobantes");
      M.reprocesar = await import("@/app/api/facturacion/electronica/[id]/reprocesar/route");
      M.recuperar = await import("@/app/api/facturacion/electronica/[id]/recuperar/route");
      M.verificar = await import("@/app/api/facturacion/electronica/[id]/verificar/route");
      M.intentos = await import("@/app/api/facturacion/electronica/[id]/intentos/route");
      M.handler = await import("@/lib/errors/handler");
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
          tenantId: Number(u.tenantId),
          usuarioId: Number(u.id),
          sucursalId: Number(opts?.req?.headers.get("x-sucursal-id") ?? 0),
          isSuperAdmin: false,
          isAdministrador: u.esAdmin,
          permissions: [],
        };
      }) as unknown as typeof M.auth.getAuthContext);

      const previo = await prisma.tenant.findMany({
        where: { Nombre: { in: [NOMBRE_TENANT, NOMBRE_TENANT_B] } },
        select: { Id: true },
      });
      if (previo.length > 0) await purgar(previo.map((t) => t.Id));
      await asegurarFixture();
      for (const u of Object.values(F.u)) usuarios.set(u.key, u);
      await resetear();

      const host = new URL(process.env.DATABASE_URL ?? "postgresql://?").host;
      anotar(`entorno: ${host}; comercios "${NOMBRE_TENANT}" Id=${F.tenantId} y "${NOMBRE_TENANT_B}" Id=${F.tenantB}; CUIT ficticio ${CUIT_A}`);
    }, TIMEOUT);

    afterAll(async () => {
      if (prisma && F.tenantId && process.env.FISC_DB_CONSERVAR !== "1") {
        for (const g of compuertas) g.abrir();
        await Promise.allSettled(pendientes);
        await resetear();
        await purgar([F.tenantId, F.tenantB]);
      }
      anotar("fin de la corrida");
    }, TIMEOUT);

    beforeEach(async () => {
      await resetear();
    }, TIMEOUT);

    afterEach(async () => {
      for (const g of compuertas) g.abrir();
      await Promise.allSettled(pendientes);
    }, TIMEOUT);

    // -----------------------------------------------------------------------
    describe("0. Entorno de prueba", () => {
      it("la migración está aplicada, los índices parciales y CHECK existen, los comercios son propios y ARCA es el simulador", async () => {
        const mig = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`
          SELECT migration_name, finished_at FROM "_prisma_migrations"
          WHERE migration_name = '20261211120000_fisc003_serie_fiscal'`;
        expect(mig).toHaveLength(1);
        expect(mig[0].finished_at).not.toBeNull();

        const indices = await prisma.$queryRaw<{ indexname: string }[]>`
          SELECT indexname FROM pg_indexes
          WHERE indexname IN (
            'IntentoFacturaElectronica_dueno_vivo_key',
            'FacturaElectronica_autorizada_identidad_key',
            'FacturaElectronica_autorizada_historica_key')`;
        expect(indices).toHaveLength(3);
        const checks = await prisma.$queryRaw<{ conname: string }[]>`
          SELECT conname FROM pg_constraint
          WHERE conname IN (
            'FacturaElectronica_autorizada_numero_check',
            'FacturaElectronica_identidad_completa_check',
            'IntentoFacturaElectronica_dueno_vivo_identidad_check')`;
        expect(checks).toHaveLength(3);

        // Los comercios y usuarios del fixture son los propios
        for (const [id, nombre] of [
          [F.tenantId, NOMBRE_TENANT],
          [F.tenantB, NOMBRE_TENANT_B],
        ] as const) {
          const tenant = await prisma.tenant.findUniqueOrThrow({ where: { Id: id } });
          expect(tenant.Nombre).toBe(nombre);
        }
        const ajenos = await prisma.usuario.count({
          where: {
            Id: { in: Object.values(F.u).map((u) => u.id) },
            TenantId: { notIn: [F.tenantId, F.tenantB] },
          },
        });
        expect(ajenos).toBe(0);

        // Ningún OTRO comercio usa los CUIT ficticios: las series de esta prueba son sólo nuestras
        const otros = await prisma.configuracion.count({
          where: { Cuit: { in: CUITS_PROPIOS }, TenantId: { notIn: [F.tenantId, F.tenantB] } },
        });
        expect(otros).toBe(0);
        const seriesAjenas = await prisma.serieFiscal.count({ where: { CuitEmisor: { in: CUITS_PROPIOS } } });
        expect(seriesAjenas).toBe(0);

        // ARCA es el simulador: la fábrica del cliente está mockeada y devuelve un cliente del simulador
        const wsfe = await import("@/lib/services/wsfev1.client");
        expect(vi.isMockFunction(wsfe.crearClienteWsfe)).toBe(true);
        const s = await nuevaSerie();
        const cliente = wsfe.crearClienteWsfe(cfgArca(CUIT_A));
        expect(await cliente.ultimoAutorizado(s.pv, s.tipo)).toBe(0);
        expect(ctrl.sim.llamadas).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    describe("1. Coordinador de series: SQL crudo contra PostgreSQL real", () => {
      it("varios adquirirLease simultáneos sobre una serie nueva: uno solo gana (FenceToken 1) y nunca se duplica la fila", async () => {
        const s = await nuevaSerie();
        const clave = claveDe(s);
        const owners = Array.from({ length: 6 }, () => M.serie.generarOwnerLease());

        const t0 = Date.now();
        const res = await Promise.allSettled(owners.map((o) => M.serie.adquirirLease(prisma, clave, o)));
        anotar(`1a adquirirLease x6 sobre serie nueva: ${Date.now() - t0} ms; ganadores=${res.filter((r) => r.status === "fulfilled").length}`);

        const ganadores = res.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof M.serie.adquirirLease>>> => r.status === "fulfilled");
        expect(ganadores).toHaveLength(1);
        expect(ganadores[0].value.fence).toBe(BigInt(1));
        // Los demás: serie ocupada (409 reintentable) o, a lo sumo, un lock_timeout que `handleError` traduce a 409
        for (const r of res.filter((x) => x.status === "rejected")) {
          const razon = (r as PromiseRejectedResult).reason;
          const ocupada = razon instanceof M.serie.SerieOcupadaError;
          const lockTimeout = /55P03|lock timeout|lock_timeout/i.test(String(razon?.message ?? razon));
          expect(ocupada || lockTimeout, String(razon?.message ?? razon)).toBe(true);
        }
        expect(await cantidadDeSeries(s)).toBe(1);
        const fila = await serieDe(s);
        expect(fila?.FenceToken).toBe(BigInt(1));
        expect(fila?.LeaseOwner).toBe(owners[res.findIndex((r) => r.status === "fulfilled")]);
        expect(fila?.CuitEmisor).toBe(CUIT_A); // sin TenantId: la serie es del CUIT, no del comercio
      });

      it("lease vigente = 409; vencido lo reclama otro con FenceToken + 1; el viejo no puede renovar, soltar ni reservar; renovar extiende", async () => {
        const s = await nuevaSerie();
        const clave = claveDe(s);
        const [c1] = await crearComprobantes(1);
        const o1 = M.serie.generarOwnerLease();
        const o2 = M.serie.generarOwnerLease();

        const l1 = await M.serie.adquirirLease(prisma, clave, o1);
        expect(l1.fence).toBe(BigInt(1));
        await expect(M.serie.adquirirLease(prisma, clave, o2)).rejects.toBeInstanceOf(M.serie.SerieOcupadaError);

        // Renovar (dueño vigente) extiende el vencimiento
        const antes = (await serieDe(s))!.LeaseExpiraEn!.getTime();
        await M.serie.renovarLease(prisma, { serieId: l1.serieId, owner: o1, fence: l1.fence, ttlMs: 180_000 });
        const despues = (await serieDe(s))!.LeaseExpiraEn!.getTime();
        expect(despues).toBeGreaterThan(antes + 60_000);

        // Pasa el tiempo: otro reclama con FenceToken + 1
        await vencerLease(l1.serieId);
        const l2 = await M.serie.adquirirLease(prisma, clave, o2);
        expect(l2.fence).toBe(BigInt(2));
        expect(l2.serieId).toBe(l1.serieId);

        // El dueño viejo ya no puede nada, y no toca lo del nuevo
        await expect(
          M.serie.renovarLease(prisma, { serieId: l1.serieId, owner: o1, fence: l1.fence }),
        ).rejects.toBeInstanceOf(M.serie.LeasePerdidoError);
        expect(await M.serie.liberarLease(prisma, { serieId: l1.serieId, owner: o1, fence: l1.fence })).toBe(false);
        await expect(
          M.serie.reservarNumero(prisma, {
            serieId: l1.serieId,
            owner: o1,
            fence: l1.fence,
            comprobanteId: c1.id,
            tenantId: c1.tenantId,
            sucursalId: c1.sucursalId,
            numero: 1,
            identidad: { cuitEmisor: s.cuit, entornoProduccion: false, puntoVenta: s.pv, cbteTipo: s.tipo, cbteFch: hoyArca() },
            payloadNormalizado: voucherDePrueba({ pv: s.pv, numero: 1, cbteFch: hoyArca() }),
            tipoAccion: "SOLICITUD_INICIAL",
            procesoOrigen: "TEST",
          }),
        ).rejects.toBeInstanceOf(M.serie.LeasePerdidoError);
        const fila = await serieDe(s);
        expect(fila).toMatchObject({ LeaseOwner: o2, FenceToken: BigInt(2), ReservaActivaIntentoId: null });
        expect(await intentosDe(c1.id)).toHaveLength(0);
        expect(await feDe(c1.id)).toBeNull();

        // El dueño vigente sí libera
        expect(await M.serie.liberarLease(prisma, { serieId: l2.serieId, owner: o2, fence: l2.fence })).toBe(true);
        const libre = await serieDe(s);
        expect(libre?.LeaseOwner).toBeNull();
        expect(libre?.LeaseExpiraEn).toBeNull();
      });

      it("una reserva durable bloquea la serie aunque el lease haya vencido (sólo la toma Recuperar de ese mismo intento)", async () => {
        const s = await nuevaSerie();
        const clave = claveDe(s);
        const [c1, c2] = await crearComprobantes(2);
        const oA = M.serie.generarOwnerLease();

        const lA = await M.serie.adquirirLease(prisma, clave, oA);
        const reserva = await M.serie.reservarNumero(prisma, {
          serieId: lA.serieId,
          owner: oA,
          fence: lA.fence,
          comprobanteId: c1.id,
          tenantId: c1.tenantId,
          sucursalId: c1.sucursalId,
          numero: 1,
          identidad: { cuitEmisor: s.cuit, entornoProduccion: false, puntoVenta: s.pv, cbteTipo: s.tipo, cbteFch: hoyArca() },
          payloadNormalizado: voucherDePrueba({ pv: s.pv, numero: 1, cbteFch: hoyArca() }),
          tipoAccion: "SOLICITUD_INICIAL",
          procesoOrigen: "TEST",
        });
        const fila = await serieDe(s);
        expect(fila?.ReservaActivaIntentoId).toBe(reserva.intentoId);
        const intento = (await intentosDe(c1.id))[0];
        expect(intento).toMatchObject({ EstadoIntento: "SOLICITANDO", CbteNumero: 1, FenceTokenUsado: lA.fence, CuitEmisor: CUIT_A });
        expect(intento.PayloadNormalizado).toMatchObject({ CbteDesde: 1, CbteHasta: 1, ImpTotal: 1000 });
        expect(JSON.stringify(intento.PayloadNormalizado)).not.toMatch(/cert|key|token|sign/i);

        // Venció el lease, pero la reserva sigue: nadie más obtiene un lease normal
        await vencerLease(lA.serieId);
        await expect(M.serie.adquirirLease(prisma, clave, M.serie.generarOwnerLease())).rejects.toBeInstanceOf(
          M.serie.SerieConReservaActivaError,
        );
        // Otro intento de un tercer owner con la reserva de OTRO intento tampoco pasa
        await expect(
          M.serie.adquirirLease(prisma, clave, M.serie.generarOwnerLease(), { recuperarIntentoId: reserva.intentoId + BigInt(999999) }),
        ).rejects.toBeInstanceOf(M.serie.SerieConReservaActivaError);
        // El mismo intento sí puede (es lo que hace Recuperar)
        const lR = await M.serie.adquirirLease(prisma, clave, M.serie.generarOwnerLease(), { recuperarIntentoId: reserva.intentoId });
        expect(lR.fence).toBe(BigInt(2));
        expect(await foto(s, c2)).toMatchObject({ fe: null, intentos: [] });
      });
    });

    // -----------------------------------------------------------------------
    describe("2. Los 12 escenarios de §12 de la spec", () => {
      // --- Esc. 1 ----------------------------------------------------------
      it("esc. 1: proceso suspendido antes de la Fase 3B que reanuda con el lease vencido: no escribe, no llama a ARCA y no toca el lease del otro", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);

        // A: lease + FECompUltimoAutorizado, y queda suspendido justo antes de reservar (Fase 3B)
        const suspendido = nuevaCompuerta();
        ctrl.hooks.reservarNumero = async (args) => {
          if ((args[0] as { comprobanteId: bigint }).comprobanteId === cA.id) await suspendido.pasar();
        };
        const pA = rastrear(emitir(cA));
        await alcanzar(suspendido);
        const serieA = (await serieDe(s))!;
        const fenceA = serieA.FenceToken;
        expect(serieA.LeaseOwner).not.toBeNull();

        // Expira el lease de A; B toma el lease con FenceToken + 1 y queda "en vuelo" contra ARCA
        await vencerLease(serieA.Id);
        const enVuelo = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: enVuelo }));
        const pB = rastrear(emitir(cB));
        await alcanzar(enVuelo);
        const serieB = (await serieDe(s))!;
        expect(serieB.FenceToken).toBe(fenceA + BigInt(1));
        const ownerB = serieB.LeaseOwner;
        expect(ownerB).not.toBeNull();
        expect(ownerB).not.toBe(serieA.LeaseOwner);

        // A despierta: la escritura condicional con FenceToken viejo da 0 filas y A aborta
        suspendido.abrir();
        const rA = await pA;
        expect(rA).toMatchObject({ success: false, motivo: "LEASE_PERDIDO" });
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(1); // sólo la de B: A nunca invocó FECAESolicitar
        expect(await intentosDe(cA.id)).toHaveLength(0);
        expect(await feDe(cA.id)).toBeNull();
        // El lease de B quedó intacto (A no lo tocó ni al abortar)
        const trasA = (await serieDe(s))!;
        expect(trasA.LeaseOwner).toBe(ownerB);
        expect(trasA.FenceToken).toBe(serieB.FenceToken);
        expect(trasA.ReservaActivaIntentoId).toBe((await intentosDe(cB.id))[0].Id);

        // B termina bien con el número 1
        enVuelo.abrir();
        const rB = await pB;
        expect(rB).toMatchObject({ success: true, cbteNumero: 1, estadoVisible: "Sí" });
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(await serieDe(s)).toMatchObject({ LeaseOwner: null, ReservaActivaIntentoId: null, UltimoCbteAutorizado: 1 });
      });

      // --- Esc. 2 ----------------------------------------------------------
      it("esc. 2: suspendido DESPUÉS de la reserva durable y ANTES de SOAP: el número no se reasigna aunque ARCA diga que no existe, A no envía y su respuesta tardía no muta nada", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);

        // A: reserva durable confirmada; se suspende antes de la última verificación local del fence y del SOAP
        const suspendido = nuevaCompuerta();
        let paramsA: { serieId: bigint; owner: string; fence: bigint } | null = null;
        ctrl.hooks.renovarLease = async (args) => {
          paramsA = args[0] as { serieId: bigint; owner: string; fence: bigint };
          await suspendido.pasar();
        };
        const pA = rastrear(emitir(cA));
        await alcanzar(suspendido);
        const intentoA = (await intentosDe(cA.id))[0];
        expect(intentoA).toMatchObject({ EstadoIntento: "SOLICITANDO", CbteNumero: 1 });
        const serie0 = (await serieDe(s))!;
        expect(serie0.ReservaActivaIntentoId).toBe(intentoA.Id);
        const fenceA = serie0.FenceToken;

        // Vence el lease de A. Otro comprobante pide número: la reserva lo frena (ARCA aún no ve el 1)
        await vencerLease(serie0.Id);
        expect((await ctrl.sim.clientePara(cfgArca(CUIT_A)).consultar(s.pv, s.tipo, 1)).existe).toBe(false);
        const rB = await emitir(cB);
        expect(rB).toMatchObject({ success: false, motivo: "SERIE_CON_RESERVA_ACTIVA" });
        expect(await feDe(cB.id)).toBeNull();
        expect(await intentosDe(cB.id)).toHaveLength(0);
        expect(await serieDe(s)).toMatchObject({ ReservaActivaIntentoId: intentoA.Id, FenceToken: fenceA });

        // "Proceso B" toma el FenceToken siguiente (es lo que hace Recuperar sobre ese mismo intento)
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "SIGUE_INCIERTO", estadoObservado: "NO_FIGURA" });
        const tras = (await serieDe(s))!;
        expect(tras.FenceToken).toBe(fenceA + BigInt(1));
        expect(tras.ReservaActivaIntentoId).toBe(intentoA.Id); // "no figura" NO libera la reserva

        // A despierta: su última comprobación local detecta que perdió el fence y NO inicia SOAP
        suspendido.abrir();
        const resA = await pA;
        expect(resA).toMatchObject({ success: false, motivo: "LEASE_PERDIDO", estadoVisible: "Por verificar" });
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(0);

        // Si A hubiese entrado a SOAP igual (ventana no atómica), su respuesta tardía con el token viejo no muta nada
        const antes = await foto(s, cA);
        const tardia = await M.serie.consolidar(prisma, {
          serieId: paramsA!.serieId,
          owner: paramsA!.owner,
          fence: paramsA!.fence,
          intentoId: intentoA.Id,
          resultado: {
            tipo: "AUTORIZADO",
            cae: "70999999999991",
            caeFchVto: "20270101",
            fechaAutorizacionArca: new Date(),
            respuesta: { CAE: "70999999999991" },
          },
        });
        expect(tardia.tardia).toBe(true);
        expect(await foto(s, cA)).toEqual(antes);
        const eventos = (await eventosDe(intentoA.Id)).filter((e) => e.Tipo === "RESPUESTA_TARDIA");
        expect(eventos).toHaveLength(1);
        expect(eventos[0].FenceTokenUsado).toBe(fenceA);
        expect((await feDe(cA.id))?.CAE).toBeNull();
        // Y el número 1 sigue siendo de A: nadie más lo tiene
        expect(await prisma.intentoFacturaElectronica.count({ where: { CuitEmisor: CUIT_A, PuntoVenta: s.pv, CbteNumero: 1, EstadoIntento: { in: ["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"] } } })).toBe(1);
      });

      // --- Esc. 3 ----------------------------------------------------------
      it("esc. 3: respuesta tardía de ARCA con CAE después de cambiar el owner: A no libera el lease ni pisa la serie, queda como evidencia y se consolida con Recuperar", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);

        // A envía y ARCA lo autoriza, pero la respuesta queda retenida (en vuelo)
        const respuestaRetenida = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: respuestaRetenida }));
        const pA = rastrear(emitir(cA));
        await alcanzar(respuestaRetenida);
        const intentoA = (await intentosDe(cA.id))[0];
        const fenceA = (await serieDe(s))!.FenceToken;
        expect(ctrl.sim.emisionesDe(s)).toHaveLength(1); // ARCA ya emitió el 1
        const caeArca = ctrl.sim.emisionesDe(s)[0].cae;

        // Expira el lease de A; B (Recuperar) toma FenceToken + 1 y todavía no ve el comprobante
        await vencerLease((await serieDe(s))!.Id);
        ctrl.sim.alConsultar(() => ({ tipo: "inexistente" }));
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec.accion).toBe("SIGUE_INCIERTO");
        // Otro comprobante no recibe número: 501 conserva la reserva
        expect(await emitir(cB)).toMatchObject({ success: false, motivo: "SERIE_CON_RESERVA_ACTIVA" });
        const serieB = (await serieDe(s))!;
        expect(serieB.FenceToken).toBe(fenceA + BigInt(1));
        expect(serieB.ReservaActivaIntentoId).toBe(intentoA.Id);

        // Llega la respuesta tardía de A con CAE
        respuestaRetenida.abrir();
        const rA = await pA;
        expect(rA).toMatchObject({ success: false, motivo: "RESPUESTA_TARDIA", estadoVisible: "Por verificar" });
        const trasA = (await serieDe(s))!;
        expect(trasA.FenceToken).toBe(serieB.FenceToken); // A no tocó la serie
        expect(trasA.LeaseOwner).toBeNull();
        expect(trasA.ReservaActivaIntentoId).toBe(intentoA.Id); // no liberó la reserva
        expect(trasA.UltimoCbteAutorizado).toBeNull();
        expect(await feDe(cA.id)).toMatchObject({ Estado: "PENDIENTE", CAE: null });
        const tardias = (await eventosDe(intentoA.Id)).filter((e) => e.Tipo === "RESPUESTA_TARDIA");
        expect(tardias).toHaveLength(1);
        expect(tardias[0].FenceTokenUsado).toBe(fenceA);
        expect(tardias[0].Evidencia).toMatchObject({ cae: caeArca, tipoResultado: "AUTORIZADO" });

        // Consolidación segura posterior: ahora ARCA lo muestra y coincide
        ctrl.sim.alConsultar(undefined);
        const rec2 = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec2).toMatchObject({ accion: "CONSOLIDADO", success: true, cae: caeArca });
        expect(await foto(s, cA)).toMatchObject({
          fe: { Estado: "AUTORIZADO", CAE: caeArca, CbteNumero: 1 },
          serie: { Reserva: null, Ultimo: 1, LeaseOwner: null },
        });
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
      });

      it("esc. 3 (variante): si Recuperar ya consolidó el CAE, la respuesta tardía de A no lo pisa ni toca la serie", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const respuestaRetenida = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: respuestaRetenida }));
        const pA = rastrear(emitir(cA));
        await alcanzar(respuestaRetenida);
        const intentoA = (await intentosDe(cA.id))[0];
        const caeArca = ctrl.sim.emisionesDe(s)[0].cae;

        await vencerLease((await serieDe(s))!.Id);
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "CONSOLIDADO", cae: caeArca });
        const consolidada = await foto(s, cA);
        const fe = (await feDe(cA.id))!;

        respuestaRetenida.abrir();
        const rA = await pA;
        expect(rA.success).toBe(false); // A ya no es el dueño: no consolida
        expect(rA.motivo).toBe("RESPUESTA_TARDIA");
        const despues = await foto(s, cA);
        expect(despues).toEqual(consolidada);
        const feDespues = (await feDe(cA.id))!;
        expect(feDespues.CAE).toBe(caeArca);
        expect(feDespues.FechaAutorizacionArca?.getTime()).toBe(fe.FechaAutorizacionArca?.getTime());
        expect((await eventosDe(intentoA.Id)).filter((e) => e.Tipo === "RESPUESTA_TARDIA")).toHaveLength(1);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(1);
      });

      // --- Esc. 4 ----------------------------------------------------------
      it("esc. 4: solicitud potencialmente activa: aunque FECompConsultar diga inexistente y el último sea 119, no se libera la reserva ni se reasigna el 120", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);
        ctrl.sim.sembrar(s, 119);

        const intento = await dejarIncierto(cA, false);
        expect(intento.CbteNumero).toBe(120);
        expect((await feDe(cA.id))?.CbteNumero).toBe(120);
        const antes = await foto(s, cA);
        expect(antes.serie?.Reserva).toBe(intento.Id);

        // Verificar: sólo lectura (no cambia estado, sólo agrega un evento)
        const ver = await M.recuperacion.verificarEnArca(cA.id, cA.tenantId, F.u.admin.id);
        expect(ver).toMatchObject({ estadoObservado: "NO_FIGURA", ultimoAutorizado: 119, estadoVisible: "Por verificar" });
        expect(await foto(s, cA)).toEqual(antes);
        // Recuperar: "no figura" tampoco libera
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "SIGUE_INCIERTO", estadoObservado: "NO_FIGURA", ultimoAutorizado: 119 });
        const trasRec = await foto(s, cA);
        expect(trasRec.serie).toMatchObject({ Reserva: intento.Id, Ultimo: null, LeaseOwner: null });
        expect(trasRec.fe).toMatchObject({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CbteNumero: 120 });
        expect(trasRec.intentos.find((i) => i.Id === intento.Id)?.EstadoIntento).toBe("RESULTADO_INCIERTO");

        // Otra factura no puede tomar el 120
        const rB = await emitir(cB);
        expect(rB).toMatchObject({ success: false, motivo: "SERIE_CON_RESERVA_ACTIVA" });
        expect(await feDe(cB.id)).toBeNull();
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(1);
        // (Verificar/Recuperar dejan registros ERROR_PREVALIDACION con el número; sólo los intentos VIVOS ocupan el número)
        expect(await prisma.intentoFacturaElectronica.count({ where: { CuitEmisor: CUIT_A, PuntoVenta: s.pv, CbteNumero: 120, EstadoIntento: { in: ["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"] } } })).toBe(1);
      });

      // --- Esc. 5 ----------------------------------------------------------
      it("esc. 5: Verificar corre en paralelo con Recuperar: Verificar sólo lee y Recuperar aplica una sola transición atómica", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const intento = await dejarIncierto(cA, true); // ARCA sí lo autorizó, el cliente venció
        const caeArca = ctrl.sim.emisionesDe(s)[0].cae;

        // Sola, una verificación no cambia nada del comprobante ni de la serie
        const antesSola = await foto(s, cA);
        const sola = await M.recuperacion.verificarEnArca(cA.id, cA.tenantId, F.u.admin.id);
        expect(sola.estadoObservado).toBe("AUTORIZADO_EN_ARCA_COINCIDE");
        expect(await foto(s, cA)).toEqual(antesSola);
        const fenceAntes = antesSola.serie!.FenceToken;

        // Ahora las dos a la vez, con la consulta lenta para que se solapen
        ctrl.sim.alConsultar(() => ({ tipo: "normal", demoraMs: 900 }));
        const t0 = Date.now();
        const [ver, rec] = await Promise.all([
          M.recuperacion.verificarEnArca(cA.id, cA.tenantId, F.u.admin.id),
          M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id),
        ]);
        anotar(`5 verificar + recuperar en paralelo: ${Date.now() - t0} ms`);
        expect(ver.estadoObservado).toBe("AUTORIZADO_EN_ARCA_COINCIDE");
        expect(rec).toMatchObject({ accion: "CONSOLIDADO", success: true, cae: caeArca });

        const final = await foto(s, cA);
        expect(final.fe).toMatchObject({ Estado: "AUTORIZADO", CAE: caeArca, CbteNumero: 1 });
        expect(final.serie).toMatchObject({ Reserva: null, LeaseOwner: null, Ultimo: 1 });
        // Una sola transición: exactamente un claim del lease (FenceToken + 1) y ninguna respuesta tardía
        expect(final.serie!.FenceToken).toBe(fenceAntes + BigInt(1));
        expect((await eventosDe(intento.Id)).filter((e) => e.Tipo === "RESPUESTA_TARDIA")).toHaveLength(0);
        expect((await intentosDe(cA.id)).filter((i) => i.EstadoIntento === "AUTORIZADO")).toHaveLength(1);
        expect(await prisma.facturaElectronica.count({ where: { ComprobanteId: cA.id } })).toBe(1);
      });

      it("esc. 5 (variante): dos Recuperar simultáneos del mismo comprobante: se consolida una sola vez y no queda ningún lease colgado", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        await dejarIncierto(cA, true);
        const caeArca = ctrl.sim.emisionesDe(s)[0].cae;
        ctrl.sim.alConsultar(() => ({ tipo: "normal", demoraMs: 500 }));

        const res = await Promise.allSettled([
          M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id),
          M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id),
        ]);
        const ok = res.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof M.recuperacion.recuperarAutorizacion>>> => r.status === "fulfilled");
        const consolidados = ok.filter((r) => r.value.accion === "CONSOLIDADO");
        expect(consolidados).toHaveLength(1);
        for (const r of res.filter((x) => x.status === "rejected")) {
          // El segundo, si llega mientras el primero tiene la serie: 409 reintentable
          expect((r as PromiseRejectedResult).reason).toBeInstanceOf(M.serie.SerieOcupadaError);
        }
        const final = await foto(s, cA);
        expect(final.fe).toMatchObject({ Estado: "AUTORIZADO", CAE: caeArca });
        expect(final.serie).toMatchObject({ LeaseOwner: null, Reserva: null, Ultimo: 1 });
      });

      // El segundo Recuperar toma el lease cuando el primero ya consolidó (la reserva ya no existe): su
      // consolidación es "tardía" pero el lease sigue siendo suyo, así que lo tiene que soltar.
      it("esc. 5 (variante): Recuperar repetido después de consolidar no deja el lease colgado ni un evento tardío espurio", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        await dejarIncierto(cA, true);

        // El segundo Recuperar pasa la lectura inicial (todavía "incierto") pero toma el lease recién
        // cuando el primero ya consolidó.
        const primeroTermino = nuevaCompuerta();
        let llamadas = 0;
        ctrl.hooks.adquirirLease = async () => {
          llamadas += 1;
          if (llamadas === 2) await primeroTermino.pasar();
        };
        ctrl.despues.consolidar = () => primeroTermino.abrir();

        const [r1, r2] = await Promise.all([
          M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id),
          M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id),
        ]);
        anotar(`5c doble Recuperar: ${r1.accion} / ${r2.accion}`);
        expect([r1.accion, r2.accion].filter((a) => a === "CONSOLIDADO")).toHaveLength(1);
        const serie = (await serieDe(s))!;
        expect(serie.ReservaActivaIntentoId).toBeNull();
        // La serie no debe quedar tomada por un lease sin dueño real: el siguiente comprobante tiene que poder emitir
        expect(serie.LeaseOwner, "el lease de la serie quedó tomado después de un Recuperar sin efecto").toBeNull();
        // El segundo se informa como ya autorizado y no deja RESPUESTA_TARDIA: el intento ya estaba consolidado
        expect([r1.accion, r2.accion].filter((a) => a === "YA_AUTORIZADO")).toHaveLength(1);
        const intentoOriginal = (await intentosDe(cA.id)).find((i) => i.EstadoIntento === "AUTORIZADO")!;
        expect((await eventosDe(intentoOriginal.Id)).filter((e) => e.Tipo === "RESPUESTA_TARDIA")).toHaveLength(0);
      });

      // --- Esc. 6 ----------------------------------------------------------
      it("esc. 6: cambia el punto de venta y el CUIT de la configuración con la solicitud en vuelo: la consolidación usa la identidad congelada", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const pvNuevo = s.pv + 500;

        const enVuelo = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: enVuelo }));
        const pA = rastrear(emitir(cA));
        await alcanzar(enVuelo);

        // Un administrador cambia el PV de la sucursal y el CUIT de la configuración durante el vuelo
        await prisma.sucursal.updateMany({ where: { Id: { in: [F.suc.A] } }, data: { PuntoVentaAfip: pvNuevo } });
        ctrl.cfg.set(String(F.tenantId), cfgArca(CUIT_X));
        enVuelo.abrir();

        const r = await pA;
        expect(r).toMatchObject({ success: true, cbteNumero: 1 });
        const fe = (await feDe(cA.id))!;
        expect(fe).toMatchObject({ PuntoVenta: s.pv, CuitEmisor: CUIT_A, EntornoProduccion: false, Estado: "AUTORIZADO" });
        const intento = (await intentosDe(cA.id))[0];
        expect(intento).toMatchObject({ PuntoVenta: s.pv, CuitEmisor: CUIT_A, EstadoIntento: "AUTORIZADO" });
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 1, ReservaActivaIntentoId: null });
        // No se creó ninguna serie con el PV ni con el CUIT nuevos
        expect(await prisma.serieFiscal.count({ where: { OR: [{ PuntoVenta: pvNuevo }, { CuitEmisor: CUIT_X }] } })).toBe(0);
        expect(ctrl.sim.solicitudesDe().every((l) => l.serie.pv === s.pv && String(l.serie.cuit) === CUIT_A)).toBe(true);
      });

      it("esc. 6 (recuperación): tras cambiar PV y CUIT, Recuperar consulta con el PV/número originales y no con las credenciales de otro CUIT", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        await dejarIncierto(cA, true);
        const pvNuevo = s.pv + 500;
        await prisma.sucursal.updateMany({ where: { Id: F.suc.A }, data: { PuntoVentaAfip: pvNuevo } });

        // CUIT distinto: no se consulta con esas credenciales (consultarían otra serie) y no es INCONSISTENTE
        ctrl.cfg.set(String(F.tenantId), cfgArca(CUIT_X));
        const consultasAntes = ctrl.sim.consultasDe().length;
        const sinCreds = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(sinCreds).toMatchObject({ accion: "ERROR_CONSULTA", estadoVisible: "Por verificar" });
        expect(ctrl.sim.consultasDe()).toHaveLength(consultasAntes);
        expect((await intentosDe(cA.id)).find((i) => i.TipoAccion === "SOLICITUD_INICIAL")?.EstadoIntento).toBe("RESULTADO_INCIERTO");

        // Se restaura el CUIT pero el PV de la sucursal sigue cambiado: igual se consulta el PV congelado
        ctrl.cfg.set(String(F.tenantId), cfgArca(CUIT_A));
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "CONSOLIDADO", success: true });
        const consultas = ctrl.sim.consultasDe();
        expect(consultas.length).toBeGreaterThan(0);
        expect(consultas.every((c) => c.serie.pv === s.pv && c.numero === 1)).toBe(true);
        expect((await feDe(cA.id))?.PuntoVenta).toBe(s.pv);
      });

      // --- Esc. 7 ----------------------------------------------------------
      it("esc. 7 (FIS-D08): dos comercios con el mismo CUIT, homologación, PV y tipo emiten a la vez: una serie, números distintos, sin choques ni borrados", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const [cB] = await crearComprobantes(1, { tenant: "B" });
        ctrl.sim.demoraBaseMs = 700; // para que las dos emisiones realmente se pisen

        const t0 = Date.now();
        const [x, y] = await Promise.all([emitirConReintento(cA), emitirConReintento(cB)]);
        anotar(`7 dos comercios, misma serie: ${Date.now() - t0} ms; vueltas A=${x.vueltas} B=${y.vueltas}`);

        expect(x.r.success).toBe(true);
        expect(y.r.success).toBe(true);
        expect(await cantidadDeSeries(s)).toBe(1); // una sola SerieFiscal, sin TenantId
        const feA = (await feDe(cA.id))!;
        const feB = (await feDe(cB.id))!;
        expect(feA.TenantId).toBe(F.tenantId);
        expect(feB.TenantId).toBe(F.tenantB);
        expect([feA.CbteNumero, feB.CbteNumero].sort()).toEqual([1, 2]);
        expect(feA.CuitEmisor).toBe(CUIT_A);
        expect(feB.CuitEmisor).toBe(CUIT_A);
        // ARCA nunca vio un número repetido ni rechazó por numeración
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(ctrl.sim.emisionesDe(s).map((e) => e.numero).sort()).toEqual([1, 2]);
        // Nadie borró la evidencia del otro
        expect(await intentosDe(cA.id)).toHaveLength(1);
        expect(await intentosDe(cB.id)).toHaveLength(1);
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 2, ReservaActivaIntentoId: null, LeaseOwner: null });
      });

      // --- Esc. 8 ----------------------------------------------------------
      it("esc. 8: emisión externa en el mismo número con otro payload: Recuperar compara todo, marca INCONSISTENTE y no asigna el CAE externo", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        ctrl.sim.sembrar(s, 124);
        const intento = await dejarIncierto(cA, false);
        expect(intento.CbteNumero).toBe(125);

        // Alguien emitió a mano el 125 para otro cliente y por otro importe
        const externa = voucherDePrueba({ pv: s.pv, numero: 125, cbteFch: hoyArca(), total: 10000 });
        externa.DocTipo = 80;
        externa.DocNro = 20111111112;
        const emision = ctrl.sim.emisionExterna(s, externa);

        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "INCONSISTENTE", success: false, estadoVisible: "Inconsistente", estadoObservado: "DISTINTO_EN_ARCA" });
        const detalle = rec.detalle!;
        expect(detalle.veredicto).toBe("DISTINTO");
        for (const campo of ["ImpTotal", "ImpNeto", "ImpIVA", "DocTipo", "DocNro", "Iva"]) {
          expect(detalle.diferencias, campo).toContain(campo);
        }
        const porCampo = Object.fromEntries(detalle.campos.map((c) => [c.campo, c]));
        // Compara el rango CbteDesde/CbteHasta con el número reservado
        expect(porCampo.CbteDesde).toMatchObject({ resultado: "IGUAL", enviado: 125, devuelto: 125 });
        expect(porCampo.CbteHasta).toMatchObject({ resultado: "IGUAL", enviado: 125, devuelto: 125 });
        // CondicionIVAReceptorId: no lo devuelve FECompConsultar, así que no se exige ni se fabrica la comparación
        expect(porCampo.CondicionIVAReceptorId).toMatchObject({ comparable: false, devuelto: null });
        expect(detalle.diferencias).not.toContain("CondicionIVAReceptorId");

        // Estado: bloqueado para supervisión, sin CAE ajeno y con la serie protegida
        const final = await foto(s, cA);
        expect(final.fe).toMatchObject({ EstadoTecnico: "INCONSISTENTE", Estado: "PENDIENTE", CAE: null, CbteNumero: 125 });
        expect(final.intentos.find((i) => i.Id === intento.Id)?.EstadoIntento).toBe("INCONSISTENTE");
        expect(final.serie).toMatchObject({ Reserva: intento.Id, LeaseOwner: null });
        expect((await feDe(cA.id))?.CAE).not.toBe(emision.cae);
        // Otra factura sigue sin poder emitir y un nuevo Recuperar no lo resuelve solo
        const [cB] = await crearComprobantes(1);
        expect(await emitir(cB)).toMatchObject({ success: false, motivo: "SERIE_CON_RESERVA_ACTIVA" });
        await expect(M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id)).rejects.toMatchObject({ statusCode: 409 });
      });

      it("esc. 8 (ambigüedad): si la respuesta no permite probar la identidad (faltan campos esenciales) no consolida automáticamente", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const intento = await dejarIncierto(cA, true);
        // ARCA devuelve el comprobante pero sin importes: no alcanza para probar que es el nuestro
        ctrl.sim.alConsultar(() => ({
          tipo: "normal",
          mutar: (rg) => {
            delete rg.ImpTotal;
            delete rg.ImpNeto;
            return rg;
          },
        }));
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "INCONSISTENTE", estadoObservado: "NO_CONCLUYENTE" });
        expect(rec.detalle?.motivosAmbiguedad.join(" ")).toMatch(/ImpTotal/);
        const final = await foto(s, cA);
        expect(final.fe).toMatchObject({ EstadoTecnico: "INCONSISTENTE", CAE: null });
        expect(final.serie).toMatchObject({ Reserva: intento.Id });
      });

      it("esc. 8 (matching): una diferencia sólo en el IVA ya es otro comprobante", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        await dejarIncierto(cA, true);
        ctrl.sim.alConsultar(() => ({
          tipo: "normal",
          mutar: (rg) => {
            const alic = (rg.Iva as { AlicIva: { Id: number; BaseImp: number; Importe: number }[] }).AlicIva;
            alic[0] = { ...alic[0], Id: 4 }; // otra alícuota
            return rg;
          },
        }));
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "INCONSISTENTE", estadoObservado: "DISTINTO_EN_ARCA" });
        expect(rec.detalle?.diferencias).toEqual(["Iva"]);
        expect((await feDe(cA.id))?.CAE).toBeNull();
        expect(await serieDe(s)).toMatchObject({ ReservaActivaIntentoId: expect.anything() });
      });

      // --- Esc. 9 ----------------------------------------------------------
      it("esc. 9: error transitorio (timeout, HTTP 503, WSAA) al recuperar: sigue RESULTADO_INCIERTO con su reserva, nunca INCONSISTENTE, y después se recupera", async () => {
        const s = await nuevaSerie();
        const [cA] = await crearComprobantes(1);
        const intento = await dejarIncierto(cA, true);
        const caeArca = ctrl.sim.emisionesDe(s)[0].cae;
        const antes = await foto(s, cA);

        const errores: [string, Error][] = [
          ["timeout", new ArcaTransporteError("ARCA no respondió en 25 s (FECompConsultar)", { code: "TIMEOUT", etapa: "WSFE", operacion: "FECompConsultar" })],
          ["HTTP 503", new ArcaTransporteError("Service Unavailable", { code: "HTTP", etapa: "WSFE", operacion: "FECompConsultar", httpStatus: 503 })],
          ["WSAA", new ArcaTransporteError("No se pudo iniciar sesión en WSAA", { code: "AUTENTICACION", etapa: "WSAA", operacion: "WSAA loginCms" })],
        ];
        for (const [nombre, error] of errores) {
          ctrl.sim.alConsultar(() => ({ tipo: "error", error }));
          const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
          expect(rec, nombre).toMatchObject({ accion: "ERROR_CONSULTA", success: false, estadoVisible: "Por verificar" });
          const f = await foto(s, cA);
          // Igual que antes: misma reserva, mismo estado, sin lease colgado (el FenceToken sí avanzó por el claim)
          expect(f.serie, nombre).toMatchObject({ Reserva: intento.Id, LeaseOwner: null, Ultimo: null });
          expect(f.fe, nombre).toMatchObject({ EstadoTecnico: "RESULTADO_INCIERTO", Estado: "PENDIENTE", CAE: null });
          expect(f.intentos.find((i) => i.Id === intento.Id)?.EstadoIntento, nombre).toBe("RESULTADO_INCIERTO");
          expect(f.intentos.some((i) => i.EstadoIntento === "INCONSISTENTE"), nombre).toBe(false);
        }
        expect((await serieDe(s))!.FenceToken).toBeGreaterThan(antes.serie!.FenceToken);

        // La serie no quedó envenenada: con ARCA de vuelta se recupera
        ctrl.sim.alConsultar(undefined);
        const ok = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(ok).toMatchObject({ accion: "CONSOLIDADO", cae: caeArca });
      });

      // --- Esc. 10 ---------------------------------------------------------
      it("esc. 10 (FIS-D12): los históricos sintéticos o incompletos no son rechazos confirmados y el lote masivo los excluye sin inventar CUIT ni entorno", async () => {
        const s = await nuevaSerie();
        const [cSintetico, cIncompleto, cSinFe, cRechazo, cHistorico] = await crearComprobantes(5);

        const base = (c: Comp) => ({
          TenantId: c.tenantId,
          ComprobanteId: c.id,
          SucursalId: c.sucursalId,
          CbteTipo: CBTE_TIPO_B,
          PuntoVenta: 1,
          Concepto: 1,
          DocTipo: 99,
          DocNro: "0",
          ImpTotal: 1000,
          ImpNeto: 826.45,
          ImpIva: 173.55,
        });
        // Rechazo sintético viejo: RECHAZADO sin Resultado ni respuesta de ARCA, con número máximo + 1
        const feSintetico = await prisma.facturaElectronica.create({ data: { ...base(cSintetico), CbteNumero: 25, Estado: "RECHAZADO" } });
        // FE incompleta: PENDIENTE sin número, sin identidad
        const feIncompleta = await prisma.facturaElectronica.create({ data: { ...base(cIncompleto), CbteNumero: null, Estado: "PENDIENTE" } });
        // Autorizado histórico (sin CUIT ni entorno guardados)
        const feHistorico = await prisma.facturaElectronica.create({
          data: { ...base(cHistorico), CbteNumero: 9101, Estado: "AUTORIZADO", CAE: "70123456789012", CAEFchVto: new Date(), Resultado: "A", EstadoTecnico: "AUTORIZADO" },
        });
        // Un rechazo REAL de ARCA, por el flujo nuevo
        ctrl.sim.alSolicitar(() => ({ tipo: "rechazo", errores: [{ Code: 10015, Msg: "Rechazo simulado de ARCA" }] }));
        const rR = await emitir(cRechazo);
        ctrl.sim.alSolicitar(undefined);
        expect(rR).toMatchObject({ success: false, estadoVisible: "Rechazada", motivo: "RECHAZO_ARCA" });
        const feRechazoAntes = (await feDe(cRechazo.id))!;
        expect(feRechazoAntes).toMatchObject({ EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", Estado: "RECHAZADO", Resultado: "R", CbteNumero: null });

        // Los sintéticos se ven como "No", jamás como "Rechazada"
        expect(estadoVisibleDe(feSintetico)).toBe("No");
        expect(estadoVisibleDe(feSintetico)).not.toBe("Rechazada");
        expect(estadoVisibleDe(feIncompleta)).toBe("No");
        expect(feSintetico.EstadoTecnico).toBe("HISTORICO_SIN_EVIDENCIA");
        expect(feSintetico.CuitEmisor).toBeNull();

        const fotosAntes = JSON.stringify(
          [feSintetico, feIncompleta, feHistorico].map((f) => ({ ...f, FechaActualizacion: null })),
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        );

        const lote = await M.lotes.crearLote({
          tenantId: F.tenantId,
          usuarioId: F.u.admin.id,
          comprobantesIds: [cSintetico, cIncompleto, cSinFe, cRechazo, cHistorico].map((c) => c.id),
        });
        expect(lote.elegibles).toBe(2);
        const motivos = new Map(lote.excluidos.map((e) => [e.comprobanteId, e.motivo]));
        expect(motivos.get(cSintetico.id)).toMatch(/Histórico sin evidencia/);
        expect(motivos.get(cIncompleto.id)).toMatch(/Histórico sin evidencia/);
        expect(motivos.get(cHistorico.id)).toMatch(/Ya está autorizado/);
        expect(motivos.has(cSinFe.id)).toBe(false);
        expect(motivos.has(cRechazo.id)).toBe(false);

        const tramo = await M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000 });
        expect(tramo).toMatchObject({ estado: "FINALIZADO", procesados: 2 });

        // Se procesaron sólo los elegibles; los históricos quedaron EXACTAMENTE como estaban
        expect(ctrl.sim.solicitudesDe()).toHaveLength(3); // el rechazo de arriba + los dos del lote
        const fotosDespues = JSON.stringify(
          await Promise.all([cSintetico, cIncompleto, cHistorico].map(async (c) => ({ ...(await feDe(c.id))!, FechaActualizacion: null }))),
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        );
        expect(fotosDespues).toBe(fotosAntes);
        // No se creó ningún rechazo sintético nuevo ni se inventó CUIT/entorno para las filas viejas
        expect(
          await prisma.facturaElectronica.count({ where: { TenantId: F.tenantId, Estado: "RECHAZADO", Resultado: null, ResponseXml: null } }),
        ).toBe(1);
        expect(await prisma.facturaElectronica.count({ where: { TenantId: F.tenantId, CuitEmisor: null } })).toBe(3);

        // El rechazo real se reprocesó sobre la MISMA fila y el historial del rechazo se conserva
        const feRechazoDespues = (await feDe(cRechazo.id))!;
        expect(feRechazoDespues.Id).toBe(feRechazoAntes.Id);
        expect(feRechazoDespues).toMatchObject({ Estado: "AUTORIZADO", Reprocesado: true });
        const intentos = await intentosDe(cRechazo.id);
        expect(intentos.map((i) => i.EstadoIntento)).toEqual(["RECHAZO_ARCA_CONFIRMADO", "AUTORIZADO"]);
        expect((await feDe(cSinFe.id))?.Estado).toBe("AUTORIZADO");
        expect(ctrl.sim.emisionesDe(s).map((e) => e.numero).sort()).toEqual([1, 2]);
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
      });

      // --- Esc. 11 ---------------------------------------------------------
      it("esc. 11: perder el permiso o el acceso antes de actuar: 403 sin lease, sin intento y sin tocar la factura (reprocesar, recuperar, verificar y lote)", async () => {
        const s = await nuevaSerie();
        const [cIncierto, cSinSolicitud] = await crearComprobantes(2);
        await dejarIncierto(cIncierto, true);
        const antes = await foto(s, cIncierto);
        const seriesAntes = await prisma.serieFiscal.count({ where: { CuitEmisor: { in: CUITS_PROPIOS } } });
        const intentosAntes = await prisma.intentoFacturaElectronica.count({ where: { TenantId: F.tenantId } });
        const eventosAntes = await prisma.eventoIntentoFiscal.count({ where: { TenantId: F.tenantId } });
        const consultasAntes = ctrl.sim.llamadas.length;

        // Un cajero (c1) sin comprobantes:get/set: la pantalla pudo estar abierta, pero el servidor relee la base
        const reprocesar = await ejecutar(() =>
          M.reprocesar.POST(peticion(`/api/facturacion/electronica/${cIncierto.id}/reprocesar`, F.u.c1, { method: "POST", sucursalId: F.suc.A }), conId(cIncierto.id)),
        );
        const recuperar = await ejecutar(() =>
          M.recuperar.POST(peticion(`/api/facturacion/electronica/${cIncierto.id}/recuperar`, F.u.c1, { method: "POST", sucursalId: F.suc.A }), conId(cIncierto.id)),
        );
        const verificar = await ejecutar(() =>
          M.verificar.POST(peticion(`/api/facturacion/electronica/${cIncierto.id}/verificar`, F.u.c1, { method: "POST", sucursalId: F.suc.A }), conId(cIncierto.id)),
        );
        const historial = await ejecutar(() =>
          M.intentos.GET(peticion(`/api/facturacion/electronica/${cIncierto.id}/intentos`, F.u.c1, { sucursalId: F.suc.A }), conId(cIncierto.id)),
        );
        expect([reprocesar.status, recuperar.status, verificar.status, historial.status]).toEqual([403, 403, 403, 403]);

        // Un lote iniciado por ese usuario excluye el comprobante con el motivo de permisos
        const lote = await M.lotes.crearLote({ tenantId: F.tenantId, usuarioId: F.u.c1.id, comprobantesIds: [cIncierto.id, cSinSolicitud.id] });
        expect(lote.elegibles).toBe(0);
        expect(lote.excluidos.map((e) => e.motivo).every((m) => /No tenés permiso/.test(m))).toBe(true);

        // Nada cambió: ni lease, ni intento, ni evento, ni llamada a ARCA, ni la factura
        expect(await foto(s, cIncierto)).toEqual(antes);
        expect(await prisma.serieFiscal.count({ where: { CuitEmisor: { in: CUITS_PROPIOS } } })).toBe(seriesAntes);
        expect(await prisma.intentoFacturaElectronica.count({ where: { TenantId: F.tenantId } })).toBe(intentosAntes);
        expect(await prisma.eventoIntentoFiscal.count({ where: { TenantId: F.tenantId } })).toBe(eventosAntes);
        expect(ctrl.sim.llamadas).toHaveLength(consultasAntes);

        // Revocación en vivo: el mismo usuario con rol ADMINISTRADOR pasa la compuerta; sin el rol, 403
        await prisma.perfilUsuario.create({ data: { Perfil_Id: F.rol.admin, Usuario_Id: F.u.rev.id, TenantId: F.tenantId } });
        F.u.rev.esAdmin = true;
        const conRol = await ejecutar(() =>
          M.recuperar.POST(peticion(`/api/facturacion/electronica/${cSinSolicitud.id}/recuperar`, F.u.rev, { method: "POST", sucursalId: F.suc.A }), conId(cSinSolicitud.id)),
        );
        expect(conRol.status).toBe(404); // pasó la autorización: el servicio dice que no hay solicitud fiscal
        await prisma.perfilUsuario.deleteMany({ where: { Usuario_Id: F.u.rev.id } });
        F.u.rev.esAdmin = false;
        const sinRol = await ejecutar(() =>
          M.recuperar.POST(peticion(`/api/facturacion/electronica/${cSinSolicitud.id}/recuperar`, F.u.rev, { method: "POST", sucursalId: F.suc.A }), conId(cSinSolicitud.id)),
        );
        expect(sinRol.status).toBe(403);
        expect(await feDe(cSinSolicitud.id)).toBeNull();
        expect(await intentosDe(cSinSolicitud.id)).toHaveLength(0);
      });

      // --- Esc. 12 ---------------------------------------------------------
      it("esc. 12: gate productivo de COMPARTIDA y POR_USUARIO: precondiciones del núcleo fiscal verificables (este archivo es la evidencia)", async () => {
        // El gate es una regla de proceso (sin flags en el código). Se verifica lo que SÍ es comprobable:
        // 1) el esquema que lo sostiene está aplicado y los índices/CHECK existen (escenario 0);
        // 2) los caminos que destruían evidencia o inventaban rechazos ya no existen en el código.
        const fuentes = [
          "src/lib/services/facturacion.service.ts",
          "src/lib/facturacion/serieFiscal.ts",
          "src/lib/facturacion/recuperacion.ts",
          "src/lib/facturacion/lotes.ts",
          "src/app/api/facturacion/electronica/bulk-reprocesar/route.ts",
          "src/app/api/facturacion/electronica/[id]/reprocesar/route.ts",
          "src/app/api/comprobantes/route.ts",
        ].map((ruta) => [ruta, readFileSync(ruta, "utf8")] as const);
        for (const [ruta, texto] of fuentes) {
          // Nada borra facturas electrónicas, intentos ni eventos (sí se pueden reescribir los renglones de IVA de la FE propia)
          expect(texto, `${ruta}: borra FacturaElectronica`).not.toMatch(/facturaElectronica\.(delete|deleteMany)\(/);
          expect(texto, `${ruta}: borra intentos`).not.toMatch(/intentoFacturaElectronica\.(delete|deleteMany)\(/);
          expect(texto, `${ruta}: borra eventos`).not.toMatch(/eventoIntentoFiscal\.(delete|deleteMany)\(/);
          // Ya no se crea el RECHAZADO sintético (DocTipo 99 con el PV de la configuración)
          expect(texto, `${ruta}: rechazo sintético`).not.toMatch(/DocTipo:\s*99/);
        }
        // Funcionalmente, que el reproceso masivo no crea FE sintéticas se verifica en el escenario 10.
      });
    });

    // -----------------------------------------------------------------------
    describe("3. Concurrencia de emisión en la misma serie", () => {
      it("dos emisiones simultáneas desde dos cajas POR_USUARIO de la misma sucursal: números distintos y consecutivos, ventas intactas y sin borrar evidencia", async () => {
        const s = await nuevaSerie();
        await prisma.configuracion.updateMany({ where: { TenantId: F.tenantId }, data: { ModalidadCajaPredeterminada: "POR_USUARIO" } });
        ctrl.arcaHabilitada = true;
        ctrl.sim.demoraBaseMs = 700;

        // Cada cajero abre SU caja (POR_USUARIO) en la misma sucursal
        const cajas = new Map<bigint, bigint>();
        for (const u of [F.u.c1, F.u.c2]) {
          const r = await ejecutar(() =>
            M.caja.POST(peticion(`/api/caja?sucursalId=${F.suc.A}`, u, { method: "POST", body: { montoInicial: 1000 }, sucursalId: F.suc.A })),
          );
          expect(r.status, JSON.stringify(r.body)).toBe(200);
          expect(r.body.caja.ModalidadCaja).toBe("POR_USUARIO");
          cajas.set(u.id, BigInt(r.body.caja.Id));
        }
        expect(new Set(cajas.values()).size).toBe(2);

        const vender = (u: U) => {
          const datos = M.servicios.createComprobanteBaseSchema.parse({
            tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
            clienteId: Number(F.clienteId),
            descuento: 0,
            detalles: [
              { articuloId: Number(F.articuloId), codigo: "FISC003", descripcion: "Artículo FISC-003", cantidad: 1, precio: 1000, iva: 21, subtotal: 1000, costo: 0 },
            ],
            formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
          });
          return M.crearVenta.crearVenta({
            tenantId: F.tenantId,
            usuarioId: u.id,
            empleadoId: u.empleadoId,
            sucursalId: F.suc.A,
            datos,
          });
        };

        const t0 = Date.now();
        const [v1, v2] = await Promise.all([vender(F.u.c1), vender(F.u.c2)]);
        anotar(`3a dos cajas POR_USUARIO vendiendo a la vez: ${Date.now() - t0} ms; fiscal=${v1.fiscal.estadoVisible}/${v2.fiscal.estadoVisible}`);

        // La venta es siempre válida (independencia financiera) y cada una fue a SU caja
        const comp = [v1, v2].map((v, i) => ({ id: v.comprobante.Id, caja: cajas.get([F.u.c1, F.u.c2][i].id)! }));
        for (const c of comp) {
          expect((await prisma.comprobante_Factura.findUniqueOrThrow({ where: { Id: c.id } })).Estado).toBe(ESTADO_FACTURA.CONFIRMADO);
          const movs = await prisma.movimiento.findMany({ where: { ComprobanteId: c.id } });
          expect(movs).toHaveLength(1);
          expect(movs[0].CajaId).toBe(c.caja);
        }
        // Lo que no salió por serie ocupada nunca quedó "Por verificar" ni con número inventado
        for (const v of [v1, v2]) {
          if (v.fiscal.estadoVisible !== "Sí") {
            expect(v.fiscal.estadoVisible).toBe("No");
            expect(v.fiscal.motivo).toBe("SERIE_OCUPADA");
          }
        }
        expect([v1, v2].some((v) => v.fiscal.estadoVisible === "Sí")).toBe(true);

        // El que no pudo, reintenta (Autorizar desde Caja)
        for (const [i, v] of [v1, v2].entries()) {
          if (v.fiscal.estadoVisible !== "Sí") {
            const reintento = await emitirConReintento({ id: comp[i].id, tenantId: F.tenantId, sucursalId: F.suc.A });
            expect(reintento.r.success).toBe(true);
          }
        }
        const fes = await Promise.all(comp.map((c) => feDe(c.id)));
        expect(fes.map((f) => f?.CbteNumero).sort()).toEqual([1, 2]);
        expect(fes.every((f) => f?.Estado === "AUTORIZADO" && f.CuitEmisor === CUIT_A && f.PuntoVenta === s.pv)).toBe(true);
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(ctrl.sim.emisionesDe(s).map((e) => e.numero).sort()).toEqual([1, 2]);
        // Sin evidencia borrada: un intento por comprobante, ambos autorizados
        for (const c of comp) {
          const intentos = await intentosDe(c.id);
          expect(intentos.filter((i) => i.EstadoIntento === "AUTORIZADO")).toHaveLength(1);
        }
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 2, LeaseOwner: null, ReservaActivaIntentoId: null });
        expect(await cantidadDeSeries(s)).toBe(1);
      });

      it("cuatro emisiones simultáneas en la misma serie con reintento: números 1 a 4 sin huecos ni repetidos, un intento por comprobante", async () => {
        const s = await nuevaSerie();
        const cs = await crearComprobantes(4);
        ctrl.sim.demoraBaseMs = 400;

        const t0 = Date.now();
        const res = await Promise.all(cs.map((c) => emitirConReintento(c)));
        anotar(`3b cuatro emisiones simultáneas: ${Date.now() - t0} ms; vueltas=${res.map((r) => r.vueltas).join(",")}`);

        expect(res.every((r) => r.r.success)).toBe(true);
        const numeros = (await Promise.all(cs.map((c) => feDe(c.id)))).map((f) => f?.CbteNumero);
        expect([...numeros].sort()).toEqual([1, 2, 3, 4]);
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(4);
        for (const c of cs) expect(await intentosDe(c.id)).toHaveLength(1);
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 4, ReservaActivaIntentoId: null, LeaseOwner: null });
        expect(await prisma.facturaElectronica.count({ where: { ComprobanteId: { in: cs.map((c) => c.id) } } })).toBe(4);
      });

      it("un incierto bloquea la serie hasta que se resuelve con Recuperar; después sigue la numeración sin saltos", async () => {
        const s = await nuevaSerie();
        const [cA, cB, cC] = await crearComprobantes(3);
        await dejarIncierto(cA, true); // ARCA autorizó el 1 pero el cliente no lo supo
        const caeA = ctrl.sim.emisionesDe(s)[0].cae;

        // Mientras tanto nadie emite
        for (const c of [cB, cC]) {
          const r = await emitir(c);
          expect(r).toMatchObject({ success: false, motivo: "SERIE_CON_RESERVA_ACTIVA" });
          expect(await feDe(c.id)).toBeNull();
        }
        // También un lote queda bloqueado por la serie (ítem OMITIDO con su motivo), sin emitir
        const lote = await M.lotes.crearLote({ tenantId: F.tenantId, usuarioId: F.u.admin.id, comprobantesIds: [cB.id] });
        await M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000, esperar: async () => undefined });
        const itemBloqueado = await prisma.loteAutorizacionFiscalItem.findFirstOrThrow({ where: { LoteId: lote.loteId } });
        expect(itemBloqueado).toMatchObject({ Estado: "OMITIDO" });
        expect(itemBloqueado.Motivo).toMatch(/Serie aguardando verificación/);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(1);

        // Recuperar libera la reserva con prueba positiva de ARCA
        const rec = await M.recuperacion.recuperarAutorizacion(cA.id, cA.tenantId, F.u.admin.id);
        expect(rec).toMatchObject({ accion: "CONSOLIDADO", cae: caeA });

        const rB = await emitir(cB);
        const rC = await emitir(cC);
        expect([rB.cbteNumero, rC.cbteNumero]).toEqual([2, 3]);
        expect(ctrl.sim.emisionesDe(s).map((e) => e.numero)).toEqual([1, 2, 3]);
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 3, ReservaActivaIntentoId: null });
      });

      it("ARCA rechaza con R: el número queda libre y se reutiliza sobre la misma factura, conservando el intento rechazado", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);
        ctrl.sim.alSolicitar(() => ({ tipo: "rechazo", errores: [{ Code: 10015, Msg: "Rechazo simulado" }] }));
        const r1 = await emitir(cA);
        ctrl.sim.alSolicitar(undefined);
        expect(r1).toMatchObject({ success: false, estadoVisible: "Rechazada", motivo: "RECHAZO_ARCA" });
        const tras = await foto(s, cA);
        expect(tras.serie).toMatchObject({ Reserva: null, LeaseOwner: null, Ultimo: null });
        expect(tras.fe).toMatchObject({ Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CbteNumero: null, Resultado: "R" });

        // Otro comprobante toma el 1 (el rechazo no ocupa número) y el rechazado se reprocesa con el 2
        expect(await emitir(cB)).toMatchObject({ success: true, cbteNumero: 1 });
        expect(await emitir(cA)).toMatchObject({ success: true, cbteNumero: 2 });
        const intentos = await intentosDe(cA.id);
        expect(intentos.map((i) => [i.EstadoIntento, i.CbteNumero])).toEqual([
          ["RECHAZO_ARCA_CONFIRMADO", 1],
          ["AUTORIZADO", 2],
        ]);
        expect(await prisma.facturaElectronica.count({ where: { ComprobanteId: cA.id } })).toBe(1);
      });

      it("fallas que demuestran que NO se envió (WSAA, prevalidación): liberan la reserva con evidencia, sin falso rechazo de ARCA", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);

        ctrl.sim.alSolicitar(() => ({ tipo: "transporte", etapa: "WSAA", code: "AUTENTICACION" }));
        const rA = await emitir(cA);
        ctrl.sim.alSolicitar(undefined);
        expect(rA).toMatchObject({ success: false, estadoVisible: "No", motivo: "ERROR_AUTENTICACION_ARCA" });
        const f = await foto(s, cA);
        expect(f.serie).toMatchObject({ Reserva: null, LeaseOwner: null });
        expect(f.fe).toMatchObject({ EstadoTecnico: "NO_SOLICITADA", Estado: "PENDIENTE", CbteNumero: null, Resultado: null });
        const intento = (await intentosDe(cA.id))[0];
        expect(intento).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION", Resultado: null });
        expect(intento.Motivo).toMatch(/WSAA/);
        expect((await eventosDe(intento.Id)).some((e) => e.Tipo === "OBSERVACION" && e.Resultado === "RESERVA_LIBERADA")).toBe(true);

        ctrl.sim.alSolicitar(() => ({ tipo: "prevalidacion", mensaje: "Comprobante inválido (simulado)" }));
        const rB = await emitir(cB);
        ctrl.sim.alSolicitar(undefined);
        expect(rB).toMatchObject({ success: false, estadoVisible: "No", motivo: "PREVALIDACION" });
        expect((await foto(s, cB)).serie).toMatchObject({ Reserva: null });

        // Y la serie sigue usable: el mismo comprobante se reintenta
        expect(await emitir(cA)).toMatchObject({ success: true, cbteNumero: 1 });
      });
      // Mientras una emisión NORMAL está en vuelo contra ARCA ya tiene reserva durable, pero el lease sigue
      // vigente: la segunda recibe SERIE_OCUPADA (reintentable), no "aguardando verificación".
      it("con otra emisión NORMAL en vuelo, la segunda recibe SERIE_OCUPADA y no 'serie aguardando verificación'", async () => {
        const s = await nuevaSerie();
        const [cA, cB] = await crearComprobantes(2);
        const enVuelo = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: enVuelo }));
        const pA = rastrear(emitir(cA));
        await alcanzar(enVuelo);

        const rB = await emitir(cB);
        expect(rB.success).toBe(false);
        expect(rB.motivo).toBe("SERIE_OCUPADA");
        expect(await feDe(cB.id)).toBeNull();
        enVuelo.abrir();
        expect((await pA).success).toBe(true);
        expect(await serieDe(s)).toMatchObject({ UltimoCbteAutorizado: 1 });
      });

      it("un lote que encuentra la serie con una emisión normal en vuelo reintenta y autoriza, en vez de omitir el ítem", async () => {
        const s = await nuevaSerie();
        const [cA, cLote] = await crearComprobantes(2);
        const enVuelo = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: enVuelo }));
        const pA = rastrear(emitir(cA));
        await alcanzar(enVuelo);
        ctrl.sim.alSolicitar(undefined);

        const lote = await M.lotes.crearLote({ tenantId: F.tenantId, usuarioId: F.u.admin.id, comprobantesIds: [cLote.id] });
        // La "espera" entre reintentos libera a la emisión en vuelo y le da tiempo de consolidar
        await M.lotes.procesarTramo(lote.loteId, {
          presupuestoMs: 600_000,
          esperar: async () => {
            enVuelo.abrir();
            await pA;
          },
        });
        const item = await prisma.loteAutorizacionFiscalItem.findFirstOrThrow({ where: { LoteId: lote.loteId } });
        expect(item.Motivo).toBeNull();
        expect(item.Estado).toBe("AUTORIZADO");
        expect((await feDe(cLote.id))?.CbteNumero).toBe(2);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(2);
      });

    });

    // -----------------------------------------------------------------------
    describe("4. Fencing del coordinador (SQL crudo de consolidar, liberar e inconsistencia)", () => {
      async function reservarEnLease(s: Serie, c: Comp, numero = 1) {
        const owner = M.serie.generarOwnerLease();
        const lease = await M.serie.adquirirLease(prisma, claveDe(s), owner);
        const reserva = await M.serie.reservarNumero(prisma, {
          serieId: lease.serieId,
          owner,
          fence: lease.fence,
          comprobanteId: c.id,
          tenantId: c.tenantId,
          sucursalId: c.sucursalId,
          numero,
          identidad: { cuitEmisor: s.cuit, entornoProduccion: false, puntoVenta: s.pv, cbteTipo: s.tipo, cbteFch: hoyArca() },
          payloadNormalizado: voucherDePrueba({ pv: s.pv, numero, cbteFch: hoyArca() }),
          tipoAccion: "SOLICITUD_INICIAL",
          procesoOrigen: "TEST",
        });
        return { owner, lease, reserva };
      }
      const autorizado = (cae: string) => ({
        tipo: "AUTORIZADO" as const,
        cae,
        caeFchVto: "20270101",
        fechaAutorizacionArca: new Date(),
        respuesta: { CAE: cae },
      });

      it("un owner con lease vencido y reclamado por otro no puede consolidar (autorizado, rechazo ni incierto): sólo queda evidencia tardía", async () => {
        const s = await nuevaSerie();
        const [c] = await crearComprobantes(1);
        const A = await reservarEnLease(s, c);
        await vencerLease(A.lease.serieId);
        // Otro (Recuperar de ese mismo intento) reclama el lease con FenceToken + 1
        const ownerB = M.serie.generarOwnerLease();
        const leaseB = await M.serie.adquirirLease(prisma, claveDe(s), ownerB, { recuperarIntentoId: A.reserva.intentoId });
        expect(leaseB.fence).toBe(A.lease.fence + BigInt(1));

        const antes = await foto(s, c);
        const intentos = [
          autorizado("70999999999001"),
          { tipo: "RECHAZO_CONFIRMADO" as const, errores: "[10015] x", observaciones: null, respuesta: {} },
          { tipo: "INCIERTO" as const, motivo: "timeout simulado", codigo: "TIMEOUT" },
        ];
        for (const resultado of intentos) {
          const r = await M.serie.consolidar(prisma, {
            serieId: A.lease.serieId,
            owner: A.owner,
            fence: A.lease.fence,
            intentoId: A.reserva.intentoId,
            resultado,
          });
          expect(r.tardia, resultado.tipo).toBe(true);
        }
        expect(await foto(s, c)).toEqual(antes); // ni serie, ni intento, ni FE cambiaron
        const eventos = (await eventosDe(A.reserva.intentoId)).filter((e) => e.Tipo === "RESPUESTA_TARDIA");
        expect(eventos.map((e) => e.Resultado)).toEqual(["AUTORIZADO", "RECHAZO_CONFIRMADO", "INCIERTO"]);
        expect(eventos.every((e) => e.FenceTokenUsado === A.lease.fence)).toBe(true);
        expect(JSON.stringify(eventos.map((e) => e.Evidencia))).not.toMatch(/BEGIN|PRIVATE KEY|cert-ficticio|key-ficticia|\"(token|sign|cms)\"/i);

        // El dueño vigente sí consolida
        const ok = await M.serie.consolidar(prisma, {
          serieId: leaseB.serieId,
          owner: ownerB,
          fence: leaseB.fence,
          intentoId: A.reserva.intentoId,
          resultado: autorizado("70999999999002"),
        });
        expect(ok.tardia).toBe(false);
        const final = await foto(s, c);
        expect(final.fe).toMatchObject({ Estado: "AUTORIZADO", CAE: "70999999999002", CbteNumero: 1 });
        expect(final.serie).toMatchObject({ Reserva: null, LeaseOwner: null, Ultimo: 1 });
        // Y A, ya consolidado el intento, sigue sin poder pisar el CAE
        const otra = await M.serie.consolidar(prisma, {
          serieId: A.lease.serieId,
          owner: A.owner,
          fence: A.lease.fence,
          intentoId: A.reserva.intentoId,
          resultado: autorizado("70999999999003"),
        });
        expect(otra.tardia).toBe(true);
        expect((await feDe(c.id))?.CAE).toBe("70999999999002");
      });

      it("sin nadie que reclame, el mismo owner puede consolidar aunque haya vencido el TTL (la reserva impide cualquier otro número)", async () => {
        const s = await nuevaSerie();
        const [c, c2] = await crearComprobantes(2);
        const A = await reservarEnLease(s, c);
        await vencerLease(A.lease.serieId);
        // Mientras tanto nadie más obtiene el lease: la reserva lo impide
        await expect(M.serie.adquirirLease(prisma, claveDe(s), M.serie.generarOwnerLease())).rejects.toBeInstanceOf(M.serie.SerieConReservaActivaError);
        expect(await emitir(c2)).toMatchObject({ motivo: "SERIE_CON_RESERVA_ACTIVA" });

        const r = await M.serie.consolidar(prisma, {
          serieId: A.lease.serieId,
          owner: A.owner,
          fence: A.lease.fence,
          intentoId: A.reserva.intentoId,
          resultado: autorizado("70999999999010"),
        });
        expect(r.tardia).toBe(false);
        expect((await feDe(c.id))?.CAE).toBe("70999999999010");
      });

      it("liberar la reserva con evidencia y marcar inconsistente están fenceados: el owner viejo no puede; el vigente sí, y nunca como rechazo de ARCA", async () => {
        const s = await nuevaSerie();
        const [c1, c2] = await crearComprobantes(2);

        // --- liberarReservaConEvidencia ---
        const A = await reservarEnLease(s, c1);
        await vencerLease(A.lease.serieId);
        const ownerB = M.serie.generarOwnerLease();
        const leaseB = await M.serie.adquirirLease(prisma, claveDe(s), ownerB, { recuperarIntentoId: A.reserva.intentoId });
        const antes = await foto(s, c1);
        const evidencia = { tipo: "NO_ENVIO_DEMOSTRADO" as const, motivo: "Prueba positiva de que nunca salió", detalle: { origen: "test" } };
        await expect(
          M.serie.liberarReservaConEvidencia(prisma, { serieId: A.lease.serieId, owner: A.owner, fence: A.lease.fence, intentoId: A.reserva.intentoId, evidencia }),
        ).rejects.toBeInstanceOf(M.serie.LeasePerdidoError);
        await expect(
          M.serie.marcarInconsistente(prisma, { serieId: A.lease.serieId, owner: A.owner, fence: A.lease.fence, intentoId: A.reserva.intentoId, motivo: "no debería poder", evidencia: {} }),
        ).rejects.toBeInstanceOf(M.serie.LeasePerdidoError);
        expect(await foto(s, c1)).toEqual(antes);

        await M.serie.liberarReservaConEvidencia(prisma, { serieId: leaseB.serieId, owner: ownerB, fence: leaseB.fence, intentoId: A.reserva.intentoId, evidencia, usuarioId: F.u.admin.id });
        const liberada = await foto(s, c1);
        expect(liberada.serie).toMatchObject({ Reserva: null, LeaseOwner: null });
        expect(liberada.fe).toMatchObject({ EstadoTecnico: "NO_SOLICITADA", CbteNumero: null, Resultado: null });
        const intento = (await intentosDe(c1.id))[0];
        expect(intento).toMatchObject({ EstadoIntento: "ERROR_PREVALIDACION", Resultado: null, Motivo: evidencia.motivo });
        expect((await eventosDe(intento.Id)).find((e) => e.Resultado === "RESERVA_LIBERADA")).toMatchObject({ Tipo: "OBSERVACION", UsuarioId: F.u.admin.id });

        // --- marcarInconsistente (con la serie liberada se reserva el número otra vez, para otro comprobante) ---
        const B = await reservarEnLease(s, c2);
        await vencerLease(B.lease.serieId);
        const ownerC = M.serie.generarOwnerLease();
        const leaseC = await M.serie.adquirirLease(prisma, claveDe(s), ownerC, { recuperarIntentoId: B.reserva.intentoId });
        await M.serie.marcarInconsistente(prisma, { serieId: leaseC.serieId, owner: ownerC, fence: leaseC.fence, intentoId: B.reserva.intentoId, motivo: "ARCA tiene otro comprobante en ese número", evidencia: { diferencias: ["ImpTotal"] } });
        const inco = await foto(s, c2);
        expect(inco.fe).toMatchObject({ EstadoTecnico: "INCONSISTENTE", CAE: null });
        expect(inco.intentos[0].EstadoIntento).toBe("INCONSISTENTE");
        expect(inco.serie).toMatchObject({ Reserva: B.reserva.intentoId, LeaseOwner: null }); // la reserva se conserva
      });
    });

    // -----------------------------------------------------------------------
    describe("5. Lotes: lease del lote y alta con filtros `FacturaElectronica: { is }` reales", () => {
      // Dentro del plazo de ARCA: una fecha vieja deja afuera a las facturas sin autorizar (SPEC-FISC-004 PD12)
      const hoy = fechaArgentina(new Date());

      it("verificación masiva con dos tramos a la vez y cortada a la mitad: cada comprobante se consulta una vez y nada cambia", async () => {
        const s = await nuevaSerie();
        const [cOk, cIncierto, cSinSolicitud] = await crearComprobantes(3);
        expect(await emitir(cOk)).toMatchObject({ success: true });
        await dejarIncierto(cIncierto, true); // ARCA lo autorizó, acá no se sabe
        const antes = [await foto(s, cOk), await foto(s, cIncierto)];
        const solicitudes = ctrl.sim.solicitudesDe(s).length;

        const lote = await M.lotes.crearLoteVerificacion({
          tenantId: F.tenantId,
          usuarioId: F.u.admin.id,
          comprobantesIds: [cOk.id, cIncierto.id, cSinSolicitud.id],
        });
        expect(lote).toMatchObject({ elegibles: 2, tipoAccion: "VERIFICACION_MASIVA" });
        expect(lote.excluidos.map((e) => e.comprobanteId)).toEqual([cSinSolicitud.id]);

        // Un tramo sin tiempo para más de un ítem, y después dos tramos a la vez
        const inicio = Date.now();
        let t = 0;
        const corto = await M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 1, ahoraMs: () => inicio + (t++ < 2 ? 0 : 5) });
        expect(corto).toMatchObject({ estado: "PAUSADO", procesados: 1 });
        const tramos = await Promise.all([M.lotes.procesarTramo(lote.loteId), M.lotes.procesarTramo(lote.loteId)]);
        expect(tramos.map((x) => x.procesados).sort()).toEqual([0, 1]);

        const items = await prisma.loteAutorizacionFiscalItem.findMany({ where: { LoteId: lote.loteId }, orderBy: { Orden: "asc" } });
        expect(items.map((i) => [i.Estado, i.ResultadoVerificacion])).toEqual([
          ["VERIFICADO", "VIGENTE"],
          ["VERIFICADO", "AUTORIZADO_EN_ARCA_COINCIDE"],
          ["OMITIDO", null],
        ]);
        expect(await prisma.eventoIntentoFiscal.count({ where: { LoteId: lote.loteId } })).toBe(2);
        expect([await foto(s, cOk), await foto(s, cIncierto)]).toEqual(antes);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(solicitudes);
      });

      it("tres tramos concurrentes sobre el mismo lote: uno solo procesa y cada ítem se procesa una vez", async () => {
        const s = await nuevaSerie();
        const cs = await crearComprobantes(3);
        ctrl.sim.demoraBaseMs = 300;
        const lote = await M.lotes.crearLote({ tenantId: F.tenantId, usuarioId: F.u.admin.id, comprobantesIds: cs.map((c) => c.id) });
        expect(lote).toMatchObject({ elegibles: 3, estadoGeneral: "PENDIENTE" });

        const t0 = Date.now();
        const tramos = await Promise.all([
          M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000 }),
          M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000 }),
          M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000 }),
        ]);
        anotar(`5a tres tramos concurrentes: ${Date.now() - t0} ms; ${tramos.map((t) => `${t.estado}(${t.procesados})`).join(", ")}`);

        expect(tramos.filter((t) => t.estado === "FINALIZADO")).toHaveLength(1);
        expect(tramos.filter((t) => t.estado === "LEASE_NO_TOMADO")).toHaveLength(2);
        expect(tramos.reduce((n, t) => n + t.procesados, 0)).toBe(3);

        const items = await prisma.loteAutorizacionFiscalItem.findMany({ where: { LoteId: lote.loteId }, orderBy: { Orden: "asc" } });
        expect(items.map((i) => i.Estado)).toEqual(["AUTORIZADO", "AUTORIZADO", "AUTORIZADO"]);
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(3); // ni una solicitud de más
        for (const c of cs) expect(await intentosDe(c.id)).toHaveLength(1);
        // Numeración en el orden del lote
        const numeros = await Promise.all(items.map(async (i) => (await feDe(i.ComprobanteId))?.CbteNumero));
        expect(numeros).toEqual([1, 2, 3]);
        const row = await prisma.loteAutorizacionFiscal.findUniqueOrThrow({ where: { Id: lote.loteId } });
        expect(row).toMatchObject({ EstadoGeneral: "FINALIZADO", Autorizados: 3, Pendientes: 0, LeaseOwner: null });
        // Un tramo tardío sobre el lote ya finalizado no hace nada
        expect(await M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000 })).toMatchObject({ estado: "LEASE_NO_TOMADO", procesados: 0 });
      });

      it("tramo con lease vencido a mitad de un ítem: otro tramo toma el lote pero no vuelve a emitir el ítem en vuelo", async () => {
        const s = await nuevaSerie();
        const [c1, c2] = await crearComprobantes(2);
        const lote = await M.lotes.crearLote({ tenantId: F.tenantId, usuarioId: F.u.admin.id, comprobantesIds: [c1.id, c2.id] });

        // El tramo A queda con el ítem 1 en vuelo contra ARCA (ya emitido, respuesta retenida)
        const retenida = nuevaCompuerta();
        ctrl.sim.alSolicitar(() => ({ tipo: "autorizar", espera: retenida }));
        const pA = rastrear(M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000, esperar: async () => undefined }));
        await alcanzar(retenida);
        expect((await prisma.loteAutorizacionFiscalItem.findFirstOrThrow({ where: { LoteId: lote.loteId, Orden: 1 } })).Estado).toBe("PROCESANDO");

        // Vence el lease del lote: el tramo B lo toma y vuelve a ver el ítem 1 como pendiente
        await vencerLeaseLote(lote.loteId);
        ctrl.sim.alSolicitar(undefined);
        const tramoB = await M.lotes.procesarTramo(lote.loteId, { presupuestoMs: 600_000, esperar: async () => undefined });
        anotar(`5b tramo B con lease tomado por vencimiento: ${tramoB.estado}(${tramoB.procesados})`);

        // Libera a A: termina su ítem, descubre que perdió el lease del lote y corta
        retenida.abrir();
        const tramoA = await pA;
        expect(tramoA.estado).toBe("LEASE_PERDIDO");

        // Invariante de seguridad: el comprobante en vuelo se emitió UNA sola vez y nunca se pidió otro número
        expect(ctrl.sim.solicitudesDe(s).filter((l) => l.numero === 1)).toHaveLength(1);
        expect(ctrl.sim.rechazosPorNumero).toHaveLength(0);
        expect(await intentosDe(c1.id)).toHaveLength(1);
        expect((await feDe(c1.id))?.Estado).toBe("AUTORIZADO");
        expect((await feDe(c1.id))?.CbteNumero).toBe(1);
        // El ítem 1 quedó con su resultado real
        const item1 = await prisma.loteAutorizacionFiscalItem.findFirstOrThrow({ where: { LoteId: lote.loteId, Orden: 1 } });
        expect(item1.Estado).toBe("AUTORIZADO");
        // El estado leído del lote (calculado desde los ítems) es coherente con los ítems
        const leido = await M.lotes.leerLote(
          { tenantId: Number(F.tenantId), usuarioId: Number(F.u.admin.id), isAdministrador: true, isSuperAdmin: false },
          lote.loteId,
        );
        expect(leido!.progreso.autorizados).toBe(1);
        const row = await prisma.loteAutorizacionFiscal.findUniqueOrThrow({ where: { Id: lote.loteId } });
        anotar(`5b contadores guardados del lote: Autorizados=${row.Autorizados} Omitidos=${row.Omitidos} Pendientes=${row.Pendientes} (ítems reales: ${leido!.progreso.autorizados} autorizados)`);
        // Las columnas agregadas se recalculan desde los ítems: el último en escribir (el tramo A, que perdió el
        // lease) deja los valores reales aunque el tramo B ya hubiera cerrado el lote.
        const itemsLote = await prisma.loteAutorizacionFiscalItem.findMany({ where: { LoteId: lote.loteId } });
        const reales = M.lotes.calcularProgreso(itemsLote);
        expect(row).toMatchObject({
          Autorizados: reales.autorizados,
          Rechazados: reales.rechazados,
          PorVerificar: reales.porVerificar,
          Omitidos: reales.omitidos,
          Pendientes: reales.pendientes,
          CantidadProcesada: reales.procesados,
        });
        expect(row.Autorizados).toBe(itemsLote.filter((i) => i.Estado === "AUTORIZADO").length);
      });

      it("el alta del lote con fecha y tipo uniformes sólo toca lo editable (filtros `FacturaElectronica: { is }` en PostgreSQL)", async () => {
        await nuevaSerie();
        const [cSinFe, cRechazo, cError, cIncierto, cAutorizado, cSintetico] = await crearComprobantes(6, {
          tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
          fecha: new Date("2026-11-01T15:00:00Z"),
        });
        const base = (c: Comp) => ({
          TenantId: c.tenantId,
          ComprobanteId: c.id,
          SucursalId: c.sucursalId,
          CbteTipo: CBTE_TIPO_B,
          PuntoVenta: 1,
          Concepto: 1,
          DocTipo: 99,
          DocNro: "0",
          ImpTotal: 1000,
          ImpNeto: 826.45,
          ImpIva: 173.55,
        });
        await prisma.facturaElectronica.create({
          data: { ...base(cRechazo), Estado: "RECHAZADO", Resultado: "R", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CuitEmisor: CUIT_A, EntornoProduccion: false },
        });
        await prisma.facturaElectronica.create({ data: { ...base(cError), Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION" } });
        await prisma.facturaElectronica.create({
          data: { ...base(cIncierto), CbteNumero: 7, Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CuitEmisor: CUIT_A, EntornoProduccion: false },
        });
        await prisma.facturaElectronica.create({
          data: { ...base(cAutorizado), CbteNumero: 9201, Estado: "AUTORIZADO", CAE: "70123456789099", Resultado: "A", EstadoTecnico: "AUTORIZADO" },
        });
        await prisma.facturaElectronica.create({ data: { ...base(cSintetico), CbteNumero: 26, Estado: "RECHAZADO" } });

        const lote = await M.lotes.crearLote({
          tenantId: F.tenantId,
          usuarioId: F.u.admin.id,
          comprobantesIds: [cSinFe, cRechazo, cError, cIncierto, cAutorizado, cSintetico].map((c) => c.id),
          fecha: hoy,
          tipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_C,
        });
        expect(lote.elegibles).toBe(3);
        expect(lote.excluidos).toHaveLength(3);

        const leer = (c: Comp) => prisma.comprobante.findUniqueOrThrow({ where: { Id: c.id }, select: { Fecha: true, TipoComprobante: true } });
        const mediodia = new Date(`${hoy}T12:00:00-03:00`).getTime();
        for (const c of [cSinFe, cRechazo, cError]) {
          const comp = await leer(c);
          expect(comp.Fecha.getTime(), `fecha de ${c.id}`).toBe(mediodia);
          expect(comp.TipoComprobante).toBe(TIPO_COMPROBANTE_VENTA.FACTURA_C);
        }
        for (const c of [cIncierto, cAutorizado, cSintetico]) {
          const comp = await leer(c);
          expect(comp.Fecha.toISOString(), `fecha de ${c.id}`).toBe("2026-11-01T15:00:00.000Z");
          expect(comp.TipoComprobante).toBe(TIPO_COMPROBANTE_VENTA.FACTURA_B);
        }
      });

      it("el alta del lote no pisa un comprobante cuya factura cambió de estado entre la lectura y la escritura (carrera real)", async () => {
        await nuevaSerie();
        const fechaVieja = new Date("2026-11-02T15:00:00Z");
        const [cLibre, cConFe, cSinFeQueSeTomo] = await crearComprobantes(3, { fecha: fechaVieja });
        const base = (c: Comp) => ({
          TenantId: c.tenantId,
          ComprobanteId: c.id,
          SucursalId: c.sucursalId,
          CbteTipo: CBTE_TIPO_B,
          PuntoVenta: 1,
          Concepto: 1,
          DocTipo: 99,
          DocNro: "0",
          ImpTotal: 1000,
          ImpNeto: 826.45,
          ImpIva: 173.55,
        });
        const feRechazo = await prisma.facturaElectronica.create({
          data: { ...base(cConFe), Estado: "RECHAZADO", Resultado: "R", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CuitEmisor: CUIT_A, EntornoProduccion: false },
        });

        // Entre la lectura de los comprobantes y la TX del alta, otro proceso toma esas dos facturas
        let una = true;
        ctrl.hooks.resolverAutorizacionFiscal = async () => {
          if (!una) return;
          una = false;
          await prisma.facturaElectronica.update({ where: { Id: feRechazo.Id }, data: { EstadoTecnico: "SOLICITANDO", Estado: "PENDIENTE", CbteNumero: 55 } });
          await prisma.facturaElectronica.create({
            data: { ...base(cSinFeQueSeTomo), CbteNumero: 56, Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO", CuitEmisor: CUIT_A, EntornoProduccion: false },
          });
        };

        const lote = await M.lotes.crearLote({
          tenantId: F.tenantId,
          usuarioId: F.u.admin.id,
          comprobantesIds: [cLibre, cConFe, cSinFeQueSeTomo].map((c) => c.id),
          fecha: hoy,
        });
        expect(lote.elegibles).toBe(3); // los vio elegibles al leer
        const fecha = async (c: Comp) => (await prisma.comprobante.findUniqueOrThrow({ where: { Id: c.id } })).Fecha.toISOString();
        expect(await fecha(cLibre)).toBe(`${hoy}T15:00:00.000Z`);
        // Los que ya estaban en vuelo NO se tocan (el `where` condicional con `is` lo impide)
        expect(await fecha(cConFe)).toBe(fechaVieja.toISOString());
        expect(await fecha(cSinFeQueSeTomo)).toBe(fechaVieja.toISOString());
      });
    });

    // -----------------------------------------------------------------------
    describe("6. Índices únicos parciales y CHECK de la migración (violación esperada)", () => {
      const baseIntento = (c: Comp, s: Serie, numero: number, estado: "SOLICITANDO" | "RESULTADO_INCIERTO" | "AUTORIZADO" | "INCONSISTENTE" | "RECHAZO_ARCA_CONFIRMADO" | "ERROR_PREVALIDACION", n = 1) => ({
        TenantId: c.tenantId,
        ComprobanteId: c.id,
        IntentoNumero: n,
        TipoAccion: "SOLICITUD_INICIAL" as const,
        EstadoIntento: estado,
        CuitEmisor: s.cuit,
        EntornoProduccion: s.produccion,
        PuntoVenta: s.pv,
        CbteTipo: s.tipo,
        CbteNumero: numero,
        PayloadNormalizado: {},
        ProcesoOrigen: "TEST",
      });

      it("`dueno_vivo`: dos intentos vivos del mismo número (aun de otro comercio) chocan; rechazo y prevalidación no ocupan el número", async () => {
        const s = await nuevaSerie();
        const [a, b, c, d] = await crearComprobantes(4);
        const bDeOtroComercio = (await crearComprobantes(1, { tenant: "B" }))[0];

        await prisma.intentoFacturaElectronica.create({ data: baseIntento(a, s, 77, "SOLICITANDO") });
        for (const estado of ["SOLICITANDO", "RESULTADO_INCIERTO", "AUTORIZADO", "INCONSISTENTE"] as const) {
          const e = await falla(() => prisma.intentoFacturaElectronica.create({ data: baseIntento(b, s, 77, estado) }));
          expect(esViolacionUnica(e), `${estado}: ${(e as Error).message}`).toBe(true);
        }
        // Otro comercio con el mismo CUIT/entorno/PV/tipo/número: también choca (FIS-D08 a nivel de la base)
        const ajeno = await falla(() => prisma.intentoFacturaElectronica.create({ data: baseIntento(bDeOtroComercio, s, 77, "RESULTADO_INCIERTO") }));
        expect(esViolacionUnica(ajeno)).toBe(true);
        expect(await prisma.intentoFacturaElectronica.count({ where: { CuitEmisor: CUIT_A, PuntoVenta: s.pv, CbteNumero: 77 } })).toBe(1);

        // Estados que NO ocupan número: se pueden repetir sobre ese mismo número
        await prisma.intentoFacturaElectronica.create({ data: baseIntento(c, s, 77, "RECHAZO_ARCA_CONFIRMADO") });
        await prisma.intentoFacturaElectronica.create({ data: baseIntento(d, s, 77, "ERROR_PREVALIDACION") });
        // Distinta serie (otro tipo, otro PV o entorno de producción): no choca
        await prisma.intentoFacturaElectronica.create({ data: { ...baseIntento(b, s, 77, "SOLICITANDO"), CbteTipo: 1 } });
        await prisma.intentoFacturaElectronica.create({ data: { ...baseIntento(b, s, 77, "SOLICITANDO", 2), EntornoProduccion: true } });

        // Si el vivo pasa a rechazo confirmado, el número queda libre para otro
        const vivo = await prisma.intentoFacturaElectronica.findFirstOrThrow({ where: { ComprobanteId: a.id } });
        await prisma.intentoFacturaElectronica.update({ where: { Id: vivo.Id }, data: { EstadoIntento: "RECHAZO_ARCA_CONFIRMADO" } });
        await prisma.intentoFacturaElectronica.create({ data: baseIntento(bDeOtroComercio, s, 77, "SOLICITANDO") });
      });

      it("CHECK: un intento vivo sin identidad completa no se puede guardar", async () => {
        const s = await nuevaSerie();
        const [a] = await crearComprobantes(1);
        for (const parcial of [{ CuitEmisor: null }, { EntornoProduccion: null }, { PuntoVenta: null }, { CbteTipo: null }, { CbteNumero: null }]) {
          const e = await falla(() => prisma.intentoFacturaElectronica.create({ data: { ...baseIntento(a, s, 88, "SOLICITANDO"), ...parcial } }));
          expect(esViolacionCheck(e), `${JSON.stringify(parcial)}: ${(e as Error).message}`).toBe(true);
        }
        // Un error de prevalidación sí puede no tener identidad
        await prisma.intentoFacturaElectronica.create({
          data: { ...baseIntento(a, s, 88, "ERROR_PREVALIDACION"), CuitEmisor: null, EntornoProduccion: null, PuntoVenta: null, CbteTipo: null, CbteNumero: null },
        });
      });

      it("FE autorizada: única por (CUIT, entorno, PV, tipo, número) entre comercios; las históricas sin CUIT, por (comercio, PV, tipo, número); los CHECK de la FE", async () => {
        const s = await nuevaSerie();
        const [a1, a2, a3, a4] = await crearComprobantes(4);
        const [b1, b2] = await crearComprobantes(2, { tenant: "B" });
        const datos = (c: Comp, extra: Record<string, unknown> = {}) =>
          ({
            TenantId: c.tenantId,
            ComprobanteId: c.id,
            SucursalId: c.sucursalId,
            CbteTipo: s.tipo,
            CbteNumero: 5,
            PuntoVenta: s.pv,
            Concepto: 1,
            DocTipo: 99,
            DocNro: "0",
            ImpTotal: 1000,
            ImpNeto: 826.45,
            ImpIva: 173.55,
            Estado: "AUTORIZADO",
            CAE: "70123456789012",
            CuitEmisor: CUIT_A,
            EntornoProduccion: false,
            ...extra,
          }) as Prisma.FacturaElectronicaUncheckedCreateInput;

        await prisma.facturaElectronica.create({ data: datos(a1) });
        // Mismo comercio y otro comercio con la misma identidad real: violación
        const mismo = await falla(() => prisma.facturaElectronica.create({ data: datos(a2) }));
        expect(esViolacionUnica(mismo), (mismo as Error).message).toBe(true);
        const otroComercio = await falla(() => prisma.facturaElectronica.create({ data: datos(b1) }));
        expect(esViolacionUnica(otroComercio), (otroComercio as Error).message).toBe(true);
        // Producción es otra serie; una FE no autorizada con el mismo número no cuenta
        await prisma.facturaElectronica.create({ data: datos(a2, { EntornoProduccion: true }) });
        await prisma.facturaElectronica.create({ data: datos(a3, { Estado: "PENDIENTE", CAE: null }) });
        await prisma.facturaElectronica.create({ data: datos(b1, { Estado: "RECHAZADO", CAE: null, CbteNumero: null }) });

        // Históricas (sin CUIT ni entorno): únicas dentro del comercio, no entre comercios
        await prisma.facturaElectronica.create({ data: datos(a4, { CuitEmisor: null, EntornoProduccion: null, CbteNumero: 6, PuntoVenta: 1 }) });
        const historica = await falla(async () =>
          prisma.facturaElectronica.create({
            data: datos((await crearComprobantes(1))[0], { CuitEmisor: null, EntornoProduccion: null, CbteNumero: 6, PuntoVenta: 1 }),
          }),
        );
        expect(esViolacionUnica(historica), (historica as Error).message).toBe(true);
        await prisma.facturaElectronica.create({ data: datos(b2, { CuitEmisor: null, EntornoProduccion: null, CbteNumero: 6, PuntoVenta: 1 }) });

        // CHECK: autorizada sin número; CUIT sin entorno
        const sinNumero = await falla(async () => prisma.facturaElectronica.create({ data: datos((await crearComprobantes(1))[0], { CbteNumero: null }) }));
        expect(esViolacionCheck(sinNumero), (sinNumero as Error).message).toBe(true);
        const mitad = await falla(async () => prisma.facturaElectronica.create({ data: datos((await crearComprobantes(1))[0], { EntornoProduccion: null, CbteNumero: 9 }) }));
        expect(esViolacionCheck(mitad), (mitad as Error).message).toBe(true);
      });

      it("el número de FE histórica `PENDIENTE` del mismo comercio sigue protegido: reservarNumero lo rechaza antes de llamar a ARCA", async () => {
        const s = await nuevaSerie();
        const [hist, nuevo] = await crearComprobantes(2);
        // Un PENDIENTE histórico con número 1 y sin CUIT ni entorno (sin intento)
        await prisma.facturaElectronica.create({
          data: {
            TenantId: hist.tenantId,
            ComprobanteId: hist.id,
            SucursalId: hist.sucursalId,
            CbteTipo: s.tipo,
            CbteNumero: 1,
            PuntoVenta: s.pv,
            Concepto: 1,
            DocTipo: 99,
            DocNro: "0",
            ImpTotal: 1000,
            ImpNeto: 826.45,
            ImpIva: 173.55,
            Estado: "PENDIENTE",
          },
        });
        const r = await emitir(nuevo);
        expect(r).toMatchObject({ success: false, motivo: "NUMERO_OCUPADO" });
        expect(ctrl.sim.solicitudesDe(s)).toHaveLength(0);
        expect(await feDe(nuevo.id)).toBeNull();
        // El lease se soltó y la reserva no quedó: la serie sigue usable
        expect(await serieDe(s)).toMatchObject({ LeaseOwner: null, ReservaActivaIntentoId: null });
      });
    });
  },
);
