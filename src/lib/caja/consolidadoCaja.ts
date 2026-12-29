import { z } from "zod";
import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, PAGE_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { parseFechaDesde, rangoDiaArgentina } from "@/lib/utils/rangoFechas";
import { resolverAutorizacionCaja } from "./autorizacionCaja";
import type { ModalidadCaja } from "./configuracionModalidad";
import {
  agruparLineas,
  clasificarFilas,
  construirAgregado,
  derivarTotales,
  leerFilasMonetarias,
  leerSnapshot,
  nombreDeUsuario,
  repartirFilasPorCaja,
  totalizarCajas,
  type FilaResumen,
  type LineaDinero,
  type TotalMedio,
} from "./resumenFinanciero";
import { claveTitular, sinLocks, titularesHabilitados } from "./sesionCaja";

/**
 * Monitor de cajas abiertas y consolidados de sólo lectura (SPEC-CAJA-002 T08).
 *
 * Todo es lectura, sin locks y sin tablas nuevas. El dinero sale siempre del mismo
 * agregado por `FormaPago.Id` de `resumenFinanciero.ts` (una FormaPago cuenta una
 * sola vez, el fondo inicial nunca es ingreso comercial, la cuenta corriente va
 * aparte como crédito). Una sola lectura de filas por bloque, repartida en memoria
 * entre las cajas: nada de una consulta por caja.
 *
 * Alcance (spec §11, CAJA2-RN-10): supervisión de consulta (`caja_supervision`
 * page+get, ADMINISTRADOR o SUPERADMIN). ADMINISTRADOR y SUPERADMIN ven todas las
 * sucursales del comercio; el resto, sólo las que tiene asignadas en
 * `UsuarioSucursal`. Quien tiene sólo `caja:get` no ve cajas ajenas: 403.
 */

type Id = bigint | number;

// ---------------------------------------------------------------------------
// Parámetros de las rutas (Zod)
// ---------------------------------------------------------------------------

/** Vacío o ausente = filtro no pedido. */
const sinValor = (v: unknown) =>
  v === null || v === undefined || String(v).trim() === "" ? undefined : v;

/** Id entero positivo (como texto) convertido a BigInt. */
const idFiltro = (nombre: string) =>
  z.preprocess(
    (v) => {
      const valor = sinValor(v);
      return typeof valor === "string" ? valor.trim() : valor;
    },
    z
      .string({ error: `${nombre} no es válido` })
      .regex(/^[1-9]\d{0,17}$/, `${nombre} no es válido`)
      .transform((v) => BigInt(v))
      .optional(),
  );

const textoFiltro = (nombre: string) =>
  z.preprocess(
    (v) => {
      const valor = sinValor(v);
      return typeof valor === "string" ? valor.trim() : valor;
    },
    z.string({ error: `${nombre} no es válido` }).optional(),
  );

/** `GET /api/cajas/abiertas`: sucursal y responsable opcionales. */
export const consultaMonitorSchema = z.object({
  sucursalId: idFiltro("La sucursal"),
  responsableId: idFiltro("El responsable"),
});

/** `GET /api/cajas/consolidado`: sucursal opcional (sin ella, todas las autorizadas) y período. */
export const consultaConsolidadoSchema = z.object({
  sucursalId: idFiltro("La sucursal"),
  desde: textoFiltro("desde"),
  hasta: textoFiltro("hasta"),
});

// ---------------------------------------------------------------------------
// Período (hora Argentina)
// ---------------------------------------------------------------------------

const SOLO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 24 * 60 * 60 * 1000;

/** Largo máximo del período del consolidado. */
export const MAX_DIAS_PERIODO = 366;

/** `desde` inclusive, `hasta` EXCLUSIVO, en hora Argentina. */
export interface PeriodoConsolidado {
  desde: Date;
  hasta: Date;
}

function fechaDeFiltro(valor: string, nombre: string): Date {
  const fecha = parseFechaDesde(valor);
  if (Number.isNaN(fecha.getTime())) {
    throw createError.validation(`${nombre} no es una fecha válida`);
  }
  return fecha;
}

/**
 * Período del consolidado. Un "YYYY-MM-DD" es el día completo en hora Argentina
 * (`hasta` incluye TODO ese día); una fecha-hora se respeta tal cual. Sin nada, hoy;
 * con sólo `desde`, ese día; con sólo `hasta`, ese día.
 */
