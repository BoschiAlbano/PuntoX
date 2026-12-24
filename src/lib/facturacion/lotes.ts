/**
 * Lotes de autorización fiscal (SPEC-FISC-003 T09, decisión D1 opción A).
 *
 * Un lote reemplaza al reproceso masivo síncrono: la ruta crea el lote y sus ítems en una
 * TX corta y responde enseguida; el procesamiento corre por tramos con `after()` de Next y
 * no depende de que el navegador siga abierto.
 *
 *  - Cada tramo toma el lease del lote (owner + vencimiento, update condicional): dos
 *    procesadores nunca trabajan el mismo lote. El lease se renueva en cada ítem.
 *  - Cada ítem se reclama (`PENDIENTE -> PROCESANDO`) y se procesa con `autorizarComprobante`
 *    (la única vía fiscal: coordinador de serie, intentos, sin borrados ni rechazos
 *    sintéticos). Nunca hay una transacción abierta mientras se espera a ARCA.
 *  - Si quedan pendientes y se agotó el presupuesto de tiempo, el tramo suelta el lease y
 *    se re-dispara con una llamada firmada (`Bearer CRON_SECRET`) a la ruta de continuación.
 *  - Un lote frenado (lease vencido y pendientes) lo retoma la consulta de su estado o el
 *    cron diario de red de seguridad.
 *
 * Reglas de elegibilidad (spec §8.1 y §9.3): sólo entran los comprobantes `No`
 * (`NO_SOLICITADA` / `ERROR_PREVALIDACION`, o sin factura electrónica) y `Rechazada`
 * (`RECHAZO_ARCA_CONFIRMADO`). El resto queda excluido con su motivo, nunca se procesa.
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import type { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import type {
  EstadoItemLoteFiscal,
  EstadoLoteFiscal,
  EstadoTecnicoFiscal,
  Prisma,
  TipoLoteFiscal,
} from "../../../prisma/generated/prisma";
import { AppErrorClass, createError } from "@/lib/errors/types";
import { requiereAutorizacionAfip } from "@/lib/constants/afip";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { motivoFechaNoAceptada } from "@/lib/facturacion/avisoFechaArca";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import { estadoVisibleDe } from "@/lib/facturacion/estadoVisible";
import { estadoVisibleDeFila, SELECT_FE_ESTADO } from "@/lib/facturacion/estadoVisibleDb";
import { verificarEnArca, type ResultadoVerificacion } from "@/lib/facturacion/recuperacion";
import { detalleDeArca } from "@/lib/facturacion/respuestaFiscal";
import {
  autorizarComprobante,
  type AutorizacionFiscalResultado,
} from "@/lib/services/facturacion.service";
import { fechaArgentina } from "@/lib/utils/rangoFechas";
import { TIPOS_FACTURA_LOTE } from "@/lib/validations/loteFiscal.schema";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Lo que dura el lease del lote; se renueva en cada ítem (un ítem tarda segundos, no minutos). */
export const TTL_LEASE_LOTE_MS = 120_000;

/**
 * Presupuesto de un tramo: no se arranca un ítem nuevo pasado este tiempo. Es holgado
 * respecto del `maxDuration` de las rutas (60 s) para que termine el ítem en curso.
 */
export const PRESUPUESTO_TRAMO_MS = 35_000;

/** Reintentos de un ítem cuando la serie está ocupada por otra emisión en curso. */
export const REINTENTOS_SERIE_OCUPADA = 2;
export const ESPERA_SERIE_OCUPADA_MS = 1_500;

/** Un lote sin tocar por este tiempo (con pendientes) lo retoma el cron diario. */
export const LOTE_FRENADO_CRON_MS = 5 * 60_000;

/** Tope de lotes que retoma una corrida del cron (cada uno corre en su propia invocación). */
export const MAX_LOTES_POR_CRON = 20;

const MAX_MOTIVO = 500;

/** Estados de la factura electrónica en los que todavía se puede cambiar fecha o tipo (§8.1). */
export const ESTADOS_TECNICOS_EDITABLES: EstadoTecnicoFiscal[] = [
  "NO_SOLICITADA",
  "ERROR_PREVALIDACION",
  "RECHAZO_ARCA_CONFIRMADO",
];

const OPCIONES_TX_LOTE = { timeout: 20_000, maxWait: 10_000 } as const;

const acotar = (texto: string | null | undefined): string | null =>
  texto ? texto.slice(0, MAX_MOTIVO) : null;

// ---------------------------------------------------------------------------
// Fecha y elegibilidad (puras)
// ---------------------------------------------------------------------------

/**
 * `AAAA-MM-DD` -> mediodía de Argentina (15:00 UTC): cualquier conversión de zona da el
 * mismo día. Reemplaza al viejo `Date.UTC(...)` (00:00 UTC = el día anterior en ART).
 */
export function fechaAlMediodiaArgentina(fecha: string): Date {
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha);
  const date = valida ? new Date(`${fecha}T12:00:00-03:00`) : new Date(Number.NaN);
  // También descarta fechas imposibles que JS normaliza (2026-02-31)
  if (Number.isNaN(date.getTime()) || diaComprobante(date) !== fecha) {
    throw createError.validation(
      `Fecha inválida: ${fecha}. Debe ser en formato YYYY-MM-DD`,
    );
  }
  return date;
}

/** Lo mínimo del comprobante y de su factura electrónica para decidir si entra al lote. */
export interface ComprobanteParaLote {
  Id: bigint;
  SucursalId: bigint | null;
  TipoComprobante: number;
  Fecha: Date;
  FacturaElectronica: {
    Id: bigint;
    Estado: string;
    EstadoTecnico: string | null;
    CAE: string | null;
    CbteNumero: number | null;
    /** Turno del intento en curso: vencido, un "Procesando" pasa a "Por verificar". */
    IntentoVigente?: { SerieFiscal: { LeaseExpiraEn: Date | null } | null } | null;
  } | null;
}

/**
 * Motivo por el que un comprobante NO entra al lote por su estado fiscal, o `null` si es
 * elegible. Ante un subestado desconocido se excluye: nunca se asume que se puede emitir.
 */
export function motivoNoElegible(comprobante: ComprobanteParaLote): string | null {
  if (!requiereAutorizacionAfip(comprobante.TipoComprobante)) {
    return "No requiere autorización de ARCA";
  }
  const fe = comprobante.FacturaElectronica;
  if (!fe) return null; // sin solicitud previa: `No`
  if (fe.Estado === "AUTORIZADO" || fe.EstadoTecnico === "AUTORIZADO") {
    return "Ya está autorizado en ARCA";
  }
  switch (fe.EstadoTecnico as EstadoTecnicoFiscal | null) {
    case "NO_SOLICITADA":
    case "ERROR_PREVALIDACION":
    case "RECHAZO_ARCA_CONFIRMADO":
      return null;
    case "PENDIENTE_PROCESAMIENTO":
      return "Ya está pendiente de procesamiento en otro lote";
    case "SOLICITANDO":
      return "Se está autorizando en ARCA en este momento";
    case "RESULTADO_INCIERTO":
      return "Por verificar: verificalo en ARCA antes de volver a autorizarlo";
    case "INCONSISTENTE":
      return "Inconsistente con ARCA: requiere resolución supervisada";
    case "HISTORICO_SIN_EVIDENCIA":
      return "Histórico sin evidencia fiscal: revisalo de forma individual";
    case "NO_FISCAL":
    case "HISTORICO_OTRA_MODALIDAD":
      return "No requiere autorización de ARCA";
    default:
      return "Estado fiscal desconocido: revisalo de forma individual";
  }
}

/** ¿Se le puede cambiar la fecha o el tipo? (sin solicitud viva, ni autorizada, ni incierta). */
export function esEditableFiscalmente(comprobante: ComprobanteParaLote): boolean {
  const fe = comprobante.FacturaElectronica;
  if (!fe) return true;
  return ESTADOS_TECNICOS_EDITABLES.includes(fe.EstadoTecnico as EstadoTecnicoFiscal);
}

