/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Tests del monitor de cajas abiertas y de los consolidados (SPEC-CAJA-002 T08).
 * Prisma mockeado (cliente falso que responde por la forma del `where`) y la
 * autorización mockeada; el agregado financiero y `sesionCaja` son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AppErrorClass } from "@/lib/errors/types";
import { resolverAutorizacionCaja } from "./autorizacionCaja";
import {
  MAX_DIAS_PERIODO,
  construirConsolidado,
  consultaConsolidadoSchema,
  consultaMonitorSchema,
  listarCajasAbiertas,
  resolverAlcanceSupervision,
  resolverPeriodo,
} from "./consolidadoCaja";

vi.mock("./autorizacionCaja", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./autorizacionCaja")>()),
  resolverAutorizacionCaja: vi.fn(),
}));

const T = 1n;
const CENTRAL = 5n;
const NORTE = 6n;
const SUR = 7n;

const EFECTIVO = 1;
const TARJETA = 2;
const CTA_CTE = 4;
const TRANSF = 5;

const ANA = 10n;
const MARTIN = 11n;
const LUCIA = 12n;

const NOMBRES: Record<string, [string, string]> = {
  "10": ["Ana", "García"],
  "11": ["Martín", "Rodríguez"],
  "12": ["Lucía", "Pérez"],
};

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function usuario(id: bigint) {
  const nombre = NOMBRES[String(id)];
  return {
    Id: id,
    Nombre: `usuario${id}`,
    Persona_Empleado: nombre ? { Persona: { Nombre: nombre[0], Apellido: nombre[1] } } : null,
  };
}

/** Caja abierta de un titular. */
function cajaAbierta(id: bigint, titular: bigint, montoInicial: string, over: Record<string, unknown> = {}) {
  return {
    Id: id,
    TenantId: T,
    SucursalId: CENTRAL,
    UsuarioAperturaId: titular,
    MontoInicial: montoInicial,
    FechaApertura: new Date("2026-12-10T11:00:00.000Z"),
    FechaCierre: null,
    UsuarioCierreId: null,
    ModalidadCaja: "POR_USUARIO",
    EstaEliminado: false,
    Usuario_Caja_UsuarioAperturaIdToUsuario: usuario(titular),
    ...over,
  };
}

/** Caja cerrada con su arqueo guardado. */
function cajaCerrada(id: bigint, titular: bigint, over: Record<string, unknown> = {}) {
  return cajaAbierta(id, titular, "1000", {
    FechaCierre: new Date("2026-12-10T20:00:00.000Z"),
    UsuarioCierreId: titular,
    MontoCierre: "1290",
    EfectivoEsperadoCierre: "1300",
    DiferenciaCierre: "-10",
    MotivoDiferencia: "Faltante de vuelto",
    TipoCierre: "ORDINARIO",
    MotivoCierreExcepcional: null,
    ResumenFinancieroCierre: {
      filas: [
        { usuarioId: String(titular), usuarioNombre: "x", tipoPago: EFECTIVO, direccion: "ENTRADA", monto: "300.00" },
        { usuarioId: String(titular), usuarioNombre: "x", tipoPago: TARJETA, direccion: "ENTRADA", monto: "50.00" },
      ],
    },
    VersionResumenCierre: 1,
    Usuario_Caja_UsuarioCierreIdToUsuario: usuario(titular),
    ...over,
  });
}

/** Una FormaPago de un comprobante, con un Movimiento en la caja. */
function forma(
  id: bigint,
  tipoPago: number,
  monto: string,
  cajaId: bigint,
  over: { titular?: bigint; tipoMovimiento?: number; movimientos?: number; sucursalId?: bigint } = {},
) {
  const titular = over.titular ?? ANA;
  const movimiento = (n: number) => ({
    Id: id * 100n + BigInt(n),
    TenantId: T,
    CajaId: cajaId,
    SucursalId: over.sucursalId ?? CENTRAL,
    UsuarioId: titular,
    TipoMovimiento: over.tipoMovimiento ?? 1,
    Usuario: usuario(titular),
  });
  return {
    Id: id,
    TenantId: T,
    TipoPago: tipoPago,
    Monto: monto,
    Comprobante: {
      TipoComprobante: 2, // Factura B
      Movimiento: Array.from({ length: over.movimientos ?? 1 }, (_, n) => movimiento(n)),
    },
    Gasto: null,
  };
}

/** Una FormaPago de un gasto (siempre SALIDA). */
function formaGasto(id: bigint, tipoPago: number, monto: string, cajaId: bigint, titular: bigint = MARTIN) {
  return {
    Id: id,
    TenantId: T,
    TipoPago: tipoPago,
    Monto: monto,
    Comprobante: null,
    Gasto: {
      Id: id * 10n,
      TenantId: T,
      CajaId: cajaId,
      SucursalId: CENTRAL,
      UsuarioId: titular,
      EstaEliminado: false,
      Usuario: usuario(titular),
    },
  };
}

interface Escenario {
  abiertas?: any[];
  candidatasB?: { Id: bigint; SucursalId: bigint }[];
  cerradas?: any[];
  formasA?: any[];
  formasB?: any[];
  ultimaMovimiento?: { CajaId: bigint; _max: { Fecha: Date | null } }[];
  ultimaGasto?: { CajaId: bigint; _max: { Fecha: Date | null } }[];
  sucursales?: { Id: bigint; Nombre: string }[];
  asignadas?: { SucursalId: bigint; Sucursal: { Id: bigint; Nombre: string } }[];
}