export function resolverPeriodo(
  filtros: { desde?: string; hasta?: string },
  ahora: Date = new Date(),
): PeriodoConsolidado {
  const { desde, hasta } = filtros;
  if (!desde && !hasta) {
    const dia = rangoDiaArgentina(ahora);
    return { desde: dia.desde, hasta: dia.hasta };
  }

  const inicio = desde ? fechaDeFiltro(desde, "La fecha desde") : null;
  const fin = hasta ? fechaDeFiltro(hasta, "La fecha hasta") : null;

  const periodo: PeriodoConsolidado = {
    desde: inicio ?? rangoDiaArgentina(fin as Date).desde,
    hasta: fin
      ? SOLO_FECHA.test(hasta as string)
        ? rangoDiaArgentina(fin).hasta
        : new Date(fin.getTime() + 1)
      : rangoDiaArgentina(inicio as Date).hasta,
  };

  if (periodo.hasta.getTime() <= periodo.desde.getTime()) {
    throw createError.validation("La fecha desde tiene que ser anterior a la fecha hasta");
  }
  if (periodo.hasta.getTime() - periodo.desde.getTime() > MAX_DIAS_PERIODO * MS_DIA) {
    throw createError.validation(`El período no puede superar los ${MAX_DIAS_PERIODO} días`);
  }
  return periodo;
}

// ---------------------------------------------------------------------------
// Alcance
// ---------------------------------------------------------------------------

export interface SucursalAlcance {
  id: bigint;
  nombre: string;
}

export interface AlcanceSupervision {
  /** ADMINISTRADOR o SUPERADMIN: todo el comercio. */
  alcanceTotal: boolean;
  /** Puede hacer el cierre excepcional (`caja_supervision` page+get+set, ADMINISTRADOR, SUPERADMIN). */
  cierreExcepcional: boolean;
  /** Sucursales que se pueden mirar (ya recortadas a la pedida, si hubo). */
  sucursales: SucursalAlcance[];
}

const porNombre = (a: SucursalAlcance, b: SucursalAlcance) =>
  a.nombre.localeCompare(b.nombre, "es") || (a.id < b.id ? -1 : 1);

/**
 * Permisos releídos de la base (el JWT y las cachés no son autoridad) y sucursales
 * que el usuario puede supervisar.
 *
 * - 403 si no tiene supervisión de consulta (con sólo `caja:get` no se ven cajas ajenas).
 * - ADMINISTRADOR/SUPERADMIN: todas las sucursales de SU comercio (también las dadas
 *   de baja: el historial no se esconde); una pedida que no es del comercio es 404.
 * - El resto: las asignadas en `UsuarioSucursal`; una pedida que no tiene es 403.
 */
export async function resolverAlcanceSupervision(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; usuarioId: Id; sucursalSolicitada?: bigint | null },
): Promise<AlcanceSupervision> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const solicitada = params.sucursalSolicitada ?? null;

  // La sucursal de referencia sólo importa para los flags de acceso, que acá no se usan.
  const autorizacion = await resolverAutorizacionCaja(sinLocks(db), {
    tenantId,
    usuarioId,
    sucursalId: solicitada ?? BigInt(0),
  });
  const alcanceTotal = autorizacion.esAdministrador || autorizacion.esSuperAdmin;
  const permisos = autorizacion.permisos;
  const supervisa =
    autorizacion.usuarioActivo &&
    (alcanceTotal ||
      (permisos.includes(PAGE_PERMISSIONS.CAJA_SUPERVISION) &&
        permisos.includes(GET_PERMISSIONS.CAJA_SUPERVISION)));
  if (!supervisa) {
    throw createError.forbidden("No tenés permiso para supervisar las cajas");
  }
  const cierreExcepcional =
    alcanceTotal || permisos.includes(SET_PERMISSIONS.CAJA_SUPERVISION);

  let sucursales: SucursalAlcance[];
  if (alcanceTotal) {
    const filas = await db.sucursal.findMany({
      where: { TenantId: tenantId, ...(solicitada !== null ? { Id: solicitada } : {}) },
      select: { Id: true, Nombre: true },
    });
    if (solicitada !== null && filas.length === 0) {
      throw createError.notFound("Sucursal no encontrada");
    }
    sucursales = filas.map((s) => ({ id: s.Id, nombre: s.Nombre }));
  } else {
    const asignadas = await db.usuarioSucursal.findMany({
      where: {
        UsuarioId: usuarioId,
        TenantId: tenantId,
        Sucursal: { EstaEliminado: false, TenantId: tenantId },
      },
      select: { SucursalId: true, Sucursal: { select: { Id: true, Nombre: true } } },
    });
    sucursales = asignadas.map((a) => ({ id: a.Sucursal.Id, nombre: a.Sucursal.Nombre }));
    if (solicitada !== null) {
      sucursales = sucursales.filter((s) => s.id === solicitada);
      if (sucursales.length === 0) {
        throw createError.forbidden("No tenés acceso a esta sucursal");
      }
    }
  }

  return { alcanceTotal, cierreExcepcional, sucursales: sucursales.sort(porNombre) };
}