/**
 * Un comprobante en `No` con una fecha que ARCA ya no acepta solo entra con una fecha nueva:
 * por antigüedad (SPEC-FISC-004 PD12: al activar ARCA, las viejas no se deben enviar por
 * descuido) o porque su serie ya tiene uno posterior (SPEC-FISC-005 PD10).
 */
export function motivoFechaLote(
  comprobante: ComprobanteParaLote,
  dia: string,
  ahora: Date,
  ultimaFechaSerie?: string | null,
): string | null {
  if (comprobante.FacturaElectronica?.EstadoTecnico === "RECHAZO_ARCA_CONFIRMADO") return null;
  return motivoFechaNoAceptada({ dia, hoy: fechaArgentina(ahora), ultimaFechaSerie });
}

/** Motivo por el que un comprobante no se puede consultar en ARCA, o `null` si se puede. */
export function motivoNoVerificable(comprobante: ComprobanteParaLote, ahora: Date): string | null {
  if (!requiereAutorizacionAfip(comprobante.TipoComprobante)) {
    return "No requiere autorización de ARCA";
  }
  switch (estadoVisibleDeFila(comprobante, { arcaActiva: true, ahora })) {
    case "Sí":
    case "Por verificar":
    case "Inconsistente":
      return null;
    case "Procesando":
      return "Se está autorizando en ARCA en este momento";
    case "No aplica":
      return "No requiere autorización de ARCA";
    default:
      return "Todavía no tiene un número en ARCA para consultar";
  }
}

// ---------------------------------------------------------------------------
// Progreso (puro)
// ---------------------------------------------------------------------------

export interface ItemParaProgreso {
  Estado: string;
  FechaProcesado: Date | null;
}

export interface ProgresoLote {
  /** Ítems del lote (los elegibles más los excluidos al crearlo). */
  total: number;
  elegibles: number;
  /** Excluidos al crear el lote (estado no elegible, sin sucursal o sin permiso). */
  excluidos: number;
  /** Ya resueltos por el procesamiento (autorizados, rechazados, por verificar y omitidos al procesar). */
  procesados: number;
  autorizados: number;
  rechazados: number;
  porVerificar: number;
  /** Consultados por una verificación masiva (con respuesta de ARCA). */
  verificados: number;
  /** Todos los `OMITIDO`: los excluidos al crear más los omitidos al procesar. */
  omitidos: number;
  cancelados: number;
  /** `PENDIENTE` más `PROCESANDO`: todavía sin resultado. */
  pendientes: number;
  /** 0 a 100 sobre los elegibles (cancelados cuentan como resueltos). */
  porcentaje: number;
}

/**
 * Totales por estado de los ítems. Un `OMITIDO` sin `FechaProcesado` se excluyó al crear
 * el lote; con `FechaProcesado`, lo omitió el procesamiento (ej. serie aguardando verificación).
 */
export function calcularProgreso(items: ItemParaProgreso[]): ProgresoLote {
  let autorizados = 0;
  let rechazados = 0;
  let porVerificar = 0;
  let omitidos = 0;
  let omitidosAlProcesar = 0;
  let verificados = 0;
  let cancelados = 0;
  let pendientes = 0;

  for (const item of items) {
    switch (item.Estado) {
      case "AUTORIZADO":
        autorizados++;
        break;
      case "RECHAZADO":
        rechazados++;
        break;
      case "POR_VERIFICAR":
        porVerificar++;
        break;
      case "OMITIDO":
        omitidos++;
        if (item.FechaProcesado) omitidosAlProcesar++;
        break;
      case "VERIFICADO":
        verificados++;
        break;
      case "CANCELADO":
        cancelados++;
        break;
      default: // PENDIENTE, PROCESANDO
        pendientes++;
    }
  }

  const total = items.length;
  const excluidos = omitidos - omitidosAlProcesar;
  const elegibles = total - excluidos;
  const procesados =
    autorizados + rechazados + porVerificar + verificados + omitidosAlProcesar;
  const porcentaje =
    elegibles > 0 ? Math.min(100, Math.round(((procesados + cancelados) / elegibles) * 100)) : 100;

  return {
    total,
    elegibles,
    excluidos,
    procesados,
    autorizados,
    rechazados,
    porVerificar,
    verificados,
    omitidos,
    cancelados,
    pendientes,
    porcentaje,
  };
}

/** ¿El lote quedó frenado? (sigue abierto, con pendientes y sin nadie que lo procese). */
export function esLoteFrenado(
  lote: { EstadoGeneral: string; LeaseExpiraEn: Date | null },
  pendientes: number,
  ahora: Date = new Date(),
): boolean {
  if (lote.EstadoGeneral !== "PENDIENTE" && lote.EstadoGeneral !== "PROCESANDO") return false;
  if (pendientes <= 0) return false;
  return !lote.LeaseExpiraEn || lote.LeaseExpiraEn.getTime() <= ahora.getTime();
}

// ---------------------------------------------------------------------------
// Alta del lote
// ---------------------------------------------------------------------------

export type AccionLote = "autorizar" | "verificar";

const CAPACIDAD = { autorizar: "gestionarComprobantes", verificar: "verificarArca" } as const;

export interface CrearLoteParams {
  tenantId: bigint;
  usuarioId: bigint;
  /** Ids de comprobantes tal como llegaron (se deduplican). */
  comprobantesIds: bigint[];
  /** `AAAA-MM-DD`: se aplica al mediodía de Argentina a los elegibles editables. */
  fecha?: string | null;
  /** Sólo entre Factura A/B/C. */
  tipoComprobante?: number | null;
}

export interface ItemExcluido {
  comprobanteId: bigint;
  motivo: string;
  /** Entraría eligiendo una fecha nueva. */
  fueraDePlazo?: boolean;
}

export interface ResultadoCreacionLote {
  loteId: bigint;
  estadoGeneral: EstadoLoteFiscal;
  tipoAccion: TipoLoteFiscal;
  totalSeleccionados: number;
  elegibles: number;
  excluidos: ItemExcluido[];
  /** Ids que no existen en el comercio (o están eliminados): no generan ítem. */
  noEncontrados: bigint[];
}

export interface SeleccionLote {
  /** Ids pedidos, sin repetir. */
  ids: bigint[];
  /** En orden de procesamiento. */
  elegibles: ComprobanteParaLote[];
  excluidos: ItemExcluido[];
  noEncontrados: bigint[];
  fechaUniforme: Date | null;
  tipoUniforme: number | null;
}

/**
 * Qué comprobantes entrarían al lote y cuáles no, con su motivo. No escribe nada: es el
 * pre-resumen (SPEC-FISC-004 PD10) y también el primer paso de crear el lote.
 */