/** Cliente falso: cada consulta responde según la forma de su `where`. */
function crearDb(e: Escenario = {}) {
  return {
    caja: {
      findMany: vi.fn(async ({ where }: any) => {
        if (where.FechaCierre === null) return e.abiertas ?? []; // A
        if (where.OR) return e.candidatasB ?? []; // B
        return e.cerradas ?? []; // C
      }),
    },
    formaPago: {
      findMany: vi.fn(async ({ where }: any) => {
        const conFecha = !!where.OR[1].Gasto.Fecha;
        return conFecha ? (e.formasB ?? []) : (e.formasA ?? []);
      }),
    },
    movimiento: { groupBy: vi.fn(async () => e.ultimaMovimiento ?? []) },
    gasto: { groupBy: vi.fn(async () => e.ultimaGasto ?? []) },
    movimientoRendicion: { findMany: async () => [], groupBy: async () => [] },
    sucursal: { findMany: vi.fn(async () => e.sucursales ?? []) },
    usuarioSucursal: { findMany: vi.fn(async () => e.asignadas ?? []) },
    $executeRaw: vi.fn(async () => 0),
  };
}

type AutorizacionFalsa = Partial<{
  usuarioActivo: boolean;
  esAdministrador: boolean;
  esSuperAdmin: boolean;
  permisos: string[];
  operarCaja: boolean;
}>;

/** Autorización por usuario; los que no figuran son cajeros habilitados. */
function autorizar(porUsuario: Record<string, AutorizacionFalsa> = {}, base: AutorizacionFalsa = {}) {
  vi.mocked(resolverAutorizacionCaja).mockImplementation((async (_tx: unknown, p: { usuarioId: bigint }) => ({
    usuarioActivo: true,
    esAdministrador: false,
    esSuperAdmin: false,
    permisos: [],
    operarCaja: true,
    ...base,
    ...porUsuario[String(p.usuarioId)],
  })) as never);
}

const CENTRAL_ALCANCE = { id: CENTRAL, nombre: "Casa Central" };
const NORTE_ALCANCE = { id: NORTE, nombre: "Sucursal Norte" };

const PERIODO = {
  desde: new Date("2026-12-10T03:00:00.000Z"),
  hasta: new Date("2026-12-11T03:00:00.000Z"),
};

async function rechazo(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("debía rechazar y resolvió");
}

beforeEach(() => {
  vi.resetAllMocks();
  autorizar();
});

// ---------------------------------------------------------------------------
// Parámetros
// ---------------------------------------------------------------------------

describe("parámetros de las rutas", () => {
  it("monitor: ids como BigInt; vacíos o ausentes son 'sin filtro'", () => {
    expect(consultaMonitorSchema.parse({ sucursalId: "5", responsableId: " 10 " })).toEqual({
      sucursalId: 5n,
      responsableId: 10n,
    });
    expect(consultaMonitorSchema.parse({ sucursalId: null, responsableId: "" })).toEqual({});
  });

  it("monitor: un id que no es entero positivo se rechaza", () => {
    for (const malo of ["0", "-1", "abc", "1.5", "5; DROP"]) {
      expect(consultaMonitorSchema.safeParse({ sucursalId: malo }).success).toBe(false);
    }
  });

  it("consolidado: acepta sucursal y fechas como texto", () => {
    expect(
      consultaConsolidadoSchema.parse({ sucursalId: "5", desde: "2026-12-01", hasta: null }),
    ).toEqual({ sucursalId: 5n, desde: "2026-12-01" });
  });
});