// ---------------------------------------------------------------------------
// DTOs (importes como número, ya redondeados a 2 decimales)
// ---------------------------------------------------------------------------

export interface TotalMedioDto {
  tipoPago: number;
  entradas: number;
  salidas: number;
  neto: number;
}

export interface CuentaCorrienteDto {
  /** Crédito otorgado a clientes (ventas y ND a cuenta corriente). No es dinero. */
  creditoOtorgado: number;
  /** Crédito recibido de proveedores / NC aplicadas a saldo. No es dinero. */
  creditoRecibido: number;
}

/** Una caja abierta, como la ve la supervisión (monitor y bloque A). */
export interface CajaMonitorDto {
  id: number;
  sucursalId: number | null;
  sucursalNombre: string | null;
  titular: { id: number; nombre: string | null };
  modalidad: ModalidadCaja;
  fechaApertura: string;
  /** Último movimiento o gasto; sin ninguno, la apertura. */
  ultimaActividad: string;
  /** SUSPENDIDA: el titular ya no puede operar (sin `caja:set`, sin acceso o bloqueado). */
  estado: "ACTIVA" | "SUSPENDIDA";
  fondoInicial: number;
  entradasEfectivo: number;
  salidasEfectivo: number;
  /** `fondoInicial + entradasEfectivo - salidasEfectivo`. */
  efectivoEsperado: number;
  totalesPorMedio: TotalMedioDto[];
  cuentaCorriente: CuentaCorrienteDto & { cantidad: number };
  /** Hay pagos con una asociación inconsistente (el cierre se bloquearía). */
  integro: boolean;
  inconsistencias: number;
}

/** Bloque A: totales de un conjunto de cajas abiertas. */
export interface TotalesAbiertasDto {
  cantidad: number;
  fondoInicial: number;
  entradasEfectivo: number;
  salidasEfectivo: number;
  efectivoEsperado: number;
  tarjeta: number;
  cheque: number;
  transferencia: number;
  /** Efectivo + tarjeta + cheque + transferencia; sin cuenta corriente. */
  totalCaja: number;
  porMedio: TotalMedioDto[];
  cuentaCorriente: CuentaCorrienteDto;
}

/** Bloque B: flujos del período (sin fondo inicial). */
export interface FlujosPeriodoDto {
  /** FormaPago contadas como dinero (cada `FormaPago.Id` una sola vez). */
  cantidadFormasPago: number;
  entradas: number;
  salidas: number;
  neto: number;
  /** Entradas menos salidas en efectivo del período; NO incluye el fondo inicial. */
  efectivoNeto: number;
  porMedio: TotalMedioDto[];
  cuentaCorriente: CuentaCorrienteDto & { cantidad: number };
  /** FormaPago excluidas por tener una asociación inconsistente. */
  inconsistencias: number;
}

export type EstadoSnapshotDto = "V1" | "LEGACY" | "NO_SOPORTADO" | "INVALIDO";

/** Bloque C: un arqueo cerrado, tal como se guardó (no se recalcula). */
export interface ArqueoCerradoDto {
  cajaId: number;
  sucursalId: number | null;
  sucursalNombre: string | null;
  titular: { id: number; nombre: string | null };
  usuarioCierre: { id: number; nombre: string | null } | null;
  modalidad: ModalidadCaja;
  fechaApertura: string;
  fechaCierre: string;
  fondoInicial: number;
  /** Null en cierres anteriores al arqueo. */
  efectivoEsperado: number | null;
  /** Efectivo contado (`MontoCierre`). */
  montoContado: number | null;
  diferencia: number | null;
  motivoDiferencia: string | null;
  tipoCierre: "ORDINARIO" | "EXCEPCIONAL" | null;
  motivoCierreExcepcional: string | null;
  /** Estado del `ResumenFinancieroCierre`. */
  snapshot: EstadoSnapshotDto;
  /** Cierre anterior al snapshot: sólo importes persistidos, sin desglose por medio. */
  legacy: boolean;
  /** Desglose por medio del snapshot v1; null si no hay. */
  totalesPorMedio: TotalMedioDto[] | null;
}