export async function seleccionarParaLote(
  params: CrearLoteParams & { accion: AccionLote },
  ahora: Date = new Date(),
): Promise<SeleccionLote> {
  const { tenantId, usuarioId, accion } = params;

  // Ids únicos, en el orden en que llegaron
  const vistos = new Set<string>();
  const ids: bigint[] = [];
  for (const id of params.comprobantesIds) {
    const clave = id.toString();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    ids.push(id);
  }

  const fechaUniforme = params.fecha ? fechaAlMediodiaArgentina(params.fecha) : null;
  const tipoUniforme =
    params.tipoComprobante &&
    (TIPOS_FACTURA_LOTE as readonly number[]).includes(Number(params.tipoComprobante))
      ? Number(params.tipoComprobante)
      : null;

  const comprobantes = (await prisma.comprobante.findMany({
    where: { Id: { in: ids }, TenantId: tenantId, EstaEliminado: false },
    select: {
      Id: true,
      SucursalId: true,
      TipoComprobante: true,
      Fecha: true,
      FacturaElectronica: { select: { Id: true, ...SELECT_FE_ESTADO } },
    },
  })) as ComprobanteParaLote[];

  const porId = new Map(comprobantes.map((c) => [c.Id.toString(), c]));
  const noEncontrados = ids.filter((id) => !porId.has(id.toString()));

  // Acceso por sucursal: una consulta por sucursal distinta, no por comprobante
  const accesoPorSucursal = new Map<string, boolean>();
  for (const sucursalId of new Set(
    comprobantes.map((c) => c.SucursalId).filter((s): s is bigint => s != null),
  )) {
    const autorizacion = await resolverAutorizacionFiscal(prisma, {
      tenantId,
      usuarioId,
      sucursalId,
    });
    accesoPorSucursal.set(sucursalId.toString(), autorizacion[CAPACIDAD[accion]]);
  }

  // `CbteFch` efectivo = día (ART) de la fecha que va a quedar en el comprobante
  const diaEfectivo = (c: ComprobanteParaLote) =>
    fechaUniforme && esEditableFiscalmente(c)
      ? diaComprobante(fechaUniforme)
      : diaComprobante(c.Fecha);

  // Última fecha autorizada de cada serie, solo para lo que se podría autorizar
  const ultimasFechas =
    accion === "autorizar"
      ? await ultimasFechasDeSerie(
          tenantId,
          comprobantes
            .filter((c) => motivoNoElegible(c) === null)
            .map((c) => ({
              Id: c.Id,
              SucursalId: c.SucursalId,
              TipoComprobante:
                tipoUniforme &&
                esEditableFiscalmente(c) &&
                (TIPOS_FACTURA_LOTE as readonly number[]).includes(c.TipoComprobante)
                  ? tipoUniforme
                  : c.TipoComprobante,
            })),
        )
      : new Map<string, string>();

  const elegibles: ComprobanteParaLote[] = [];
  const excluidos: ItemExcluido[] = [];
  for (const id of ids) {
    const comprobante = porId.get(id.toString());
    if (!comprobante) continue;

    let motivo: string | null = null;
    let porFecha: string | null = null;
    if (comprobante.SucursalId == null) {
      motivo = `Sin sucursal asignada: ${accion === "verificar" ? "verificalo" : "reprocesalo"} de forma individual`;
    } else if (!accesoPorSucursal.get(comprobante.SucursalId.toString())) {
      motivo = `No tenés permiso para ${accion === "verificar" ? "verificar" : "reprocesar"} comprobantes de la sucursal de este comprobante`;
    } else {
      motivo =
        accion === "verificar"
          ? motivoNoVerificable(comprobante, ahora)
          : motivoNoElegible(comprobante);
    }

    if (!motivo && accion === "autorizar") {
      porFecha = motivoFechaLote(
        comprobante,
        diaEfectivo(comprobante),
        ahora,
        ultimasFechas.get(comprobante.Id.toString()),
      );
    }

    if (motivo) {
      excluidos.push({ comprobanteId: comprobante.Id, motivo });
    } else if (porFecha) {
      excluidos.push({ comprobanteId: comprobante.Id, motivo: porFecha, fueraDePlazo: true });
    } else {
      elegibles.push(comprobante);
    }
  }

  elegibles.sort((a, b) => {
    const dia = diaEfectivo(a).localeCompare(diaEfectivo(b));
    if (dia !== 0) return dia;
    const fecha = a.Fecha.getTime() - b.Fecha.getTime();
    if (fecha !== 0) return fecha;
    return a.Id < b.Id ? -1 : a.Id > b.Id ? 1 : 0;
  });

  return { ids, elegibles, excluidos, noEncontrados, fechaUniforme, tipoUniforme };
}

/**
 * Crea el lote y sus ítems en una TX corta (sin llamar a ARCA). Valida el acceso a la
 * sucursal de CADA comprobante con la autorización fiscal releída de la base: sin
 * `comprobantes:set` sobre esa sucursal el ítem queda excluido con su motivo y nunca se procesa.
 *
 * Orden de procesamiento: día del comprobante en hora Argentina (`CbteFch`), `Fecha` e `Id`.
 * La fecha y el tipo uniformes se escriben DENTRO de la misma TX, sólo a los elegibles que
 * todavía no tuvieron envío (si otro proceso les tomó la solicitud entre medio, el `where`
 * condicional no los toca).
 */
export async function crearLote(params: CrearLoteParams): Promise<ResultadoCreacionLote> {
  const { tenantId, usuarioId } = params;

  const { ids, elegibles, excluidos, noEncontrados, fechaUniforme, tipoUniforme } =
    await seleccionarParaLote({ ...params, accion: "autorizar" });

  const hayReproceso = elegibles.some((c) => c.FacturaElectronica != null);
  const tipoAccion: TipoLoteFiscal = hayReproceso ? "REPROCESO_MASIVO" : "SOLICITUD_MASIVA";
  const estadoGeneral: EstadoLoteFiscal = elegibles.length > 0 ? "PENDIENTE" : "FINALIZADO";

  const lote = await prisma.$transaction(async (tx) => {
    const creado = await tx.loteAutorizacionFiscal.create({
      data: datosDeLoteNuevo(params, tipoAccion, { ids, elegibles, excluidos }),
      select: { Id: true },
    });

    const items = itemsDeSeleccion(creado.Id, elegibles, excluidos);
    if (items.length > 0) await tx.loteAutorizacionFiscalItem.createMany({ data: items });

    // Fecha y tipo uniformes: dentro de la TX y sólo donde todavía se pueden cambiar
    const idsElegibles = elegibles.map((c) => c.Id);
    if (idsElegibles.length > 0 && (fechaUniforme || tipoUniforme)) {
      const editable = {
        OR: [
          { FacturaElectronica: { is: null } },
          { FacturaElectronica: { is: { EstadoTecnico: { in: ESTADOS_TECNICOS_EDITABLES } } } },
        ],
      };
      if (fechaUniforme) {
        await tx.comprobante.updateMany({
          where: { Id: { in: idsElegibles }, TenantId: tenantId, ...editable },
          data: { Fecha: fechaUniforme },
        });
      }
      if (tipoUniforme) {
        // Sólo entre facturas A/B/C: una nota toma su letra de la factura asociada
        await tx.comprobante.updateMany({
          where: {
            Id: { in: idsElegibles },
            TenantId: tenantId,
            TipoComprobante: { in: [...TIPOS_FACTURA_LOTE] },
            ...editable,
          },
          data: { TipoComprobante: tipoUniforme },
        });
      }
    }

    return creado;
  }, OPCIONES_TX_LOTE);

  return {
    loteId: lote.Id,
    estadoGeneral,
    tipoAccion,
    totalSeleccionados: ids.length,
    elegibles: elegibles.length,
    excluidos,
    noEncontrados,
  };
}

/** Fila del lote recién creado. Sin nada para procesar nace `FINALIZADO`. */
function datosDeLoteNuevo(
  { tenantId, usuarioId }: Pick<CrearLoteParams, "tenantId" | "usuarioId">,
  tipoAccion: TipoLoteFiscal,
  { ids, elegibles, excluidos }: Pick<SeleccionLote, "ids" | "elegibles" | "excluidos">,
) {
  const vacio = elegibles.length === 0;
  return {
    TenantId: tenantId,
    UsuarioIniciadorId: usuarioId,
    TipoAccion: tipoAccion,
    EstadoGeneral: (vacio ? "FINALIZADO" : "PENDIENTE") as EstadoLoteFiscal,
    TotalSeleccionados: ids.length,
    CantidadElegibles: elegibles.length,
    CantidadExcluidos: excluidos.length,
    CantidadProcesada: 0,
    Omitidos: excluidos.length,
    Pendientes: elegibles.length,
    FechaFinalizacion: vacio ? new Date() : null,
  };
}