describe("resolverPeriodo (hora Argentina)", () => {
  it("sin fechas: hoy en Argentina, aunque en UTC ya sea el día siguiente", () => {
    // 10/12 02:00 UTC = 9/12 23:00 en Argentina
    const p = resolverPeriodo({}, new Date("2026-12-10T02:00:00.000Z"));
    expect(p.desde.toISOString()).toBe("2026-12-09T03:00:00.000Z");
    expect(p.hasta.toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("YYYY-MM-DD: 'hasta' incluye TODO ese día (límite exclusivo a las 00:00 del siguiente)", () => {
    const p = resolverPeriodo({ desde: "2026-12-01", hasta: "2026-12-10" });
    expect(p.desde.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(p.hasta.toISOString()).toBe("2026-12-11T03:00:00.000Z");
  });

  it("fecha-hora completa en 'hasta': se respeta (inclusive)", () => {
    const p = resolverPeriodo({ desde: "2026-12-10", hasta: "2026-12-10T15:00:00.000Z" });
    expect(p.hasta.toISOString()).toBe("2026-12-10T15:00:00.001Z");
  });

  it("sólo 'desde' o sólo 'hasta': ese día", () => {
    const soloDesde = resolverPeriodo({ desde: "2026-12-05" });
    expect(soloDesde.desde.toISOString()).toBe("2026-12-05T03:00:00.000Z");
    expect(soloDesde.hasta.toISOString()).toBe("2026-12-06T03:00:00.000Z");

    const soloHasta = resolverPeriodo({ hasta: "2026-12-05" });
    expect(soloHasta.desde.toISOString()).toBe("2026-12-05T03:00:00.000Z");
    expect(soloHasta.hasta.toISOString()).toBe("2026-12-06T03:00:00.000Z");
  });

  it("fecha inválida, rango invertido o más de 366 días: 400", () => {
    for (const filtros of [
      { desde: "ayer" },
      { hasta: "2026-13-45x" },
      { desde: "2026-12-10", hasta: "2026-12-01" },
      { desde: "2025-01-01", hasta: "2026-12-10" },
    ]) {
      expect(() => resolverPeriodo(filtros)).toThrow(AppErrorClass);
      try {
        resolverPeriodo(filtros);
      } catch (e) {
        expect((e as AppErrorClass).statusCode).toBe(400);
      }
    }
    expect(MAX_DIAS_PERIODO).toBe(366);
  });
});

// ---------------------------------------------------------------------------
// Alcance (escenarios 26 y 28)
// ---------------------------------------------------------------------------

describe("resolverAlcanceSupervision", () => {
  const params = { tenantId: 1, usuarioId: 99 };

  it("ADMINISTRADOR ve todas las sucursales del comercio, con cierre excepcional", async () => {
    autorizar({}, { esAdministrador: true });
    const db = crearDb({
      sucursales: [
        { Id: NORTE, Nombre: "Sucursal Norte" },
        { Id: CENTRAL, Nombre: "Casa Central" },
      ],
    });

    const alcance = await resolverAlcanceSupervision(db as never, params);

    expect(alcance.alcanceTotal).toBe(true);
    expect(alcance.cierreExcepcional).toBe(true);
    expect(alcance.sucursales.map((s) => s.nombre)).toEqual(["Casa Central", "Sucursal Norte"]);
    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({ TenantId: T });
    expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });

  it("SUPERADMIN tiene el mismo alcance que ADMINISTRADOR", async () => {
    autorizar({}, { esSuperAdmin: true });
    const db = crearDb({ sucursales: [{ Id: CENTRAL, Nombre: "Casa Central" }] });

    const alcance = await resolverAlcanceSupervision(db as never, params);

    expect(alcance.alcanceTotal).toBe(true);
    expect(alcance.cierreExcepcional).toBe(true);
  });

  it("ADMINISTRADOR pide una sucursal que no es del comercio: 404", async () => {
    autorizar({}, { esAdministrador: true });
    const db = crearDb({ sucursales: [] });

    const e = await rechazo(
      resolverAlcanceSupervision(db as never, { ...params, sucursalSolicitada: 999n }),
    );

    expect(e.statusCode).toBe(404);
    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({ TenantId: T, Id: 999n });
  });

  it("supervisor (page+get): sólo las sucursales asignadas en UsuarioSucursal", async () => {
    autorizar({}, { permisos: ["caja_supervision:page", "caja_supervision:get"] });
    const db = crearDb({
      asignadas: [
        { SucursalId: CENTRAL, Sucursal: { Id: CENTRAL, Nombre: "Casa Central" } },
        { SucursalId: NORTE, Sucursal: { Id: NORTE, Nombre: "Sucursal Norte" } },
      ],
    });

    const alcance = await resolverAlcanceSupervision(db as never, params);

    expect(alcance.alcanceTotal).toBe(false);
    expect(alcance.sucursales.map((s) => s.id)).toEqual([CENTRAL, NORTE]);
    expect(alcance.cierreExcepcional).toBe(false);
    expect(db.sucursal.findMany).not.toHaveBeenCalled();
    expect(db.usuarioSucursal.findMany.mock.calls[0][0].where).toMatchObject({
      UsuarioId: 99n,
      TenantId: T,
      Sucursal: { EstaEliminado: false, TenantId: T },
    });
  });

  it("supervisor con page+get+set puede el cierre excepcional", async () => {
    autorizar(
      {},
      { permisos: ["caja_supervision:page", "caja_supervision:get", "caja_supervision:set"] },
    );
    const db = crearDb({ asignadas: [] });

    expect((await resolverAlcanceSupervision(db as never, params)).cierreExcepcional).toBe(true);
  });

  it("supervisor pide una sucursal que no tiene asignada: 403 (esc. 26)", async () => {
    autorizar({}, { permisos: ["caja_supervision:page", "caja_supervision:get"] });
    const db = crearDb({
      asignadas: [{ SucursalId: CENTRAL, Sucursal: { Id: CENTRAL, Nombre: "Casa Central" } }],
    });

    const e = await rechazo(
      resolverAlcanceSupervision(db as never, { ...params, sucursalSolicitada: NORTE }),
    );

    expect(e.statusCode).toBe(403);
  });

  it("supervisor pide una sucursal asignada: sólo esa", async () => {
    autorizar({}, { permisos: ["caja_supervision:page", "caja_supervision:get"] });
    const db = crearDb({
      asignadas: [
        { SucursalId: CENTRAL, Sucursal: { Id: CENTRAL, Nombre: "Casa Central" } },
        { SucursalId: NORTE, Sucursal: { Id: NORTE, Nombre: "Sucursal Norte" } },
      ],
    });

    const alcance = await resolverAlcanceSupervision(db as never, {
      ...params,
      sucursalSolicitada: NORTE,
    });

    expect(alcance.sucursales).toEqual([NORTE_ALCANCE]);
  });

  it("sólo caja:get no ve cajas ajenas: 403 sin tocar cajas ni sucursales", async () => {
    autorizar({}, { permisos: ["caja:page", "caja:get", "caja:set"] });
    const db = crearDb();

    const e = await rechazo(resolverAlcanceSupervision(db as never, params));

    expect(e.statusCode).toBe(403);
    expect(db.sucursal.findMany).not.toHaveBeenCalled();
    expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("sólo caja_supervision:page o sólo :set no alcanzan", async () => {
    for (const permisos of [
      ["caja_supervision:page"],
      ["caja_supervision:get"],
      ["caja_supervision:page", "caja_supervision:set"],
    ]) {
      autorizar({}, { permisos });
      const e = await rechazo(resolverAlcanceSupervision(crearDb() as never, params));
      expect(e.statusCode).toBe(403);
    }
  });

  it("usuario bloqueado o inexistente en la base: 403, aunque diga ser administrador", async () => {
    autorizar({}, { usuarioActivo: false, esAdministrador: true });

    const e = await rechazo(resolverAlcanceSupervision(crearDb() as never, params));

    expect(e.statusCode).toBe(403);
  });

  it("lee la autorización sin locks (el cliente que recibe no puede tomarlos)", async () => {
    autorizar({}, { esAdministrador: true });
    const db = crearDb({ sucursales: [{ Id: CENTRAL, Nombre: "Casa Central" }] });

    await resolverAlcanceSupervision(db as never, params);

    const cliente = vi.mocked(resolverAutorizacionCaja).mock.calls[0][0] as any;
    expect(cliente).not.toBe(db);
    expect(await cliente.$executeRaw(["lock"])).toBe(0);
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Monitor (escenario 26)
// ---------------------------------------------------------------------------

describe("listarCajasAbiertas (monitor)", () => {
  /** Casa Central: Ana, Martín y Lucía con las cajas del ejemplo de la spec. */
  const escenarioCentral = (): Escenario => ({
    abiertas: [
      cajaAbierta(201n, ANA, "20000"),
      cajaAbierta(202n, MARTIN, "15000", {
        FechaApertura: new Date("2026-12-10T11:05:00.000Z"),
      }),
      cajaAbierta(203n, LUCIA, "10000"),
    ],
    formasA: [
      forma(1n, EFECTIVO, "105000", 201n, { titular: ANA }),
      forma(2n, EFECTIVO, "80000", 202n, { titular: MARTIN }),
      formaGasto(3n, EFECTIVO, "10000", 202n),
      forma(4n, EFECTIVO, "50000", 203n, { titular: LUCIA }),
    ],
  });

  it("devuelve titular, sucursal, modalidad, apertura, fondo, flujos y esperado de cada caja", async () => {
    const db = crearDb(escenarioCentral());

    const cajas = await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
    });

    expect(cajas).toHaveLength(3);
    expect(cajas[0]).toMatchObject({
      id: 201,
      sucursalId: 5,
      sucursalNombre: "Casa Central",
      titular: { id: 10, nombre: "Ana García" },
      modalidad: "POR_USUARIO",
      fechaApertura: "2026-12-10T11:00:00.000Z",
      estado: "ACTIVA",
      fondoInicial: 20000,
      entradasEfectivo: 105000,
      salidasEfectivo: 0,
      efectivoEsperado: 125000,
      integro: true,
      inconsistencias: 0,
    });
    expect(cajas[1]).toMatchObject({
      titular: { id: 11, nombre: "Martín Rodríguez" },
      fondoInicial: 15000,
      entradasEfectivo: 80000,
      salidasEfectivo: 10000,
      efectivoEsperado: 85000,
    });
    expect(cajas[2].efectivoEsperado).toBe(60000);
  });

  it("totales por medio, cuenta corriente aparte y ni tarjeta ni transferencia inflan el efectivo esperado (esc. 38)", async () => {
    const db = crearDb({
      abiertas: [cajaAbierta(201n, ANA, "1000")],
      formasA: [
        forma(1n, EFECTIVO, "500", 201n),
        forma(2n, TARJETA, "300", 201n),
        forma(3n, TRANSF, "200", 201n),
        forma(4n, CTA_CTE, "700", 201n),
        formaGasto(5n, TARJETA, "50", 201n, ANA),
      ],
    });

    const [caja] = await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
    });

    expect(caja.efectivoEsperado).toBe(1500);
    expect(caja.totalesPorMedio).toEqual([
      { tipoPago: EFECTIVO, entradas: 500, salidas: 0, neto: 500 },
      { tipoPago: TARJETA, entradas: 300, salidas: 50, neto: 250 },
      { tipoPago: TRANSF, entradas: 200, salidas: 0, neto: 200 },
    ]);
    expect(caja.cuentaCorriente).toEqual({ creditoOtorgado: 700, creditoRecibido: 0, cantidad: 1 });
  });

  it("una sola lectura de filas monetarias para todas las cajas (sin N+1)", async () => {
    const db = crearDb(escenarioCentral());

    await listarCajasAbiertas(db as never, { tenantId: 1, sucursales: [CENTRAL_ALCANCE] });

    expect(db.formaPago.findMany).toHaveBeenCalledTimes(1);
    const { where } = db.formaPago.findMany.mock.calls[0][0];
    expect(where.OR[0].Comprobante.Movimiento.some.CajaId).toEqual({ in: [201n, 202n, 203n] });
    expect(db.caja.findMany).toHaveBeenCalledTimes(1);
    expect(db.movimiento.groupBy).toHaveBeenCalledTimes(1);
    expect(db.gasto.groupBy).toHaveBeenCalledTimes(1);
  });

  it("busca sólo cajas abiertas del comercio y de las sucursales del alcance", async () => {
    const db = crearDb(escenarioCentral());

    await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE, NORTE_ALCANCE],
    });

    expect(db.caja.findMany.mock.calls[0][0].where).toEqual({
      TenantId: T,
      SucursalId: { in: [CENTRAL, NORTE] },
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    });
  });

  it("el filtro por responsable se suma al alcance", async () => {
    const db = crearDb(escenarioCentral());

    await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
      responsableId: ANA,
    });

    expect(db.caja.findMany.mock.calls[0][0].where).toMatchObject({
      SucursalId: { in: [CENTRAL] },
      UsuarioAperturaId: ANA,
    });
  });

  it("sin sucursales en el alcance no consulta nada", async () => {
    const db = crearDb(escenarioCentral());

    expect(await listarCajasAbiertas(db as never, { tenantId: 1, sucursales: [] })).toEqual([]);
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("sin cajas abiertas no lee filas ni actividad", async () => {
    const db = crearDb({ abiertas: [] });

    expect(
      await listarCajasAbiertas(db as never, { tenantId: 1, sucursales: [CENTRAL_ALCANCE] }),
    ).toEqual([]);
    expect(db.formaPago.findMany).not.toHaveBeenCalled();
    expect(db.movimiento.groupBy).not.toHaveBeenCalled();
  });

  it("estado SUSPENDIDA: el titular ya no puede operar; las demás cajas siguen ACTIVAS", async () => {
    autorizar({ [String(MARTIN)]: { operarCaja: false } });
    const db = crearDb(escenarioCentral());

    const cajas = await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
    });

    expect(cajas.map((c) => [c.titular.id, c.estado])).toEqual([
      [10, "ACTIVA"],
      [11, "SUSPENDIDA"],
      [12, "ACTIVA"],
    ]);
  });

  it("estado de cada titular en SU sucursal, leído sin locks y una vez por par", async () => {
    const db = crearDb({
      abiertas: [
        cajaAbierta(201n, ANA, "0"),
        cajaAbierta(202n, ANA, "0", { SucursalId: NORTE }),
        cajaAbierta(203n, MARTIN, "0"),
      ],
    });

    await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE, NORTE_ALCANCE],
    });

    const llamadas = vi.mocked(resolverAutorizacionCaja).mock.calls.map(([, p]) => [
      p.usuarioId,
      p.sucursalId,
    ]);
    expect(llamadas).toHaveLength(3);
    expect(llamadas).toEqual(
      expect.arrayContaining([
        [ANA, CENTRAL],
        [ANA, NORTE],
        [MARTIN, CENTRAL],
      ]),
    );
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });

  it("última actividad: el último movimiento o gasto; sin ninguno, la apertura", async () => {
    const db = crearDb({
      abiertas: [cajaAbierta(201n, ANA, "0"), cajaAbierta(202n, MARTIN, "0"), cajaAbierta(203n, LUCIA, "0")],
      ultimaMovimiento: [
        { CajaId: 201n, _max: { Fecha: new Date("2026-12-10T15:00:00.000Z") } },
        { CajaId: 202n, _max: { Fecha: new Date("2026-12-10T13:00:00.000Z") } },
      ],
      ultimaGasto: [{ CajaId: 202n, _max: { Fecha: new Date("2026-12-10T14:30:00.000Z") } }],
    });

    const cajas = await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
    });

    expect(cajas.map((c) => c.ultimaActividad)).toEqual([
      "2026-12-10T15:00:00.000Z",
      "2026-12-10T14:30:00.000Z",
      "2026-12-10T11:00:00.000Z",
    ]);
  });

  it("un pago asociado a dos cajas queda fuera de las dos y se informa como inconsistencia", async () => {
    const dosCajas = forma(1n, EFECTIVO, "100", 201n, { titular: ANA, movimientos: 1 });
    dosCajas.Comprobante.Movimiento.push({
      ...dosCajas.Comprobante.Movimiento[0],
      Id: 999n,
      CajaId: 202n,
    });
    const db = crearDb({
      abiertas: [cajaAbierta(201n, ANA, "0"), cajaAbierta(202n, MARTIN, "0")],
      formasA: [dosCajas],
    });

    const cajas = await listarCajasAbiertas(db as never, {
      tenantId: 1,
      sucursales: [CENTRAL_ALCANCE],
    });

    for (const caja of cajas) {
      expect(caja.integro).toBe(false);
      expect(caja.inconsistencias).toBe(1);
      expect(caja.efectivoEsperado).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Consolidado (escenarios 27, 28, 29, 37 y 38)
// ---------------------------------------------------------------------------

describe("construirConsolidado", () => {
  const central = (e: Escenario = {}) => ({
    abiertas: [
      cajaAbierta(201n, ANA, "20000"),
      cajaAbierta(202n, MARTIN, "15000"),
      cajaAbierta(203n, LUCIA, "10000"),
    ],
    formasA: [
      forma(1n, EFECTIVO, "105000", 201n, { titular: ANA }),
      forma(2n, EFECTIVO, "80000", 202n, { titular: MARTIN }),
      formaGasto(3n, EFECTIVO, "10000", 202n),
      forma(4n, EFECTIVO, "50000", 203n, { titular: LUCIA }),
    ],
    ...e,
  });

  const armar = (db: ReturnType<typeof crearDb>, sucursales = [CENTRAL_ALCANCE], pedida = true) =>
    construirConsolidado(db as never, {
      tenantId: 1,
      sucursales,
      periodo: PERIODO,
      sucursalPedida: pedida,
    });

  it("bloque A (esc. 27): $270.000 de efectivo esperado, desglosado por sesión", async () => {
    const consolidado = await armar(crearDb(central()));

    const a = consolidado.cajasAbiertas;
    expect(a.cajas.map((c) => c.efectivoEsperado)).toEqual([125000, 85000, 60000]);
    expect(a.total).toMatchObject({
      cantidad: 3,
      fondoInicial: 45000,
      entradasEfectivo: 235000,
      salidasEfectivo: 10000,
      efectivoEsperado: 270000,
      totalCaja: 270000,
    });
    expect(a.porSucursal).toEqual([
      expect.objectContaining({
        sucursalId: 5,
        sucursalNombre: "Casa Central",
        cantidad: 3,
        efectivoEsperado: 270000,
      }),
    ]);
  });

  it("bloque A: la cuenta corriente va aparte como crédito y no entra al total de caja", async () => {
    const consolidado = await armar(
      crearDb(
        central({
          formasA: [forma(1n, EFECTIVO, "100", 201n), forma(2n, CTA_CTE, "900", 201n)],
        }),
      ),
    );

    expect(consolidado.cajasAbiertas.total.totalCaja).toBe(45100);
    expect(consolidado.cajasAbiertas.total.cuentaCorriente).toEqual({
      creditoOtorgado: 900,
      creditoRecibido: 0,
    });
  });

  it("consolidado por comercio: una entrada por sucursal autorizada, con ceros donde no hay cajas", async () => {
    const consolidado = await armar(crearDb(central()), [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

    expect(consolidado.alcance).toEqual({
      todasLasAutorizadas: true,
      sucursales: [
        { id: 5, nombre: "Casa Central" },
        { id: 6, nombre: "Sucursal Norte" },
      ],
    });
    expect(consolidado.cajasAbiertas.porSucursal.map((s) => [s.sucursalId, s.cantidad])).toEqual([
      [5, 3],
      [6, 0],
    ]);
    expect(consolidado.flujosPeriodo.porSucursal.map((s) => s.sucursalId)).toEqual([5, 6]);
    expect(consolidado.arqueosCerrados.porSucursal.map((s) => s.sucursalId)).toEqual([5, 6]);
  });

  it("sólo las sucursales del alcance entran a las consultas (esc. 28)", async () => {
    const db = crearDb(central());

    await armar(db, [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

    const wheres = db.caja.findMany.mock.calls.map(([arg]: any) => arg.where);
    expect(wheres).toHaveLength(3);
    for (const where of wheres) {
      expect(where.TenantId).toBe(T);
      expect(where.SucursalId).toEqual({ in: [CENTRAL, NORTE] }); // nunca SUR
      expect(where.EstaEliminado).toBe(false);
    }
    expect(JSON.stringify(wheres, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(
      String(SUR),
    );
  });

  it("sin sucursales no consulta ninguna caja", async () => {
    const db = crearDb(central());

    const consolidado = await armar(db, [], false);

    expect(db.caja.findMany).not.toHaveBeenCalled();
    expect(consolidado.cajasAbiertas.total.cantidad).toBe(0);
    expect(consolidado.flujosPeriodo.total.cantidadFormasPago).toBe(0);
    expect(consolidado.arqueosCerrados.arqueos).toEqual([]);
  });

  it("una consulta de filas monetarias por bloque (A y B), sin N+1", async () => {
    const db = crearDb(
      central({
        candidatasB: [
          { Id: 201n, SucursalId: CENTRAL },
          { Id: 202n, SucursalId: CENTRAL },
          { Id: 203n, SucursalId: CENTRAL },
        ],
      }),
    );

    await armar(db);

    expect(db.formaPago.findMany).toHaveBeenCalledTimes(2);
    const [a, b] = ["A", "B"].map((bloque) =>
      db.formaPago.findMany.mock.calls
        .map(([arg]: any) => arg.where)
        .find((w: any) => !!w.OR[1].Gasto.Fecha === (bloque === "B")),
    );
    expect(a.OR[1].Gasto.Fecha).toBeUndefined();
    expect(b.OR[1].Gasto.Fecha).toEqual({ gte: PERIODO.desde, lt: PERIODO.hasta });
    expect(b.OR[0].Comprobante.Movimiento.some.Fecha).toEqual({
      gte: PERIODO.desde,
      lt: PERIODO.hasta,
    });
  });

  describe("bloque B: flujos del período (esc. 29, 37)", () => {
    const conB = (formasB: any[], over: Escenario = {}) =>
      crearDb({
        abiertas: [],
        candidatasB: [
          { Id: 201n, SucursalId: CENTRAL },
          { Id: 301n, SucursalId: NORTE },
        ],
        formasB,
        ...over,
      });

    it("busca las cajas que estuvieron abiertas en el período, abiertas o cerradas", async () => {
      const db = conB([]);

      await armar(db, [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

      const where = db.caja.findMany.mock.calls
        .map(([arg]: any) => arg.where)
        .find((w: any) => w.OR);
      expect(where).toEqual({
        TenantId: T,
        SucursalId: { in: [CENTRAL, NORTE] },
        EstaEliminado: false,
        FechaApertura: { lt: PERIODO.hasta },
        OR: [{ FechaCierre: null }, { FechaCierre: { gte: PERIODO.desde } }],
      });
    });

    it("pagos mixtos y varias líneas del mismo medio: cada FormaPago.Id suma una vez", async () => {
      const db = conB([
        forma(1n, EFECTIVO, "60", 201n),
        forma(2n, TARJETA, "40", 201n),
        // dos líneas iguales de transferencia en la misma operación: dos pagos
        forma(3n, TRANSF, "25", 201n),
        forma(4n, TRANSF, "25", 201n),
        // la misma FormaPago traída dos veces por join (dos Movimientos idénticos)
        forma(5n, EFECTIVO, "10", 201n, { movimientos: 2 }),
        formaGasto(6n, EFECTIVO, "15", 201n, ANA),
      ]);

      const { flujosPeriodo } = await armar(db);

      expect(flujosPeriodo.total).toMatchObject({
        cantidadFormasPago: 6,
        entradas: 160,
        salidas: 15,
        neto: 145,
        efectivoNeto: 55,
        inconsistencias: 0,
      });
      expect(flujosPeriodo.total.porMedio).toEqual([
        { tipoPago: EFECTIVO, entradas: 70, salidas: 15, neto: 55 },
        { tipoPago: TARJETA, entradas: 40, salidas: 0, neto: 40 },
        { tipoPago: TRANSF, entradas: 50, salidas: 0, neto: 50 },
      ]);
    });

    it("el fondo inicial no es ingreso del período", async () => {
      const db = conB([forma(1n, EFECTIVO, "100", 201n)], {
        abiertas: [cajaAbierta(201n, ANA, "50000")],
        formasA: [forma(1n, EFECTIVO, "100", 201n)],
      });

      const consolidado = await armar(db);

      expect(consolidado.flujosPeriodo.total.entradas).toBe(100);
      expect(consolidado.flujosPeriodo.total.efectivoNeto).toBe(100);
      // en el bloque A sí está: es efectivo en la caja, no ingreso comercial
      expect(consolidado.cajasAbiertas.total.efectivoEsperado).toBe(50100);
    });

    it("cuenta corriente aparte y por sucursal; el dinero se reparte por la sucursal de su caja", async () => {
      const db = conB([
        forma(1n, EFECTIVO, "100", 201n),
        forma(2n, CTA_CTE, "300", 201n),
        forma(3n, TARJETA, "70", 301n, { sucursalId: NORTE }),
      ]);

      const { flujosPeriodo } = await armar(db, [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

      const [centralB, norteB] = flujosPeriodo.porSucursal;
      expect(centralB).toMatchObject({ sucursalId: 5, entradas: 100 });
      expect(centralB.cuentaCorriente).toEqual({
        creditoOtorgado: 300,
        creditoRecibido: 0,
        cantidad: 1,
      });
      expect(norteB).toMatchObject({ sucursalId: 6, entradas: 70, efectivoNeto: 0 });
      expect(flujosPeriodo.total.entradas).toBe(170);
      expect(flujosPeriodo.total.cuentaCorriente.creditoOtorgado).toBe(300);
    });

    it("un pago asociado a dos cajas no suma en ninguna y cuenta una inconsistencia", async () => {
      const dosCajas = forma(1n, EFECTIVO, "100", 201n);
      dosCajas.Comprobante.Movimiento.push({
        ...dosCajas.Comprobante.Movimiento[0],
        Id: 999n,
        CajaId: 301n,
        SucursalId: NORTE,
      });
      const db = conB([dosCajas, forma(2n, EFECTIVO, "40", 201n)]);

      const { flujosPeriodo } = await armar(db, [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

      expect(flujosPeriodo.total.entradas).toBe(40);
      expect(flujosPeriodo.total.inconsistencias).toBe(1);
    });

    it("la misma FormaPago.Id en más de una caja cuenta una sola vez", async () => {
      // Dos cajas coherentes que, por un dato roto, leen el mismo Id: no se duplica.
      const db = conB([forma(1n, EFECTIVO, "100", 201n)], {
        candidatasB: [
          { Id: 201n, SucursalId: CENTRAL },
          { Id: 202n, SucursalId: CENTRAL },
        ],
      });

      const { flujosPeriodo } = await armar(db);

      expect(flujosPeriodo.total.cantidadFormasPago).toBe(1);
      expect(flujosPeriodo.total.entradas).toBe(100);
    });

    it("sin flujos en el período: todo en cero", async () => {
      const { flujosPeriodo } = await armar(conB([]));

      expect(flujosPeriodo.total).toEqual({
        cantidadFormasPago: 0,
        entradas: 0,
        salidas: 0,
        neto: 0,
        efectivoNeto: 0,
        porMedio: [],
        cuentaCorriente: { creditoOtorgado: 0, creditoRecibido: 0, cantidad: 0 },
        inconsistencias: 0,
      });
    });
  });

  describe("bloque C: arqueos cerrados guardados (esc. 29, 36)", () => {
    it("busca las cajas cerradas con FechaCierre en el período", async () => {
      const db = crearDb({ cerradas: [] });

      await armar(db);

      const where = db.caja.findMany.mock.calls
        .map(([arg]: any) => arg.where)
        .find((w: any) => w.FechaCierre && w.FechaCierre.gte);
      expect(where).toEqual({
        TenantId: T,
        SucursalId: { in: [CENTRAL] },
        EstaEliminado: false,
        FechaCierre: { gte: PERIODO.desde, lt: PERIODO.hasta },
      });
    });

    it("devuelve los valores guardados al cerrar, sin recalcular", async () => {
      const db = crearDb({ cerradas: [cajaCerrada(101n, ANA)] });

      const { arqueosCerrados } = await armar(db);

      expect(arqueosCerrados.arqueos).toEqual([
        {
          cajaId: 101,
          sucursalId: 5,
          sucursalNombre: "Casa Central",
          titular: { id: 10, nombre: "Ana García" },
          usuarioCierre: { id: 10, nombre: "Ana García" },
          modalidad: "POR_USUARIO",
          fechaApertura: "2026-12-10T11:00:00.000Z",
          fechaCierre: "2026-12-10T20:00:00.000Z",
          fondoInicial: 1000,
          efectivoEsperado: 1300,
          montoContado: 1290,
          diferencia: -10,
          motivoDiferencia: "Faltante de vuelto",
          tipoCierre: "ORDINARIO",
          motivoCierreExcepcional: null,
          snapshot: "V1",
          legacy: false,
          totalesPorMedio: [
            { tipoPago: EFECTIVO, entradas: 300, salidas: 0, neto: 300 },
            { tipoPago: TARJETA, entradas: 50, salidas: 0, neto: 50 },
          ],
        },
      ]);
      // los arqueos cerrados no leen el ledger: sin cajas abiertas ni candidatas, no hay lectura de filas
      expect(db.formaPago.findMany).not.toHaveBeenCalled();
    });

    it("cierre excepcional: conserva titular y usuario de cierre distintos, con su motivo", async () => {
      const db = crearDb({
        cerradas: [
          cajaCerrada(101n, ANA, {
            UsuarioCierreId: LUCIA,
            Usuario_Caja_UsuarioCierreIdToUsuario: usuario(LUCIA),
            TipoCierre: "EXCEPCIONAL",
            MotivoCierreExcepcional: "Titular suspendido",
          }),
        ],
      });

      const [arqueo] = (await armar(db)).arqueosCerrados.arqueos;

      expect(arqueo.titular.id).toBe(10);
      expect(arqueo.usuarioCierre).toEqual({ id: 12, nombre: "Lucía Pérez" });
      expect(arqueo.tipoCierre).toBe("EXCEPCIONAL");
      expect(arqueo.motivoCierreExcepcional).toBe("Titular suspendido");
    });

    it("cierre anterior al snapshot: marcado legacy, sin desglose y sin inventar el arqueo", async () => {
      const db = crearDb({
        cerradas: [
          cajaCerrada(102n, ANA, {
            EfectivoEsperadoCierre: null,
            DiferenciaCierre: null,
            MotivoDiferencia: null,
            TipoCierre: null,
            ResumenFinancieroCierre: null,
            VersionResumenCierre: null,
          }),
        ],
      });

      const [arqueo] = (await armar(db)).arqueosCerrados.arqueos;

      expect(arqueo).toMatchObject({
        legacy: true,
        snapshot: "LEGACY",
        efectivoEsperado: null,
        diferencia: null,
        tipoCierre: null,
        totalesPorMedio: null,
        montoContado: 1290,
        fondoInicial: 1000,
      });
    });

    it("snapshot de una versión desconocida o dañado: se marca y el consolidado sigue", async () => {
      const db = crearDb({
        cerradas: [
          cajaCerrada(103n, ANA, { VersionResumenCierre: 9 }),
          cajaCerrada(104n, ANA, { ResumenFinancieroCierre: { filas: "roto" } }),
        ],
      });

      const { arqueosCerrados } = await armar(db);

      expect(arqueosCerrados.arqueos.map((a) => [a.snapshot, a.legacy])).toEqual([
        ["NO_SOPORTADO", false],
        ["INVALIDO", false],
      ]);
    });

    it("totales: suma lo guardado, cuenta los legacy y los agrupa por sucursal", async () => {
      const db = crearDb({
        cerradas: [
          cajaCerrada(101n, ANA),
          cajaCerrada(102n, MARTIN, {
            MontoCierre: "2000",
            EfectivoEsperadoCierre: "2000",
            DiferenciaCierre: "0",
            MotivoDiferencia: null,
          }),
          cajaCerrada(103n, LUCIA, {
            EfectivoEsperadoCierre: null,
            DiferenciaCierre: null,
            ResumenFinancieroCierre: null,
            VersionResumenCierre: null,
            SucursalId: NORTE,
          }),
        ],
      });

      const { arqueosCerrados } = await armar(db, [CENTRAL_ALCANCE, NORTE_ALCANCE], false);

      expect(arqueosCerrados.total).toEqual({
        cantidad: 3,
        cantidadLegacy: 1,
        fondoInicial: 3000,
        efectivoEsperado: 3300,
        montoContado: 4580,
        diferencia: -10,
      });
      expect(arqueosCerrados.porSucursal.map((s) => [s.sucursalId, s.cantidad, s.cantidadLegacy])).toEqual([
        [5, 2, 0],
        [6, 1, 1],
      ]);
    });

    it("los arqueos cerrados no cambian los flujos del período ni las cajas abiertas", async () => {
      const sin = await armar(crearDb(central()));
      const con = await armar(crearDb(central({ cerradas: [cajaCerrada(101n, ANA)] })));

      expect(con.cajasAbiertas).toEqual(sin.cajasAbiertas);
      expect(con.flujosPeriodo).toEqual(sin.flujosPeriodo);
    });
  });

  it("devuelve el período y es sólo lectura: ninguna escritura ni lock", async () => {
    const db = crearDb(central());

    const consolidado = await armar(db);

    expect(consolidado.periodo).toEqual({
      desde: "2026-12-10T03:00:00.000Z",
      hasta: "2026-12-11T03:00:00.000Z",
    });
    expect(consolidado.alcance.todasLasAutorizadas).toBe(false);
    expect(db.$executeRaw).not.toHaveBeenCalled();
    expect(Object.keys(db.caja)).toEqual(["findMany"]);
  });
});