export interface TotalesArqueosDto {
  cantidad: number;
  /** Cierres anteriores al snapshot (marcados como legacy). */
  cantidadLegacy: number;
  fondoInicial: number;
  /** Suma de los que tienen arqueo guardado. */
  efectivoEsperado: number;
  montoContado: number;
  diferencia: number;
}

type ConSucursal<T> = T & { sucursalId: number; sucursalNombre: string };

export interface ConsolidadoDto {
  periodo: { desde: string; hasta: string };
  alcance: {
    /** Sin `sucursalId` pedida: todas las sucursales autorizadas (comercio). */
    todasLasAutorizadas: boolean;
    sucursales: { id: number; nombre: string }[];
  };
  /** A. Cajas abiertas ahora (no dependen del período). */
  cajasAbiertas: {
    total: TotalesAbiertasDto;
    porSucursal: ConSucursal<TotalesAbiertasDto>[];
    cajas: CajaMonitorDto[];
  };
  /** B. Flujos del período, de cajas abiertas y cerradas. */
  flujosPeriodo: {
    total: FlujosPeriodoDto;
    porSucursal: ConSucursal<FlujosPeriodoDto>[];
  };
  /** C. Arqueos de las cajas cerradas en el período. */
  arqueosCerrados: {
    total: TotalesArqueosDto;
    porSucursal: ConSucursal<TotalesArqueosDto>[];
    arqueos: ArqueoCerradoDto[];
  };
}

// ---------------------------------------------------------------------------
// Helpers de conversión
// ---------------------------------------------------------------------------

const aNumero = (v: Prisma.Decimal.Value): number => Number(v);

const medioDto = (m: TotalMedio): TotalMedioDto => ({
  tipoPago: m.tipoPago,
  entradas: aNumero(m.entradas),
  salidas: aNumero(m.salidas),
  neto: aNumero(m.neto),
});

const idNumero = (id: bigint | null): number | null => (id === null ? null : Number(id));

/** Selección del titular / del usuario de cierre. */
const seleccionUsuario = {
  select: {
    Id: true,
    Nombre: true,
    Persona_Empleado: {
      select: { Persona: { select: { Nombre: true, Apellido: true } } },
    },
  },
} satisfies { select: Prisma.UsuarioSelect };

const mapaSucursales = (sucursales: SucursalAlcance[]) =>
  new Map(sucursales.map((s) => [s.id, s.nombre]));

// ---------------------------------------------------------------------------
// Bloque A y monitor: cajas abiertas
// ---------------------------------------------------------------------------

interface CajaAbiertaLeida {
  dto: CajaMonitorDto;
  sucursalId: bigint;
  montoInicial: string;
  filas: FilaResumen[];
  cuentaCorriente: { creditoOtorgado: string; creditoRecibido: string };
}

/**
 * Cajas abiertas de las sucursales del alcance con su resumen. Lecturas: las cajas
 * (con el titular), UNA sola de filas monetarias para todas, dos `groupBy` para la
 * última actividad y el estado de cada titular (sin locks). Sin consultas por caja
 * para el dinero.
 */