function itemsDeSeleccion(
  loteId: bigint,
  elegibles: ComprobanteParaLote[],
  excluidos: ItemExcluido[],
) {
  return [
    ...elegibles.map((c, i) => ({
      LoteId: loteId,
      ComprobanteId: c.Id,
      Orden: i + 1,
      Estado: "PENDIENTE" as EstadoItemLoteFiscal,
    })),
    ...excluidos.map((e, i) => ({
      LoteId: loteId,
      ComprobanteId: e.comprobanteId,
      Orden: elegibles.length + i + 1,
      Estado: "OMITIDO" as EstadoItemLoteFiscal,
      Motivo: acotar(e.motivo),
    })),
  ];
}

/**
 * Crea una verificación masiva en ARCA (SPEC-FISC-004 PD9). Es solo de consulta: no cambia
 * la fecha, el tipo ni el estado fiscal de ningún comprobante.
 */
export async function crearLoteVerificacion(
  params: Pick<CrearLoteParams, "tenantId" | "usuarioId" | "comprobantesIds">,
): Promise<ResultadoCreacionLote> {
  const seleccion = await seleccionarParaLote({ ...params, accion: "verificar" });
  const { ids, elegibles, excluidos, noEncontrados } = seleccion;
  const data = datosDeLoteNuevo(params, "VERIFICACION_MASIVA", seleccion);

  const lote = await prisma.$transaction(async (tx) => {
    const creado = await tx.loteAutorizacionFiscal.create({ data, select: { Id: true } });
    const items = itemsDeSeleccion(creado.Id, elegibles, excluidos);
    if (items.length > 0) await tx.loteAutorizacionFiscalItem.createMany({ data: items });
    return creado;
  }, OPCIONES_TX_LOTE);

  return {
    loteId: lote.Id,
    estadoGeneral: data.EstadoGeneral,
    tipoAccion: "VERIFICACION_MASIVA",
    totalSeleccionados: ids.length,
    elegibles: elegibles.length,
    excluidos,
    noEncontrados,
  };
}

// ---------------------------------------------------------------------------
// Lease del lote
// ---------------------------------------------------------------------------

/**
 * Toma el lease del lote con un update condicional: sólo si está abierto y sin dueño (o con
 * el lease vencido). `count === 1` = lo tomó este proceso; si no, otro lo está procesando.
 * Un `PROCESANDO` huérfano (el tramo anterior murió a mitad de un ítem) vuelve a `PENDIENTE`:
 * `autorizarComprobante` nunca pide número si ya hay una solicitud viva o incierta.
 */
export async function tomarLeaseLote(
  loteId: bigint,
  owner: string,
  ahora: Date = new Date(),
): Promise<boolean> {
  const tomado = await prisma.loteAutorizacionFiscal.updateMany({
    where: {
      Id: loteId,
      EstadoGeneral: { in: ["PENDIENTE", "PROCESANDO"] },
      OR: [{ LeaseOwner: null }, { LeaseExpiraEn: null }, { LeaseExpiraEn: { lte: ahora } }],
    },
    data: {
      LeaseOwner: owner,
      LeaseExpiraEn: new Date(ahora.getTime() + TTL_LEASE_LOTE_MS),
      EstadoGeneral: "PROCESANDO",
    },
  });
  if (tomado.count !== 1) return false;

  await prisma.loteAutorizacionFiscalItem.updateMany({
    where: { LoteId: loteId, Estado: "PROCESANDO" },
    data: { Estado: "PENDIENTE" },
  });
  return true;
}

/** Suelta el lease sólo si sigue siendo de este owner (si lo tomó otro, no toca nada). */
export async function liberarLeaseLote(loteId: bigint, owner: string): Promise<void> {
  await prisma.loteAutorizacionFiscal.updateMany({
    where: { Id: loteId, LeaseOwner: owner },
    data: { LeaseOwner: null, LeaseExpiraEn: null },
  });
}

/** Lee los ítems del lote y calcula sus totales (una sola consulta; nunca se incrementa nada). */
async function leerProgreso(loteId: bigint): Promise<ProgresoLote> {
  const items = await prisma.loteAutorizacionFiscalItem.findMany({
    where: { LoteId: loteId },
    select: { Estado: true, FechaProcesado: true },
  });
  return calcularProgreso(items);
}

/** Columnas agregadas del lote a partir del progreso calculado de sus ítems. */
function contadoresDe(progreso: ProgresoLote) {
  return {
    CantidadProcesada: progreso.procesados,
    Autorizados: progreso.autorizados,
    Rechazados: progreso.rechazados,
    PorVerificar: progreso.porVerificar,
    Omitidos: progreso.omitidos,
    Pendientes: progreso.pendientes,
  };
}

function mismoProgreso(a: ProgresoLote, b: ProgresoLote): boolean {
  return (
    a.procesados === b.procesados &&
    a.autorizados === b.autorizados &&
    a.rechazados === b.rechazados &&
    a.porVerificar === b.porVerificar &&
    a.omitidos === b.omitidos &&
    a.pendientes === b.pendientes
  );
}

/**
 * Deja las columnas agregadas del lote iguales a lo que dicen sus ítems, SIN mirar el lease y
 * sin tocar estado ni lease: lo usa quien terminó un ítem después de que otro tramo ya tomó o
 * cerró el lote. Escribe, relee los ítems y, si otro ítem cambió mientras tanto, reescribe: así
 * el último en escribir deja valores correctos aunque dos tramos se pisen.
 */
export async function recalcularContadoresLote(
  loteId: bigint,
  progresoInicial?: ProgresoLote,
): Promise<ProgresoLote> {
  let progreso = progresoInicial ?? (await leerProgreso(loteId));
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    await prisma.loteAutorizacionFiscal.updateMany({
      where: { Id: loteId },
      data: contadoresDe(progreso),
    });
    const actual = await leerProgreso(loteId);
    if (mismoProgreso(actual, progreso)) return actual;
    progreso = actual;
  }
  return progreso;
}

/**
 * Lee los ítems, recalcula los totales y los guarda en el lote renovando el lease. Con
 * `finalizar` además cierra el lote (`FINALIZADO`, o `CANCELADO` si hubo ítems cancelados).
 * El `where` exige el owner: `leaseVigente = false` significa que otro tomó el lote; en ese
 * caso igual se recalculan los contadores desde los ítems (sin tocar estado ni lease), porque
 * el ítem que acaba de terminar este tramo puede haberse sumado después de que el otro cerró.
 */
async function sincronizarProgreso(
  loteId: bigint,
  owner: string,
  ahora: Date,
  finalizar = false,
): Promise<{ leaseVigente: boolean; progreso: ProgresoLote }> {
  let progreso = await leerProgreso(loteId);
  const cerrar = finalizar && progreso.pendientes === 0;

  const actualizado = await prisma.loteAutorizacionFiscal.updateMany({
    where: { Id: loteId, LeaseOwner: owner },
    data: {
      ...contadoresDe(progreso),
      ...(cerrar
        ? {
            EstadoGeneral: (progreso.cancelados > 0 ? "CANCELADO" : "FINALIZADO") as EstadoLoteFiscal,
            FechaFinalizacion: ahora,
            LeaseOwner: null,
            LeaseExpiraEn: null,
          }
        : { LeaseExpiraEn: new Date(ahora.getTime() + TTL_LEASE_LOTE_MS) }),
    },
  });
  const leaseVigente = actualizado.count === 1;

  if (!leaseVigente) {
    progreso = await recalcularContadoresLote(loteId, progreso);
  } else if (finalizar) {
    // Cierre del tramo: si un tramo que perdió el lease terminó un ítem entre la lectura y la
    // escritura, los contadores se corrigen acá (estado y lease ya quedaron como corresponde).
    const actual = await leerProgreso(loteId);
    if (!mismoProgreso(actual, progreso)) progreso = await recalcularContadoresLote(loteId, actual);
  }
  return { leaseVigente, progreso };
}

// ---------------------------------------------------------------------------
// Procesamiento de un ítem
// ---------------------------------------------------------------------------