async function leerCajasAbiertas(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; sucursales: SucursalAlcance[]; responsableId?: bigint },
): Promise<CajaAbiertaLeida[]> {
  const tenantId = BigInt(params.tenantId);
  const sucursalIds = params.sucursales.map((s) => s.id);
  if (sucursalIds.length === 0) return [];

  const cajas = await db.caja.findMany({
    where: {
      TenantId: tenantId,
      SucursalId: { in: sucursalIds },
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
      ...(params.responsableId !== undefined
        ? { UsuarioAperturaId: params.responsableId }
        : {}),
    },
    include: { Usuario_Caja_UsuarioAperturaIdToUsuario: seleccionUsuario },
    orderBy: [{ SucursalId: "asc" }, { FechaApertura: "asc" }],
  });
  if (cajas.length === 0) return [];

  const cajaIds = cajas.map((c) => c.Id);
  const filtroActividad = {
    TenantId: tenantId,
    CajaId: { in: cajaIds },
    EstaEliminado: false,
  };
  const [filasLeidas, movimientos, gastos, rendiciones, habilitados] = await Promise.all([
    leerFilasMonetarias(db, { tenantId, cajaIds }),
    db.movimiento.groupBy({ by: ["CajaId"], where: filtroActividad, _max: { Fecha: true } }),
    db.gasto.groupBy({ by: ["CajaId"], where: filtroActividad, _max: { Fecha: true } }),
    db.movimientoRendicion.groupBy({
      by: ["CajaId"],
      where: { TenantId: tenantId, CajaId: { in: cajaIds } },
      _max: { Fecha: true },
    }),
    titularesHabilitados(db, {
      tenantId,
      titulares: cajas.map((c) => ({
        usuarioId: c.UsuarioAperturaId,
        sucursalId: c.SucursalId as bigint,
      })),
    }),
  ]);

  const filasPorCaja = repartirFilasPorCaja(filasLeidas, cajaIds);
  const actividad = new Map<bigint, Date>();
  for (const g of [...movimientos, ...gastos, ...rendiciones]) {
    const fecha = g._max.Fecha;
    const previa = actividad.get(g.CajaId);
    if (fecha && (!previa || fecha > previa)) actividad.set(g.CajaId, fecha);
  }
  const nombres = mapaSucursales(params.sucursales);

  return cajas.map((c) => {
    const sucursalId = c.SucursalId as bigint;
    const agregado = construirAgregado(filasPorCaja.get(String(c.Id)) ?? [], {
      tenantId,
      cajaId: c.Id,
      sucursalId,
      montoInicial: c.MontoInicial,
    });
    const efectivo = agregado.totales.porMedio.find((m) => m.tipoPago === TIPO_PAGO.EFECTIVO);
    const titular = c.Usuario_Caja_UsuarioAperturaIdToUsuario;

    const dto: CajaMonitorDto = {
      id: Number(c.Id),
      sucursalId: Number(sucursalId),
      sucursalNombre: nombres.get(sucursalId) ?? null,
      titular: { id: Number(c.UsuarioAperturaId), nombre: nombreDeUsuario(titular) },
      modalidad: c.ModalidadCaja as ModalidadCaja,
      fechaApertura: c.FechaApertura.toISOString(),
      ultimaActividad: (actividad.get(c.Id) ?? c.FechaApertura).toISOString(),
      estado: habilitados.has(claveTitular(c.UsuarioAperturaId, sucursalId))
        ? "ACTIVA"
        : "SUSPENDIDA",
      fondoInicial: aNumero(agregado.montoInicial),
      entradasEfectivo: aNumero(efectivo?.entradas ?? 0),
      salidasEfectivo: aNumero(efectivo?.salidas ?? 0),
      efectivoEsperado: aNumero(agregado.efectivoEsperado),
      totalesPorMedio: agregado.totales.porMedio.map(medioDto),
      cuentaCorriente: {
        creditoOtorgado: aNumero(agregado.cuentaCorriente.creditoOtorgado),
        creditoRecibido: aNumero(agregado.cuentaCorriente.creditoRecibido),
        cantidad: agregado.cuentaCorriente.cantidad,
      },
      integro: agregado.integro,
      inconsistencias: agregado.inconsistencias.length,
    };
    return {
      dto,
      sucursalId,
      montoInicial: agregado.montoInicial,
      filas: agregado.filas,
      cuentaCorriente: agregado.cuentaCorriente,
    };
  });
}

/** Monitor: las cajas abiertas de las sucursales del alcance (esc. 26). */
export async function listarCajasAbiertas(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; sucursales: SucursalAlcance[]; responsableId?: bigint },
): Promise<CajaMonitorDto[]> {
  return (await leerCajasAbiertas(db, params)).map((c) => c.dto);
}