export interface ResultadoItem {
  estado: Extract<
    EstadoItemLoteFiscal,
    "AUTORIZADO" | "RECHAZADO" | "POR_VERIFICAR" | "OMITIDO" | "VERIFICADO"
  >;
  motivo: string | null;
  intentoId: bigint | null;
  /** Qué respondió ARCA; solo en una verificación masiva. */
  verificacion?: ResultadoVerificacion["estadoObservado"] | "VIGENTE";
}

/**
 * Del resultado de `autorizarComprobante` al estado del ítem. Sólo una `R` explícita de
 * ARCA es `RECHAZADO`; lo incierto es `POR_VERIFICAR`; una falla local (prevalidación,
 * serie bloqueada, etc.) es `OMITIDO` con su motivo: nunca se inventa un rechazo.
 */
export function resultadoDeItem(r: AutorizacionFiscalResultado): ResultadoItem {
  const intentoId = r.intentoId ?? null;
  const detalle = detalleDeArca(r);

  if (r.success) return { estado: "AUTORIZADO", motivo: null, intentoId };

  if (r.motivo === "SERIE_CON_RESERVA_ACTIVA") {
    return {
      estado: "OMITIDO",
      motivo: "Serie aguardando verificación de un intento previo",
      intentoId,
    };
  }
  if (r.motivo === "SERIE_OCUPADA") {
    return {
      estado: "OMITIDO",
      motivo: "Serie ocupada por otra autorización en curso: reintentalo en unos minutos",
      intentoId,
    };
  }

  switch (r.estadoVisible) {
    case "Rechazada":
      return { estado: "RECHAZADO", motivo: acotar(detalle ?? "Rechazado por ARCA"), intentoId };
    case "Por verificar":
      return {
        estado: "POR_VERIFICAR",
        motivo: acotar(detalle ?? "Quedó por verificar en ARCA: no se vuelve a emitir"),
        intentoId,
      };
    case "Procesando":
      return { estado: "OMITIDO", motivo: "Se está autorizando en ARCA en este momento", intentoId };
    case "Pendiente":
      return { estado: "OMITIDO", motivo: "Ya está pendiente de procesamiento en otro lote", intentoId };
    case "Inconsistente":
      return {
        estado: "OMITIDO",
        motivo: "Inconsistente con ARCA: requiere resolución supervisada",
        intentoId,
      };
    default:
      return {
        estado: "OMITIDO",
        motivo: acotar(detalle ?? "No se pudo autorizar el comprobante"),
        intentoId,
      };
  }
}

/**
 * Estado del ítem tras una excepción inesperada de `autorizarComprobante`: se relee la
 * factura electrónica. Con envío posible o reserva viva es `POR_VERIFICAR`; sin factura ni
 * número reservado, `OMITIDO`. Si ni siquiera se puede leer, `POR_VERIFICAR`: nunca se
 * supone que no se envió.
 */
async function resultadoTrasExcepcion(
  comprobanteId: bigint,
  tenantId: bigint,
  error: unknown,
): Promise<ResultadoItem> {
  console.error(`[lotes-fiscales] Error no manejado en el comprobante ${comprobanteId}:`, error);
  try {
    const fe = await prisma.facturaElectronica.findFirst({
      where: { ComprobanteId: comprobanteId, TenantId: tenantId },
      select: {
        Estado: true,
        EstadoTecnico: true,
        CAE: true,
        CbteNumero: true,
        IntentoVigenteId: true,
      },
    });
    const intentoId = fe?.IntentoVigenteId ?? null;
    const visible = fe ? estadoVisibleDe(fe, { leaseVigente: false }) : "No";
    switch (visible) {
      case "Sí":
        return { estado: "AUTORIZADO", motivo: null, intentoId };
      case "Rechazada":
        return { estado: "RECHAZADO", motivo: "Rechazado por ARCA", intentoId };
      case "Por verificar":
      case "Procesando":
      case "Pendiente":
        return {
          estado: "POR_VERIFICAR",
          motivo: "Ocurrió un error inesperado: verificalo en ARCA antes de volver a emitir",
          intentoId,
        };
      default:
        return {
          estado: "OMITIDO",
          motivo: "Ocurrió un error inesperado antes de enviarlo a ARCA",
          intentoId,
        };
    }
  } catch {
    return {
      estado: "POR_VERIFICAR",
      motivo: "Ocurrió un error inesperado: verificalo en ARCA antes de volver a emitir",
      intentoId: null,
    };
  }
}

interface ContextoTramo {
  loteId: bigint;
  tenantId: bigint;
  usuarioIniciadorId: bigint | null;
  accion: AccionLote;
  /** Acceso del iniciador a cada sucursal, releído al principio del tramo (una consulta por sucursal). */
  acceso: Map<string, boolean>;
  esperar: (ms: number) => Promise<void>;
}

/** ¿Sigue pudiendo el iniciador del lote operar esa sucursal? (permiso releído, cacheado en el tramo). */
async function iniciadorPuedeOperar(ctx: ContextoTramo, sucursalId: bigint): Promise<boolean> {
  if (ctx.usuarioIniciadorId == null) return false;
  const clave = sucursalId.toString();
  const cacheado = ctx.acceso.get(clave);
  if (cacheado !== undefined) return cacheado;
  const autorizacion = await resolverAutorizacionFiscal(prisma, {
    tenantId: ctx.tenantId,
    usuarioId: ctx.usuarioIniciadorId,
    sucursalId,
  });
  const puede = autorizacion[CAPACIDAD[ctx.accion]];
  ctx.acceso.set(clave, puede);
  return puede;
}

/**
 * Consulta UN comprobante en ARCA. Nunca cambia la factura: solo guarda qué respondió. Un
 * error de consulta queda como `OMITIDO` con su motivo, no como verificado.
 */
async function verificarItem(ctx: ContextoTramo, comprobanteId: bigint): Promise<ResultadoItem> {
  try {
    const r = await verificarEnArca(comprobanteId, ctx.tenantId, ctx.usuarioIniciadorId!);
    if (r.eventoId != null) {
      // Marca la consulta como parte del lote; si falla, solo se ve también como individual
      await prisma.eventoIntentoFiscal
        .updateMany({ where: { Id: r.eventoId, TenantId: ctx.tenantId }, data: { LoteId: ctx.loteId } })
        .catch((error) =>
          console.error(`[lotes-fiscales] No se pudo asociar la consulta al lote ${ctx.loteId}:`, error),
        );
    }
    // Coincide y acá ya está autorizada: no hay nada que recuperar
    const vigente =
      r.estadoObservado === "AUTORIZADO_EN_ARCA_COINCIDE" && r.estadoVisible === "Sí";
    return {
      estado: r.estadoObservado === "ERROR_CONSULTA" ? "OMITIDO" : "VERIFICADO",
      motivo: vigente ? "Confirmado vigente en ARCA" : acotar(r.mensaje),
      intentoId: r.intentoId ?? null,
      verificacion: vigente ? "VIGENTE" : r.estadoObservado,
    };
  } catch (error) {
    // Un 404/409 (sin intento o sin identidad congelada) trae un mensaje para el usuario
    const conocido = error instanceof AppErrorClass && error.statusCode < 500;
    if (!conocido) {
      console.error(`[lotes-fiscales] Falló la verificación del comprobante ${comprobanteId}:`, error);
    }
    return {
      estado: "OMITIDO",
      motivo: conocido ? acotar(error.message) : "No se pudo consultar ARCA: probá de nuevo más tarde",
      intentoId: null,
      verificacion: conocido ? undefined : "ERROR_CONSULTA",
    };
  }
}