/** Suma de un conjunto de cajas abiertas: cada caja ya viene agregada, nada se duplica. */
function totalizarAbiertas(cajas: CajaAbiertaLeida[]): TotalesAbiertasDto {
  const t = totalizarCajas(
    cajas.map((c) => ({
      montoInicial: c.montoInicial,
      filas: c.filas,
      cuentaCorriente: c.cuentaCorriente,
    })),
  );
  return {
    cantidad: cajas.length,
    fondoInicial: aNumero(t.montoInicial),
    entradasEfectivo: aNumero(t.entradaEfectivo),
    salidasEfectivo: aNumero(t.salidaEfectivo),
    efectivoEsperado: aNumero(t.efectivo),
    tarjeta: aNumero(t.tarjeta),
    cheque: aNumero(t.cheque),
    transferencia: aNumero(t.transferencia),
    totalCaja: aNumero(t.totalCaja),
    porMedio: derivarTotales(cajas.flatMap((c) => c.filas)).porMedio.map(medioDto),
    cuentaCorriente: {
      creditoOtorgado: aNumero(t.creditoOtorgado),
      creditoRecibido: aNumero(t.creditoRecibido),
    },
  };
}

// ---------------------------------------------------------------------------
// Bloque B: flujos del período
// ---------------------------------------------------------------------------

/** Totales del bloque B desde las líneas de dinero ya deduplicadas. */
function totalizarFlujos(
  lineas: LineaDinero[],
  credito: { otorgado: Prisma.Decimal; recibido: Prisma.Decimal; cantidad: number },
  inconsistencias: number,
): FlujosPeriodoDto {
  const totales = derivarTotales(agruparLineas(lineas));
  const efectivo = totales.porMedio.find((m) => m.tipoPago === TIPO_PAGO.EFECTIVO);
  return {
    cantidadFormasPago: lineas.length,
    entradas: aNumero(totales.entradas),
    salidas: aNumero(totales.salidas),
    neto: aNumero(totales.neto),
    efectivoNeto: aNumero(efectivo?.neto ?? 0),
    porMedio: totales.porMedio.map(medioDto),
    cuentaCorriente: {
      creditoOtorgado: aNumero(credito.otorgado),
      creditoRecibido: aNumero(credito.recibido),
      cantidad: credito.cantidad,
    },
    inconsistencias,
  };
}

/**
 * Flujos monetarios del período por `Movimiento.Fecha` / `Gasto.Fecha` (hora
 * Argentina), de cajas abiertas y cerradas de las sucursales del alcance.
 *
 * Las cajas candidatas son las que estuvieron abiertas en algún momento del período
 * (abrieron antes de `hasta` y cerraron después de `desde`, o siguen abiertas); con
 * ellas se hace UNA lectura de filas con el filtro de fechas. Cada caja se clasifica
 * con el mismo agregado y una FormaPago cuenta una sola vez en total (`FormaPago.Id`).
 * El fondo inicial no entra: no es ingreso comercial.
 */
async function leerFlujosPeriodo(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; sucursales: SucursalAlcance[]; periodo: PeriodoConsolidado },
): Promise<ConsolidadoDto["flujosPeriodo"]> {
  const tenantId = BigInt(params.tenantId);
  const { periodo, sucursales } = params;
  const sucursalIds = sucursales.map((s) => s.id);

  const cajas =
    sucursalIds.length === 0
      ? []
      : await db.caja.findMany({
          where: {
            TenantId: tenantId,
            SucursalId: { in: sucursalIds },
            EstaEliminado: false,
            FechaApertura: { lt: periodo.hasta },
            OR: [{ FechaCierre: null }, { FechaCierre: { gte: periodo.desde } }],
          },
          select: { Id: true, SucursalId: true },
        });

  const cajaIds = cajas.map((c) => c.Id);
  const filasLeidas = await leerFilasMonetarias(db, {
    tenantId,
    cajaIds,
    desde: periodo.desde,
    hasta: periodo.hasta,
  });
  const filasPorCaja = repartirFilasPorCaja(filasLeidas, cajaIds);

  const vacio = () => ({
    lineas: [] as LineaDinero[],
    otorgado: new Prisma.Decimal(0),
    recibido: new Prisma.Decimal(0),
    cantidad: 0,
    inconsistencias: 0,
  });
  type Acumulador = ReturnType<typeof vacio>;
  const porSucursal = new Map<bigint, Acumulador>(sucursales.map((s) => [s.id, vacio()]));
  const total = vacio();
  // Una FormaPago cuenta una sola vez aunque aparezca en más de una caja.
  const contadas = new Set<string>();
  const inconsistentes = new Set<string>();

  for (const caja of cajas) {
    const sucursalId = caja.SucursalId as bigint;
    const clasificacion = clasificarFilas(filasPorCaja.get(String(caja.Id)) ?? [], {
      tenantId,
      cajaId: caja.Id,
      sucursalId,
    });
    const acc = porSucursal.get(sucursalId);
    if (!acc) continue;

    for (const linea of clasificacion.lineas) {
      const clave = linea.formaPagoId;
      if (contadas.has(clave)) continue;
      contadas.add(clave);
      acc.lineas.push(linea);
      total.lineas.push(linea);
    }
    // Crédito: el clasificador ya lo deduplicó por FormaPago dentro de la caja, y una
    // FormaPago coherente pertenece a una sola caja.
    for (const destino of [acc, total]) {
      destino.otorgado = destino.otorgado.plus(clasificacion.credito.otorgado);
      destino.recibido = destino.recibido.plus(clasificacion.credito.recibido);
      destino.cantidad += clasificacion.credito.cantidad;
    }

    for (const inc of clasificacion.inconsistencias) {
      if (inconsistentes.has(inc.formaPagoId)) continue;
      inconsistentes.add(inc.formaPagoId);
      acc.inconsistencias++;
      total.inconsistencias++;
    }
  }

  const aDto = (a: Acumulador) =>
    totalizarFlujos(
      a.lineas,
      { otorgado: a.otorgado, recibido: a.recibido, cantidad: a.cantidad },
      a.inconsistencias,
    );

  return {
    total: aDto(total),
    porSucursal: sucursales.map((s) => ({
      sucursalId: Number(s.id),
      sucursalNombre: s.nombre,
      ...aDto(porSucursal.get(s.id) as Acumulador),
    })),
  };
}