/** Procesa UN ítem ya reclamado. Nunca lanza. */
async function procesarItem(ctx: ContextoTramo, comprobanteId: bigint): Promise<ResultadoItem> {
  try {
    const comprobante = await prisma.comprobante.findFirst({
      where: { Id: comprobanteId, TenantId: ctx.tenantId, EstaEliminado: false },
      select: { SucursalId: true, FacturaElectronica: { select: { Id: true } } },
    });
    if (!comprobante) {
      return { estado: "OMITIDO", motivo: "Comprobante no encontrado", intentoId: null };
    }
    if (comprobante.SucursalId == null) {
      return { estado: "OMITIDO", motivo: "Sin sucursal asignada", intentoId: null };
    }
    // El permiso se vuelve a mirar: pudo revocarse entre el alta del lote y este ítem
    if (!(await iniciadorPuedeOperar(ctx, comprobante.SucursalId))) {
      return {
        estado: "OMITIDO",
        motivo: "El usuario que inició el lote ya no tiene permiso sobre la sucursal del comprobante",
        intentoId: null,
      };
    }

    if (ctx.accion === "verificar") return await verificarItem(ctx, comprobanteId);

    let resultado: AutorizacionFiscalResultado | undefined;
    for (let intento = 0; intento <= REINTENTOS_SERIE_OCUPADA; intento++) {
      resultado = await autorizarComprobante(comprobanteId, ctx.tenantId, comprobante.SucursalId, {
        tipoAccion: comprobante.FacturaElectronica ? "REPROCESO" : "SOLICITUD_INICIAL",
        procesoOrigen: "LOTE",
        usuarioId: ctx.usuarioIniciadorId,
        loteId: ctx.loteId,
      });
      // Sólo se reintenta cuando no se envió nada y la serie estaba ocupada
      const sinEnvio =
        !resultado.success &&
        (resultado.motivo === "SERIE_OCUPADA" ||
          (resultado.motivo === "LEASE_PERDIDO" && resultado.estadoVisible !== "Por verificar"));
      if (!sinEnvio || intento === REINTENTOS_SERIE_OCUPADA) break;
      await ctx.esperar(ESPERA_SERIE_OCUPADA_MS);
    }
    return resultadoDeItem(resultado!);
  } catch (error) {
    if (ctx.accion === "verificar") {
      console.error(`[lotes-fiscales] Falló la verificación del comprobante ${comprobanteId}:`, error);
      return {
        estado: "OMITIDO",
        motivo: "No se pudo consultar ARCA: probá de nuevo más tarde",
        intentoId: null,
        verificacion: "ERROR_CONSULTA",
      };
    }
    return resultadoTrasExcepcion(comprobanteId, ctx.tenantId, error);
  }
}

// ---------------------------------------------------------------------------
// Tramo de procesamiento
// ---------------------------------------------------------------------------

export interface OpcionesTramo {
  /** Origen (`https://dominio`) para re-disparar la continuación. Sin él, el lote lo retoma la consulta o el cron. */
  origen?: string | null;
  presupuestoMs?: number;
  ahoraMs?: () => number;
  esperar?: (ms: number) => Promise<void>;
  /** Re-disparo de la continuación (por defecto, la llamada firmada). */
  continuar?: (loteId: bigint, origen: string) => Promise<boolean>;
}

export type EstadoTramo =
  | "LEASE_NO_TOMADO"
  | "LEASE_PERDIDO"
  | "CONTINUA"
  | "PAUSADO"
  | "FINALIZADO";

export interface ResultadoTramo {
  estado: EstadoTramo;
  procesados: number;
}

const esperarReal = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

/**
 * Un tramo del lote: toma el lease, procesa ítems en orden hasta agotar el presupuesto y,
 * si quedan pendientes, suelta el lease y dispara la continuación firmada.
 *
 * - `LEASE_NO_TOMADO`: otro procesador tiene el lote (o ya terminó); no se hace nada.
 * - `LEASE_PERDIDO`: se venció el lease a mitad de tramo y lo tomó otro; se corta sin tocar nada.
 * - `CONTINUA`: quedan pendientes y se disparó la continuación.
 * - `PAUSADO`: quedan pendientes pero no se pudo disparar (sin origen o falló la llamada);
 *   el lote queda sin lease para que lo retome la consulta de su estado o el cron.
 * - `FINALIZADO`: no queda nada pendiente.
 */
export async function procesarTramo(
  loteId: bigint,
  opciones: OpcionesTramo = {},
): Promise<ResultadoTramo> {
  const ahoraMs = opciones.ahoraMs ?? Date.now;
  const presupuesto = opciones.presupuestoMs ?? PRESUPUESTO_TRAMO_MS;
  const inicio = ahoraMs();
  const owner = randomUUID();

  if (!(await tomarLeaseLote(loteId, owner, new Date(inicio)))) {
    return { estado: "LEASE_NO_TOMADO", procesados: 0 };
  }

  let procesados = 0;
  try {
    const lote = await prisma.loteAutorizacionFiscal.findUnique({
      where: { Id: loteId },
      select: { TenantId: true, UsuarioIniciadorId: true, TipoAccion: true },
    });
    if (!lote) {
      return { estado: "LEASE_NO_TOMADO", procesados: 0 };
    }

    const ctx: ContextoTramo = {
      loteId,
      tenantId: lote.TenantId,
      usuarioIniciadorId: lote.UsuarioIniciadorId,
      accion: lote.TipoAccion === "VERIFICACION_MASIVA" ? "verificar" : "autorizar",
      acceso: new Map(),
      esperar: opciones.esperar ?? esperarReal,
    };

    for (;;) {
      if (ahoraMs() - inicio >= presupuesto) break;

      const item = await prisma.loteAutorizacionFiscalItem.findFirst({
        where: { LoteId: loteId, Estado: "PENDIENTE" },
        orderBy: { Orden: "asc" },
        select: { Id: true, ComprobanteId: true },
      });
      if (!item) break;

      // Reclamo del ítem: si otro lo tomó entre la lectura y acá, se sigue con el siguiente
      const reclamo = await prisma.loteAutorizacionFiscalItem.updateMany({
        where: { Id: item.Id, Estado: "PENDIENTE" },
        data: { Estado: "PROCESANDO" },
      });
      if (reclamo.count !== 1) continue;

      const resultado = await procesarItem(ctx, item.ComprobanteId);
      await prisma.loteAutorizacionFiscalItem.updateMany({
        where: { Id: item.Id },
        data: {
          Estado: resultado.estado,
          Motivo: acotar(resultado.motivo),
          IntentoId: resultado.intentoId,
          ...(resultado.verificacion && { ResultadoVerificacion: resultado.verificacion }),
          FechaProcesado: new Date(ahoraMs()),
        },
      });
      procesados++;

      const sync = await sincronizarProgreso(loteId, owner, new Date(ahoraMs()));
      if (!sync.leaseVigente) return { estado: "LEASE_PERDIDO", procesados };
    }

    // Cierre: si no queda nada pendiente se finaliza; si no, se suelta el lease
    const final = await sincronizarProgreso(loteId, owner, new Date(ahoraMs()), true);
    if (!final.leaseVigente) return { estado: "LEASE_PERDIDO", procesados };
    if (final.progreso.pendientes === 0) return { estado: "FINALIZADO", procesados };

    await liberarLeaseLote(loteId, owner);
    if (opciones.origen) {
      const continuar = opciones.continuar ?? dispararContinuacion;
      const disparado = await continuar(loteId, opciones.origen);
      if (disparado) return { estado: "CONTINUA", procesados };
    }
    return { estado: "PAUSADO", procesados };
  } catch (error) {
    // Un error de base a mitad de tramo: el lease vence solo y el lote lo retoma la consulta o el cron
    console.error(`[lotes-fiscales] El tramo del lote ${loteId} se cortó por un error:`, error);
    return { estado: "PAUSADO", procesados };
  }
}

// ---------------------------------------------------------------------------
// Continuación firmada y agenda con after()
// ---------------------------------------------------------------------------

/** Ruta interna que continúa un lote. */
export const rutaContinuacion = (loteId: bigint | string) =>
  `/api/facturacion/lotes/${loteId}/continuar`;

/**
 * Valida la firma de una llamada interna o de cron: `Authorization: Bearer CRON_SECRET`
 * (mismo patrón que `cron/suscripciones`). Sin `CRON_SECRET` sólo se acepta desde localhost
 * (desarrollo). Compara en tiempo constante.
 */
export function firmaInternaValida(req: Pick<NextRequest, "headers">): boolean {
  const secreto = process.env.CRON_SECRET;
  if (secreto) {
    const recibido = Buffer.from(req.headers.get("authorization") ?? "");
    const esperado = Buffer.from(`Bearer ${secreto}`);
    return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
  }
  // Sin secreto: solo en desarrollo local (el header Host se puede falsificar).
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL) return false;
  const host = req.headers.get("host") || "";
  return host.startsWith("localhost") || host.startsWith("127.0.0.1");
}

/**
 * Origen (`https://dominio`) para la llamada interna de continuación. NO se toma del header
 * `Host` del pedido (no es de fiar y la llamada lleva el secreto): sale del entorno de Vercel
 * (dominio de producción o del deployment) o, en desarrollo, de localhost. `null` = no se puede
 * re-disparar (el lote lo retoma la consulta de su estado o el cron).
 */
export function origenInterno(req: Pick<NextRequest, "headers" | "nextUrl">): string | null {
  const produccion = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL_ENV === "production" && produccion) return `https://${produccion}`;
  const deployment = process.env.VERCEL_URL;
  if (deployment) return `https://${deployment}`;
  const host = req.headers.get("host") || "";
  if (host.startsWith("localhost") || host.startsWith("127.0.0.1")) return req.nextUrl.origin;
  return null;
}

/** Llamada firmada a la ruta de continuación. `true` si respondió 2xx. Nunca lanza. */
export async function dispararContinuacion(loteId: bigint, origen: string): Promise<boolean> {
  const secreto = process.env.CRON_SECRET;
  try {
    const respuesta = await fetch(`${origen}${rutaContinuacion(loteId)}`, {
      method: "POST",
      headers: secreto ? { Authorization: `Bearer ${secreto}` } : {},
      signal: AbortSignal.timeout(10_000),
    });
    if (!respuesta.ok) {
      console.error(
        `[lotes-fiscales] La continuación del lote ${loteId} respondió ${respuesta.status}`,
      );
    }
    return respuesta.ok;
  } catch (error) {
    console.error(`[lotes-fiscales] No se pudo disparar la continuación del lote ${loteId}:`, error);
    return false;
  }
}

/**
 * Agenda un tramo del lote con `after()` (corre después de responder, dentro del tiempo de la
 * función). Fuera de un request real `after` lanza: se registra y el lote queda para la
 * consulta de su estado o el cron.
 */