// ---------------------------------------------------------------------------
// Bloque C: arqueos cerrados
// ---------------------------------------------------------------------------

function estadoDeSnapshot(caja: {
  ResumenFinancieroCierre?: unknown;
  VersionResumenCierre?: number | null;
}): { estado: EstadoSnapshotDto; filas: FilaResumen[] | null } {
  try {
    const lectura = leerSnapshot(caja);
    return lectura.estado === "V1"
      ? { estado: "V1", filas: lectura.filas }
      : { estado: lectura.estado, filas: null };
  } catch {
    // Un snapshot dañado no tira abajo todo el consolidado: se marca y se sigue.
    return { estado: "INVALIDO", filas: null };
  }
}

function totalizarArqueos(arqueos: ArqueoCerradoDto[]): TotalesArqueosDto {
  const suma = (valores: (number | null)[]) =>
    Math.round(valores.reduce<number>((acc, v) => acc + (v ?? 0), 0) * 100) / 100;
  return {
    cantidad: arqueos.length,
    cantidadLegacy: arqueos.filter((a) => a.legacy).length,
    fondoInicial: suma(arqueos.map((a) => a.fondoInicial)),
    efectivoEsperado: suma(arqueos.map((a) => a.efectivoEsperado)),
    montoContado: suma(arqueos.map((a) => a.montoContado)),
    diferencia: suma(arqueos.map((a) => a.diferencia)),
  };
}

/**
 * Arqueos de las cajas cerradas en el período (`FechaCierre`), con los valores que
 * se guardaron al cerrar: nada se recalcula ni se mezcla con los flujos del período.
 * Una sola consulta de cajas. Los cierres anteriores al snapshot van marcados `legacy`.
 */
async function leerArqueosCerrados(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; sucursales: SucursalAlcance[]; periodo: PeriodoConsolidado },
): Promise<ConsolidadoDto["arqueosCerrados"]> {
  const tenantId = BigInt(params.tenantId);
  const { periodo, sucursales } = params;
  const sucursalIds = sucursales.map((s) => s.id);
  const nombres = mapaSucursales(sucursales);

  const cajas =
    sucursalIds.length === 0
      ? []
      : await db.caja.findMany({
          where: {
            TenantId: tenantId,
            SucursalId: { in: sucursalIds },
            EstaEliminado: false,
            FechaCierre: { gte: periodo.desde, lt: periodo.hasta },
          },
          include: {
            Usuario_Caja_UsuarioAperturaIdToUsuario: seleccionUsuario,
            Usuario_Caja_UsuarioCierreIdToUsuario: seleccionUsuario,
          },
          orderBy: [{ FechaCierre: "desc" }, { Id: "desc" }],
        });

  const arqueos: (ArqueoCerradoDto & { _sucursal: bigint })[] = cajas.map((c) => {
    const { estado, filas } = estadoDeSnapshot(c);
    const sucursalId = c.SucursalId as bigint;
    const cierre = c.Usuario_Caja_UsuarioCierreIdToUsuario;
    return {
      _sucursal: sucursalId,
      cajaId: Number(c.Id),
      sucursalId: Number(sucursalId),
      sucursalNombre: nombres.get(sucursalId) ?? null,
      titular: {
        id: Number(c.UsuarioAperturaId),
        nombre: nombreDeUsuario(c.Usuario_Caja_UsuarioAperturaIdToUsuario),
      },
      usuarioCierre:
        c.UsuarioCierreId === null
          ? null
          : { id: Number(c.UsuarioCierreId), nombre: nombreDeUsuario(cierre) },
      modalidad: c.ModalidadCaja as ModalidadCaja,
      fechaApertura: c.FechaApertura.toISOString(),
      fechaCierre: (c.FechaCierre as Date).toISOString(),
      fondoInicial: aNumero(c.MontoInicial),
      efectivoEsperado: c.EfectivoEsperadoCierre == null ? null : aNumero(c.EfectivoEsperadoCierre),
      montoContado: c.MontoCierre == null ? null : aNumero(c.MontoCierre),
      diferencia: c.DiferenciaCierre == null ? null : aNumero(c.DiferenciaCierre),
      motivoDiferencia: c.MotivoDiferencia ?? null,
      tipoCierre: c.TipoCierre ?? null,
      motivoCierreExcepcional: c.MotivoCierreExcepcional ?? null,
      snapshot: estado,
      legacy: estado === "LEGACY",
      totalesPorMedio: filas ? derivarTotales(filas).porMedio.map(medioDto) : null,
    };
  });

  const salida = arqueos.map(({ _sucursal, ...resto }) => {
    void _sucursal;
    return resto;
  });
  return {
    total: totalizarArqueos(salida),
    porSucursal: sucursales.map((s) => ({
      sucursalId: Number(s.id),
      sucursalNombre: s.nombre,
      ...totalizarArqueos(arqueos.filter((a) => a._sucursal === s.id)),
    })),
    arqueos: salida,
  };
}

// ---------------------------------------------------------------------------
// Consolidado
// ---------------------------------------------------------------------------

/**
 * Consolidado de sólo lectura por sucursal y por comercio (CAJA2-RN-08 y RN-09):
 * tres bloques separados que nunca se mezclan.
 *
 * - A. Cajas abiertas: fondo, entradas, salidas y efectivo esperado de cada sesión y
 *   en suma (la cuenta corriente aparte, como crédito).
 * - B. Flujos del período: sólo los flujos con `Movimiento.Fecha`/`Gasto.Fecha` en
 *   el rango, sin fondo inicial, cada `FormaPago.Id` una vez.
 * - C. Arqueos cerrados del período: los valores guardados de cada cierre.
 *
 * Sin fondo propio, sin arqueo y sin movimientos: no se puede gastar ni transferir
 * desde acá.
 */
export async function construirConsolidado(
  db: Prisma.TransactionClient,
  params: {
    tenantId: Id;
    sucursales: SucursalAlcance[];
    periodo: PeriodoConsolidado;
    /** Se pidió una sola sucursal (false = todas las autorizadas). */
    sucursalPedida: boolean;
  },
): Promise<ConsolidadoDto> {
  const { tenantId, sucursales, periodo } = params;

  const [abiertas, flujosPeriodo, arqueosCerrados] = await Promise.all([
    leerCajasAbiertas(db, { tenantId, sucursales }),
    leerFlujosPeriodo(db, { tenantId, sucursales, periodo }),
    leerArqueosCerrados(db, { tenantId, sucursales, periodo }),
  ]);

  return {
    periodo: { desde: periodo.desde.toISOString(), hasta: periodo.hasta.toISOString() },
    alcance: {
      todasLasAutorizadas: !params.sucursalPedida,
      sucursales: sucursales.map((s) => ({ id: Number(s.id), nombre: s.nombre })),
    },
    cajasAbiertas: {
      total: totalizarAbiertas(abiertas),
      porSucursal: sucursales.map((s) => ({
        sucursalId: Number(s.id),
        sucursalNombre: s.nombre,
        ...totalizarAbiertas(abiertas.filter((c) => c.sucursalId === s.id)),
      })),
      cajas: abiertas.map((c) => c.dto),
    },
    flujosPeriodo,
    arqueosCerrados,
  };
}