export function programarTramoLote(loteId: bigint, origen: string | null): boolean {
  try {
    after(async () => {
      try {
        await procesarTramo(loteId, { origen });
      } catch (error) {
        console.error(`[lotes-fiscales] El tramo del lote ${loteId} falló:`, error);
      }
    });
    return true;
  } catch (error) {
    console.error(`[lotes-fiscales] No se pudo programar el tramo del lote ${loteId}:`, error);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Lectura y cancelación
// ---------------------------------------------------------------------------

export interface SesionLote {
  tenantId: number;
  usuarioId: number;
  isAdministrador: boolean;
  isSuperAdmin: boolean;
}

export interface ItemDeLote {
  comprobanteId: bigint;
  numero: number | null;
  tipoComprobante: number | null;
  sucursalId: bigint | null;
  orden: number;
  estado: string;
  motivo: string | null;
  resultadoVerificacion: string | null;
  intentoId: bigint | null;
  fechaProcesado: Date | null;
}

export interface LoteLeido {
  lote: {
    id: bigint;
    tipoAccion: string;
    estadoGeneral: string;
    usuarioIniciadorId: bigint | null;
    usuario: string | null;
    fechaCreacion: Date;
    fechaFinalizacion: Date | null;
  };
  progreso: ProgresoLote;
  items: ItemDeLote[];
  /** El lote estaba frenado y hay que re-dispararlo. */
  frenado: boolean;
}

/**
 * Lee un lote del comercio con el detalle de los ítems de las sucursales a las que el
 * usuario tiene acceso (`consultarComprobantes`; sin sucursal, sólo ADMINISTRADOR/SUPERADMIN).
 * El progreso se calcula sobre lo que el usuario puede ver. `null` = el lote no existe en el
 * comercio, o no tiene acceso a ninguna de sus sucursales (se responde 404, sin filtrar su existencia).
 */
export async function leerLote(
  sesion: SesionLote,
  loteId: bigint,
  ahora: Date = new Date(),
): Promise<LoteLeido | null> {
  const tenantId = BigInt(sesion.tenantId);
  const lote = await prisma.loteAutorizacionFiscal.findFirst({
    where: { Id: loteId, TenantId: tenantId },
    select: {
      Id: true,
      TipoAccion: true,
      EstadoGeneral: true,
      UsuarioIniciadorId: true,
      UsuarioIniciador: { select: { Nombre: true } },
      FechaCreacion: true,
      FechaFinalizacion: true,
      LeaseExpiraEn: true,
    },
  });
  if (!lote) return null;

  const filas = await prisma.loteAutorizacionFiscalItem.findMany({
    where: { LoteId: loteId },
    orderBy: { Orden: "asc" },
    select: {
      ComprobanteId: true,
      Orden: true,
      Estado: true,
      Motivo: true,
      ResultadoVerificacion: true,
      IntentoId: true,
      FechaProcesado: true,
      Comprobante: { select: { Numero: true, TipoComprobante: true, SucursalId: true } },
    },
  });

  const acceso = await accesosPorSucursal(
    sesion,
    filas.map((f) => f.Comprobante?.SucursalId ?? null),
    "consultarComprobantes",
  );
  const visibles = filas.filter((f) => {
    const sucursalId = f.Comprobante?.SucursalId ?? null;
    return sucursalId == null
      ? acceso.sinSucursal
      : acceso.porSucursal.get(sucursalId.toString()) === true;
  });
  if (filas.length > 0 && visibles.length === 0) return null;

  const progreso = calcularProgreso(visibles.map((f) => ({ Estado: f.Estado, FechaProcesado: f.FechaProcesado })));
  // Frenado se decide con los pendientes de TODO el lote: lo que el usuario no ve igual hay que terminarlo
  const pendientesTotales = filas.filter(
    (f) => f.Estado === "PENDIENTE" || f.Estado === "PROCESANDO",
  ).length;

  return {
    lote: {
      id: lote.Id,
      tipoAccion: lote.TipoAccion,
      estadoGeneral: lote.EstadoGeneral,
      usuarioIniciadorId: lote.UsuarioIniciadorId,
      usuario: lote.UsuarioIniciador?.Nombre ?? null,
      fechaCreacion: lote.FechaCreacion,
      fechaFinalizacion: lote.FechaFinalizacion,
    },
    progreso,
    items: visibles.map((f) => ({
      comprobanteId: f.ComprobanteId,
      numero: f.Comprobante?.Numero ?? null,
      tipoComprobante: f.Comprobante?.TipoComprobante ?? null,
      sucursalId: f.Comprobante?.SucursalId ?? null,
      orden: f.Orden,
      estado: f.Estado,
      motivo: f.Motivo,
      resultadoVerificacion: f.ResultadoVerificacion ?? null,
      intentoId: f.IntentoId,
      fechaProcesado: f.FechaProcesado,
    })),
    frenado: esLoteFrenado(lote, pendientesTotales, ahora),
  };
}

/** Acceso del usuario a cada sucursal distinta (una consulta por sucursal) con una capacidad fiscal. */
async function accesosPorSucursal(
  sesion: SesionLote,
  sucursales: (bigint | null)[],
  capacidad: "consultarComprobantes" | "gestionarComprobantes" | "verificarArca",
): Promise<{ porSucursal: Map<string, boolean>; sinSucursal: boolean }> {
  const porSucursal = new Map<string, boolean>();
  for (const sucursalId of new Set(sucursales.filter((s): s is bigint => s != null))) {
    const autorizacion = await resolverAutorizacionFiscal(prisma, {
      tenantId: sesion.tenantId,
      usuarioId: sesion.usuarioId,
      sucursalId,
    });
    porSucursal.set(sucursalId.toString(), autorizacion[capacidad]);
  }
  // Un comprobante sin sucursal sólo lo ve/opera ADMINISTRADOR o SUPERADMIN
  return { porSucursal, sinSucursal: sesion.isAdministrador || sesion.isSuperAdmin };
}

export interface LoteDeLista {
  id: number;
  tipoAccion: string;
  estadoGeneral: string;
  usuario: string | null;
  fechaCreacion: string;
  fechaFinalizacion: string | null;
  progreso: ProgresoLote;
}

/**
 * Lotes del comercio, del más nuevo al más viejo. Solo los que tienen algún comprobante de las
 * sucursales del usuario (`visibles`), y con el progreso contado sobre esos comprobantes.
 */
export async function listarLotes(
  tenantId: bigint,
  visibles: Prisma.ComprobanteWhereInput,
  { page, limit }: { page: number; limit: number },
): Promise<{ data: LoteDeLista[]; total: number }> {
  const comprobante = { is: visibles };
  const where = { TenantId: tenantId, Items: { some: { Comprobante: comprobante } } };
  const [lotes, total] = await Promise.all([
    prisma.loteAutorizacionFiscal.findMany({
      where,
      orderBy: [{ FechaCreacion: "desc" }, { Id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        TipoAccion: true,
        EstadoGeneral: true,
        UsuarioIniciador: { select: { Nombre: true } },
        FechaCreacion: true,
        FechaFinalizacion: true,
      },
    }),
    prisma.loteAutorizacionFiscal.count({ where }),
  ]);
  if (lotes.length === 0) return { data: [], total };

  const items = await prisma.loteAutorizacionFiscalItem.findMany({
    where: { LoteId: { in: lotes.map((l) => l.Id) }, Comprobante: comprobante },
    select: { LoteId: true, Estado: true, FechaProcesado: true },
  });
  const porLote = new Map<bigint, ItemParaProgreso[]>();
  for (const item of items) {
    const lista = porLote.get(item.LoteId);
    if (lista) lista.push(item);
    else porLote.set(item.LoteId, [item]);
  }

  return {
    total,
    data: lotes.map((l) => ({
      id: Number(l.Id),
      tipoAccion: l.TipoAccion,
      estadoGeneral: l.EstadoGeneral,
      usuario: l.UsuarioIniciador?.Nombre ?? null,
      fechaCreacion: l.FechaCreacion.toISOString(),
      fechaFinalizacion: l.FechaFinalizacion?.toISOString() ?? null,
      progreso: calcularProgreso(porLote.get(l.Id) ?? []),
    })),
  };
}

export interface ResultadoCancelacion {
  /** Ítems que pasaron de `PENDIENTE` a `CANCELADO`. */
  cancelados: number;
  /** `false` = el lote no existe en el comercio. */
  encontrado: boolean;
}

/**
 * Cancela los ítems todavía `PENDIENTE` de las sucursales que el usuario puede gestionar
 * (`comprobantes:set`; `comprobantes:get` si es una verificación). Los que ya se están procesando o ya tienen resultado no se tocan: la
 * solicitud fiscal iniciada sigue su curso. Si no queda nada por procesar y no hay lease vivo,
 * el lote queda `CANCELADO` (si el tramo en curso lo cierra, lo hace él).
 */
export async function cancelarLote(
  sesion: SesionLote,
  loteId: bigint,
  ahora: Date = new Date(),
): Promise<ResultadoCancelacion> {
  const tenantId = BigInt(sesion.tenantId);
  const lote = await prisma.loteAutorizacionFiscal.findFirst({
    where: { Id: loteId, TenantId: tenantId },
    select: { Id: true, EstadoGeneral: true, TipoAccion: true },
  });
  if (!lote) return { cancelados: 0, encontrado: false };
  if (lote.EstadoGeneral !== "PENDIENTE" && lote.EstadoGeneral !== "PROCESANDO") {
    return { cancelados: 0, encontrado: true };
  }

  const pendientes = await prisma.loteAutorizacionFiscalItem.findMany({
    where: { LoteId: loteId, Estado: "PENDIENTE" },
    select: { Id: true, Comprobante: { select: { SucursalId: true } } },
  });
  const acceso = await accesosPorSucursal(
    sesion,
    pendientes.map((p) => p.Comprobante?.SucursalId ?? null),
    lote.TipoAccion === "VERIFICACION_MASIVA" ? "verificarArca" : "gestionarComprobantes",
  );
  const idsACancelar = pendientes
    .filter((p) => {
      const sucursalId = p.Comprobante?.SucursalId ?? null;
      return sucursalId == null
        ? acceso.sinSucursal
        : acceso.porSucursal.get(sucursalId.toString()) === true;
    })
    .map((p) => p.Id);

  let cancelados = 0;
  if (idsACancelar.length > 0) {
    // `Estado: PENDIENTE` en el where: un ítem que el tramo reclamó entre medio no se cancela
    const resultado = await prisma.loteAutorizacionFiscalItem.updateMany({
      where: { Id: { in: idsACancelar }, Estado: "PENDIENTE" },
      data: { Estado: "CANCELADO", Motivo: "Cancelado antes de procesarse" },
    });
    cancelados = resultado.count;
  }

  // Sin pendientes ni ítems en curso y sin nadie procesando: se cierra acá. Si hay un tramo
  // con el lease vivo, lo cierra él (queda `CANCELADO` porque hay ítems cancelados).
  const items = await prisma.loteAutorizacionFiscalItem.findMany({
    where: { LoteId: loteId },
    select: { Estado: true, FechaProcesado: true },
  });
  const progreso = calcularProgreso(items);
  if (progreso.pendientes === 0) {
    await prisma.loteAutorizacionFiscal.updateMany({
      where: {
        Id: loteId,
        EstadoGeneral: { in: ["PENDIENTE", "PROCESANDO"] },
        OR: [{ LeaseOwner: null }, { LeaseExpiraEn: null }, { LeaseExpiraEn: { lte: ahora } }],
      },
      data: {
        EstadoGeneral: "CANCELADO",
        FechaFinalizacion: ahora,
        CantidadProcesada: progreso.procesados,
        Autorizados: progreso.autorizados,
        Rechazados: progreso.rechazados,
        PorVerificar: progreso.porVerificar,
        Omitidos: progreso.omitidos,
        Pendientes: 0,
      },
    });
  }

  return { cancelados, encontrado: true };
}

/**
 * Lotes abiertos y sin tocar desde hace un rato, con ítems pendientes (los retoma el cron
 * diario). Sólo ids: cada uno corre en su propia invocación por la ruta de continuación.
 */
export async function lotesFrenados(
  ahora: Date = new Date(),
  limite = MAX_LOTES_POR_CRON,
): Promise<bigint[]> {
  const lotes = await prisma.loteAutorizacionFiscal.findMany({
    where: {
      EstadoGeneral: { in: ["PENDIENTE", "PROCESANDO"] },
      FechaActualizacion: { lte: new Date(ahora.getTime() - LOTE_FRENADO_CRON_MS) },
      OR: [{ LeaseExpiraEn: null }, { LeaseExpiraEn: { lte: ahora } }],
      Items: { some: { Estado: { in: ["PENDIENTE", "PROCESANDO"] } } },
    },
    orderBy: { FechaActualizacion: "asc" },
    take: limite,
    select: { Id: true },
  });
  return lotes.map((l) => l.Id);
}
