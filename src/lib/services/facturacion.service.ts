/**
 * Servicio orquestador de facturación electrónica.
 * Coordina la creación de comprobantes locales con la autorización ARCA.
 */

import prisma from "@/DB/prisma";
import { diaComprobante } from "@/lib/comprobantes/fechaComprobante";
import {
  getArcaConfig,
  getPuntoVentaSucursal,
  getUltimoComprobanteAutorizado,
  autorizarVoucher,
  interpretarErrorArca,
  ArcaPrevalidacionError,
  ArcaTransporteError,
  type ArcaConfig,
  type VoucherData,
  type VoucherResult,
  type AutorizarComprobanteResult,
} from "./arca.service";
import type { TipoAccionFiscal } from "../../../prisma/generated/prisma";
import {
  ESTADOS_INTENTO_DUENO_VIVO,
  adquirirLease,
  claveSerie,
  consolidar,
  generarOwnerLease,
  liberarLease,
  liberarReservaConEvidencia,
  renovarLease,
  reservarNumero,
  sanitizarJson,
  ComprobanteConIntentoVivoError,
  IntentoConcurrenteError,
  LeasePerdidoError,
  NumeroOcupadoError,
  SerieConReservaActivaError,
  SerieOcupadaError,
  type ConsolidacionAplicada,
  type ConsolidacionTardia,
  type LeaseAdquirido,
  type NumeroReservado,
  type ResultadoConsolidacion,
} from "@/lib/facturacion/serieFiscal";
import {
  estadoVisibleDe,
  type EstadoVisibleFiscal,
} from "@/lib/facturacion/estadoVisible";
import { parsearFchProceso } from "./wsfev1.client";
import {
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
  CBTE_TIPO_AFIP,
  CONCEPTO_AFIP,
  MONEDA_LOCAL_A_AFIP,
  PORCENTAJE_IVA_A_AFIP,
  ESTADO_FACTURA_ELECTRONICA,
  RESULTADO_AFIP,
  DOC_TIPO_AFIP,
  CONDICION_IVA_AFIP,
  condicionIvaAfipDesdeDescripcion,
  esCondicionMonotributo,
  letraValidaParaReceptor,
  requiereAutorizacionAfip,
  getCbteTipoNotaCredito,
  getCbteTipoNotaDebito,
} from "@/lib/constants/afip";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";

// Reexportado para quien ya importa del servicio (rutas, lotes, tablero)
export { estadoVisibleDe, type EstadoVisibleFiscal };

// Verificar, Recuperar y Resolver (SPEC-FISC-003 T07): viven en `recuperacion.ts`
export {
  ACCIONES_RESOLUCION,
  MOTIVO_RESOLUCION_MIN,
  recuperarAutorizacion,
  resolverInconsistencia,
  verificarEnArca,
  type AccionRecuperacion,
  type AccionResolucion,
  type EstadoObservadoArca,
  type ResultadoRecuperacion,
  type ResultadoResolucion,
  type ResultadoVerificacion,
} from "@/lib/facturacion/recuperacion";

/**
 * Vuelve a tomar la foto de impresión una vez guardado el CAE, para que el
 * comprobante quede con los datos fiscales. Si falla, solo se registra: nunca
 * se pierde ni se revierte el CAE por la foto.
 */
async function retomarFotoTrasAutorizar(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<void> {
  try {
    await tomarFotoComprobante(prisma, comprobanteId, tenantId);
  } catch (error) {
    console.error(
      `[datosImpresion] No se pudo retomar la foto del comprobante ${comprobanteId} tras autorizarlo:`,
      error,
    );
  }
}

// Interface for the comprobante data we need from the existing system
interface ComprobanteConDetalle {
  Id: bigint;
  TenantId: bigint;
  SucursalId: bigint | null;
  TipoComprobante: number;
  Numero: number;
  Fecha: Date;
  SubTotal: any; // Decimal
  Total: any; // Decimal
  Iva21: any; // Decimal
  Iva105: any; // Decimal
  Descuento: any; // Decimal
  Comprobante_Factura?: {
    ClienteId: bigint;
    Persona_Cliente: {
      CondicionIvaId: bigint;
      CondicionIva?: {
        Descripcion: string;
      };
      Persona: {
        Dni: string | null;
      };
    };
  } | null;
  // Presente solo cuando el comprobante es una Nota de Crédito: apunta a la
  // factura que se está acreditando (para tomar su cliente y verificar que
  // ya haya sido autorizada por AFIP antes de declarar la NC).
  Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante?: {
    ComprobanteId: bigint;
    Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: FacturaAsociada;
  } | null;
  // Igual, cuando el comprobante es una Nota de Débito.
  Comprobante_NotaDebito?: {
    ComprobanteId: bigint;
    FacturaAsociada: FacturaAsociada;
  } | null;
  DetalleComprobante: Array<{
    Cantidad: any;
    Precio: any;
    SubTotal: any;
    /** Alícuota del renglón (%). */
    Iva: any;
    /** Null en renglones sin artículo (concepto de una Nota de Débito). */
    Articulo: {
      Iva: {
        Porcentaje: any;
      };
    } | null;
  }>;
}

/** Factura que corrige una Nota de Crédito o de Débito. */
interface FacturaAsociada {
  TipoComprobante: number;
  Comprobante_Factura?: {
    ClienteId: bigint;
    Persona_Cliente: {
      CondicionIvaId: bigint;
      CondicionIva?: {
        Descripcion: string;
      };
      Persona: {
        Dni: string | null;
      };
    };
  } | null;
  FacturaElectronica?: {
    Estado: string;
    PuntoVenta: number;
    CbteNumero: number;
  } | null;
}

/**
 * Si el comprobante es una Nota de Crédito o de Débito, devuelve los datos de
 * la factura que corrige (tipo, cliente, y su FacturaElectronica ya
 * autorizada por AFIP). Devuelve null para cualquier otro tipo, o si la nota
 * no tiene la relación cargada.
 */
function resolverFacturaAsociada(
  comprobante: ComprobanteConDetalle,
): FacturaAsociada | null {
  return (
    comprobante.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
      ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante ??
    comprobante.Comprobante_NotaDebito?.FacturaAsociada ??
    null
  );
}

/** Include de Prisma con lo que hace falta de la factura asociada. */
const INCLUDE_FACTURA_ASOCIADA = {
  Comprobante_Factura: {
    include: {
      Persona_Cliente: {
        include: {
          Persona: { select: { Dni: true } },
          CondicionIva: { select: { Descripcion: true } },
        },
      },
    },
  },
  FacturaElectronica: {
    select: { Estado: true, PuntoVenta: true, CbteNumero: true },
  },
} as const;

/**
 * Verifica si la facturación electrónica está habilitada para un tenant.
 */
export async function isFacturacionElectronicaHabilitada(
  tenantId: bigint,
): Promise<boolean> {
  const [config, incluyeAFIP] = await Promise.all([
    prisma.configuracion.findFirst({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
      },
      select: {
        AfipHabilitado: true,
        AfipCertificado: true,
        AfipClavePrivada: true,
      },
    }),
    planIncluyeAFIP(Number(tenantId)),
  ]);

  if (!incluyeAFIP) return false;

  return !!(
    config?.AfipHabilitado &&
    config?.AfipCertificado &&
    config?.AfipClavePrivada
  );
}

// ---------------------------------------------------------------------------
// Autorización por fases (SPEC-FISC-003, T06 — §9.1 de la spec)
// ---------------------------------------------------------------------------

/** Por qué una autorización no se completó (para que consumidores y tests distingan el caso). */
export type MotivoFiscal =
  | "PREVALIDACION"
  | "ESTADO_BLOQUEANTE"
  | "SERIE_OCUPADA"
  | "SERIE_CON_RESERVA_ACTIVA"
  | "LEASE_PERDIDO"
  | "NUMERO_OCUPADO"
  | "COMPROBANTE_CON_INTENTO_VIVO"
  | "ERROR_CONSULTA_ARCA"
  | "ERROR_AUTENTICACION_ARCA"
  | "RESULTADO_INCIERTO"
  | "RECHAZO_ARCA"
  | "RESPUESTA_TARDIA"
  | "ERROR_GUARDADO";

/**
 * Resultado de `autorizarComprobante`: la forma de siempre más el estado visible (§8.1)
 * y el intento que lo originó.
 */
export interface AutorizacionFiscalResultado extends AutorizarComprobanteResult {
  /** Estado visible del comprobante después de la operación. */
  estadoVisible: EstadoVisibleFiscal;
  /** `Id` del intento fiscal (`IntentoFacturaElectronica`) que se creó o el vigente que bloquea. */
  intentoId?: bigint;
  /** Solo cuando `success` es `false`. */
  motivo?: MotivoFiscal;
}

/** Datos opcionales de quién y por qué dispara la autorización (van al intento). */
export interface OpcionesAutorizacion {
  /** Por defecto `SOLICITUD_INICIAL` si el comprobante no tiene factura electrónica, si no `NUEVO_INTENTO`. */
  tipoAccion?: TipoAccionFiscal;
  /** `VENTA`, `COBRO`, `NOTA_CREDITO`, `NOTA_DEBITO`, `REPROCESO`, `LOTE`, `MANUAL`… Por defecto `AUTORIZACION`. */
  procesoOrigen?: string;
  usuarioId?: bigint | null;
  loteId?: bigint | null;
}

const MENSAJE_PROCESANDO =
  "Este comprobante se está autorizando en ARCA en este momento. Esperá unos segundos y consultá su estado.";
const MENSAJE_POR_VERIFICAR =
  "Este comprobante tiene una solicitud a ARCA sin resultado definitivo. Verificalo en ARCA antes de volver a autorizarlo: no se pide otro número.";
const MENSAJE_INCONSISTENTE =
  "Este comprobante quedó inconsistente con ARCA y requiere resolución supervisada.";

/** Lo que hace falta de la factura electrónica para armar una respuesta idempotente. */
interface FeAutorizada {
  Id: bigint;
  CAE: string | null;
  CAEFchVto: Date | null;
  CbteNumero: number | null;
  IntentoVigenteId?: bigint | null;
}

/** Respuesta idempotente: el comprobante ya estaba autorizado, no se vuelve a pedir nada. */
function resultadoYaAutorizado(fe: FeAutorizada): AutorizacionFiscalResultado {
  return {
    success: true,
    cae: fe.CAE ?? undefined,
    caeFchVto: fe.CAEFchVto?.toISOString() || undefined,
    cbteNumero: fe.CbteNumero ?? undefined,
    resultado: RESULTADO_AFIP.APROBADO,
    facturaElectronicaId: fe.Id,
    estadoVisible: "Sí",
    intentoId: fe.IntentoVigenteId ?? undefined,
  };
}

/** Intento con dueño vivo del comprobante, con el lease de su serie (para saber si sigue en ejecución). */
interface IntentoVivo {
  Id: bigint;
  EstadoIntento: string;
  SerieFiscal: { LeaseExpiraEn: Date | null } | null;
}

/**
 * ¿El comprobante ya tiene una solicitud viva, por verificar o inconsistente? Si sí, NO se
 * pide número: se devuelve el estado (la recuperación es de T07). `null` = se puede seguir.
 * Ante la duda (FE `SOLICITANDO` sin intento que la respalde, `PENDIENTE` con número) se
 * asume "Por verificar": nunca se supone que no se envió.
 */
function estadoQueBloquea(
  fe: { Estado: string; EstadoTecnico: string; CAE: string | null; CbteNumero: number | null } | null,
  intentoVivo: IntentoVivo | null,
): EstadoVisibleFiscal | null {
  if (intentoVivo) {
    switch (intentoVivo.EstadoIntento) {
      case "INCONSISTENTE":
        return "Inconsistente";
      case "SOLICITANDO": {
        const vence = intentoVivo.SerieFiscal?.LeaseExpiraEn;
        return vence && vence.getTime() > Date.now() ? "Procesando" : "Por verificar";
      }
      default:
        // RESULTADO_INCIERTO, o AUTORIZADO con la FE sin consolidar: a verificar
        return "Por verificar";
    }
  }
  const visible = estadoVisibleDe(fe, { leaseVigente: false });
  return visible === "Por verificar" || visible === "Inconsistente" ? visible : null;
}

function mensajeDeBloqueo(estado: EstadoVisibleFiscal): string {
  if (estado === "Procesando") return MENSAJE_PROCESANDO;
  if (estado === "Inconsistente") return MENSAJE_INCONSISTENTE;
  return MENSAJE_POR_VERIFICAR;
}

/** Contexto que se va juntando en la Fase 1 y sirve para registrar un `ERROR_PREVALIDACION`. */
interface ContextoPrevalidacion {
  comprobanteId: bigint;
  tenantId: bigint;
  fe: { Id: bigint; Estado: string; EstadoTecnico: string; CAE: string | null; CbteNumero: number | null } | null;
  tipoAccion: TipoAccionFiscal;
  procesoOrigen: string;
  usuarioId: bigint | null;
  loteId: bigint | null;
  arcaConfig?: ArcaConfig | null;
  puntoVenta?: number | null;
  cbteTipo?: number | null;
  payload?: VoucherData | null;
}

const OPCIONES_TX_PREVALIDACION = { timeout: 15_000, maxWait: 10_000 } as const;

/**
 * Registra una falla local ANTES de pedir número: intento `ERROR_PREVALIDACION` (sin número,
 * sin reserva, sin lease). Si la FE ya existe y todavía no se solicitó nada, pasa a
 * `ERROR_PREVALIDACION`; una FE rechazada por ARCA o en otro estado no se toca. Nunca borra
 * ni crea la FE. Si no se puede escribir, se registra el error y se sigue: el mensaje al
 * usuario es lo importante. Devuelve el `Id` del intento o `undefined`.
 */
async function registrarPrevalidacion(
  ctx: ContextoPrevalidacion,
  mensaje: string,
): Promise<bigint | undefined> {
  const identidad =
    ctx.arcaConfig && ctx.puntoVenta && ctx.cbteTipo
      ? {
          CuitEmisor: String(ctx.arcaConfig.cuit),
          EntornoProduccion: ctx.arcaConfig.production,
          PuntoVenta: ctx.puntoVenta,
          CbteTipo: ctx.cbteTipo,
        }
      : {};

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const maximo = await tx.intentoFacturaElectronica.aggregate({
          where: { TenantId: ctx.tenantId, ComprobanteId: ctx.comprobanteId },
          _max: { IntentoNumero: true },
        });
        const intento = await tx.intentoFacturaElectronica.create({
          data: {
            TenantId: ctx.tenantId,
            ComprobanteId: ctx.comprobanteId,
            FacturaElectronicaId: ctx.fe?.Id ?? null,
            IntentoNumero: (maximo._max.IntentoNumero ?? 0) + 1,
            TipoAccion: ctx.tipoAccion,
            EstadoIntento: "ERROR_PREVALIDACION",
            ...identidad,
            PayloadNormalizado: sanitizarJson(ctx.payload ?? {}),
            Mensaje: mensaje,
            UsuarioId: ctx.usuarioId,
            ProcesoOrigen: ctx.procesoOrigen.slice(0, 50),
            LoteId: ctx.loteId,
          },
          select: { Id: true },
        });
        if (
          ctx.fe &&
          (ctx.fe.EstadoTecnico === "NO_SOLICITADA" || ctx.fe.EstadoTecnico === "ERROR_PREVALIDACION")
        ) {
          await tx.facturaElectronica.update({
            where: { Id: ctx.fe.Id },
            data: { EstadoTecnico: "ERROR_PREVALIDACION", Observaciones: mensaje },
          });
        }
        return intento.Id;
      }, OPCIONES_TX_PREVALIDACION);
    } catch (error) {
      // Dos operaciones crearon a la vez el mismo número de intento: se reintenta
      if ((error as { code?: string } | null)?.code === "P2002" && vuelta < 2) continue;
      console.error(
        `[facturacion] No se pudo registrar el error de prevalidación del comprobante ${ctx.comprobanteId}:`,
        error,
      );
      return undefined;
    }
  }
  return undefined;
}

/** Falla local: se registra como `ERROR_PREVALIDACION` y se devuelve el mensaje claro. */
async function prevalidacionFallida(
  ctx: ContextoPrevalidacion,
  mensaje: string,
): Promise<AutorizacionFiscalResultado> {
  const intentoId = await registrarPrevalidacion(ctx, mensaje);
  return {
    success: false,
    errores: mensaje,
    facturaElectronicaId: ctx.fe?.Id,
    estadoVisible: estadoVisibleDe(ctx.fe),
    intentoId,
    motivo: "PREVALIDACION",
  };
}

/**
 * Libera el lease sin esperar al TTL (falló algo ANTES de reservar el número). Es una
 * liberación fenced (owner + fence): si ya lo tomó otro no toca nada, y nunca toca la
 * reserva. Si la base falla, el TTL lo vence solo.
 */
async function liberarLeaseTemprano(serieId: bigint, owner: string, fence: bigint): Promise<void> {
  try {
    await liberarLease(prisma, { serieId, owner, fence });
  } catch {
    // base caída: el TTL lo vence solo
  }
}

function mensajeDeError(error: unknown): string {
  return interpretarErrorArca((error as { message?: string } | null)?.message);
}

/** El comprobante ya tiene un número vivo o autorizado: se re-lee la FE y se responde con lo que hay. */
async function resultadoPorIntentoVivo(
  comprobanteId: bigint,
  motivo: MotivoFiscal,
): Promise<AutorizacionFiscalResultado> {
  const actual = await prisma.facturaElectronica.findUnique({ where: { ComprobanteId: comprobanteId } });
  if (actual?.CAE && actual.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO) {
    return resultadoYaAutorizado(actual);
  }
  const estadoVisible = estadoQueBloquea(actual, null) ?? "Procesando";
  return {
    success: false,
    errores: mensajeDeBloqueo(estadoVisible),
    facturaElectronicaId: actual?.Id,
    intentoId: actual?.IntentoVigenteId ?? undefined,
    estadoVisible,
    motivo,
  };
}

/**
 * Autoriza un comprobante existente contra ARCA.
 * Es el flujo principal que se llama desde la creación de comprobantes.
 *
 * Por fases (§9.1 de la spec), siempre con la llamada a ARCA FUERA de toda transacción:
 *  1. Lectura y prevalidación local, sin locks. Ya autorizado = idempotente. Con una
 *     solicitud viva, por verificar o inconsistente NO se pide número (la recuperación es
 *     de FISC-003 T07). Una falla local queda como `ERROR_PREVALIDACION`, sin lease ni número.
 *  2. Lease de la serie fiscal (`SerieFiscal`, sin `TenantId`). Serie ocupada o con una
 *     reserva de un intento previo: se informa, sin tocar la factura.
 *  3. `FECompUltimoAutorizado` → número → reserva durable (intento `SOLICITANDO` con el
 *     payload congelado) → verificación del fence → `FECAESolicitar`.
 *  4. Consolidación fenced según `clasificacion`: autorizado, rechazo confirmado de ARCA
 *     o incierto (conserva la reserva). Una respuesta tardía queda como evidencia.
 *
 * Nunca borra nada: ni la factura electrónica propia ni la de otro comprobante.
 */
export async function autorizarComprobante(
  comprobanteId: bigint,
  tenantId: bigint,
  sucursalId: bigint,
  opciones: OpcionesAutorizacion = {},
): Promise<AutorizacionFiscalResultado> {
  // =========================================================================
  // FASE 1 — lectura y prevalidación (sin locks)
  // =========================================================================

  // Datos del comprobante con sus detalles
  const comprobante = (await prisma.comprobante.findFirst({
    where: {
      Id: comprobanteId,
      TenantId: tenantId,
      EstaEliminado: false,
    },
    include: {
      Comprobante_Factura: {
        include: {
          Persona_Cliente: {
            include: {
              Persona: {
                select: { Dni: true },
              },
              CondicionIva: {
                select: { Descripcion: true },
              },
            },
          },
        },
      },
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
        include: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
            include: INCLUDE_FACTURA_ASOCIADA,
          },
        },
      },
      Comprobante_NotaDebito: {
        include: { FacturaAsociada: { include: INCLUDE_FACTURA_ASOCIADA } },
      },
      DetalleComprobante: {
        where: { EstaEliminado: false },
        include: {
          Articulo: {
            include: {
              Iva: true,
            },
          },
        },
      },
    },
  })) as unknown as ComprobanteConDetalle | null;

  if (!comprobante) {
    return {
      success: false,
      errores: "Comprobante no encontrado.",
      estadoVisible: "No",
    };
  }

  // Factura electrónica previa: ya autorizada = idempotente
  const facturaElectronica = await prisma.facturaElectronica.findUnique({
    where: { ComprobanteId: comprobanteId },
  });

  if (
    facturaElectronica?.CAE &&
    facturaElectronica.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
  ) {
    return resultadoYaAutorizado(facturaElectronica);
  }

  // Solicitud viva, por verificar o inconsistente: no se pide otro número
  const intentoVivo = facturaElectronica
    ? ((await prisma.intentoFacturaElectronica.findFirst({
        where: {
          TenantId: tenantId,
          ComprobanteId: comprobanteId,
          EstadoIntento: { in: [...ESTADOS_INTENTO_DUENO_VIVO] },
        },
        orderBy: { IntentoNumero: "desc" },
        select: {
          Id: true,
          EstadoIntento: true,
          SerieFiscal: { select: { LeaseExpiraEn: true } },
        },
      })) as IntentoVivo | null)
    : null;
  const bloqueo = estadoQueBloquea(facturaElectronica, intentoVivo);
  if (bloqueo) {
    return {
      success: false,
      errores: mensajeDeBloqueo(bloqueo),
      facturaElectronicaId: facturaElectronica?.Id,
      intentoId: intentoVivo?.Id ?? facturaElectronica?.IntentoVigenteId ?? undefined,
      estadoVisible: bloqueo,
      motivo: "ESTADO_BLOQUEANTE",
    };
  }

  const ctx: ContextoPrevalidacion = {
    comprobanteId,
    tenantId,
    fe: facturaElectronica,
    tipoAccion:
      opciones.tipoAccion ?? (facturaElectronica ? "NUEVO_INTENTO" : "SOLICITUD_INICIAL"),
    procesoOrigen: opciones.procesoOrigen ?? "AUTORIZACION",
    usuarioId: opciones.usuarioId ?? null,
    loteId: opciones.loteId ?? null,
  };

  // Configuración ARCA
  const arcaConfig = await getArcaConfig(tenantId);
  if (!arcaConfig) {
    return prevalidacionFallida(
      ctx,
      "La facturación electrónica no está configurada. Configure el certificado AFIP en Configuración → Fiscal.",
    );
  }
  ctx.arcaConfig = arcaConfig;

  // Punto de venta de la sucursal
  const puntoVenta = await getPuntoVentaSucursal(tenantId, sucursalId);
  if (!puntoVenta) {
    return prevalidacionFallida(
      ctx,
      "La sucursal no tiene un Punto de Venta AFIP asignado. Configure el PDV en Configuración → Fiscal.",
    );
  }
  ctx.puntoVenta = puntoVenta;

  // Tipo de comprobante AFIP
  // Las notas de crédito y débito no tienen un código AFIP propio: la letra
  // (A/B/C) depende de la factura que corrigen.
  const esNotaCredito =
    comprobante.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO;
  const esNotaDebito =
    comprobante.TipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO;
  const facturaAsociada = resolverFacturaAsociada(comprobante);

  let cbteTipoAfip: number | undefined;
  if (esNotaCredito || esNotaDebito) {
    const nombreNota = esNotaCredito ? "Nota de Crédito" : "Nota de Débito";
    if (!facturaAsociada) {
      return prevalidacionFallida(
        ctx,
        `Esta ${nombreNota} no tiene una factura asociada registrada.`,
      );
    }
    cbteTipoAfip =
      (esNotaCredito
        ? getCbteTipoNotaCredito(facturaAsociada.TipoComprobante)
        : getCbteTipoNotaDebito(facturaAsociada.TipoComprobante)) ?? undefined;
    if (!cbteTipoAfip) {
      return prevalidacionFallida(
        ctx,
        `La factura asociada (tipo ${facturaAsociada.TipoComprobante}) no admite ${nombreNota} electrónica.`,
      );
    }
    if (facturaAsociada.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO) {
      return prevalidacionFallida(
        ctx,
        `No se puede emitir la ${nombreNota} electrónica: la factura asociada no fue autorizada por AFIP.`,
      );
    }
  } else {
    cbteTipoAfip = TIPO_COMPROBANTE_LOCAL_A_AFIP[comprobante.TipoComprobante];
  }

  if (!cbteTipoAfip) {
    return prevalidacionFallida(
      ctx,
      `Tipo de comprobante local ${comprobante.TipoComprobante} no tiene mapeo AFIP.`,
    );
  }
  ctx.cbteTipo = cbteTipoAfip;

  // Payload normalizado (sin número: se asigna recién en la Fase 3)
  const voucherBase = prepararDatosAfip(
    comprobante,
    cbteTipoAfip,
    puntoVenta,
    arcaConfig.cuit,
    facturaAsociada,
  );
  ctx.payload = voucherBase;

  // Los comprobantes A identifican al receptor con CUIT: sin él ARCA los
  // rechaza con un mensaje poco claro
  const esComprobanteA = (
    [
      CBTE_TIPO_AFIP.FACTURA_A,
      CBTE_TIPO_AFIP.NOTA_DEBITO_A,
      CBTE_TIPO_AFIP.NOTA_CREDITO_A,
    ] as number[]
  ).includes(cbteTipoAfip);
  // La letra tiene que corresponder a la condición del cliente (RG 5616):
  // si no, ARCA rechaza con el error 10243, poco claro para el usuario.
  if (!letraValidaParaReceptor(cbteTipoAfip, voucherBase.CondicionIVAReceptorId)) {
    const esMonotributo = esCondicionMonotributo(voucherBase.CondicionIVAReceptorId);
    return prevalidacionFallida(
      ctx,
      esComprobanteA
        ? "El comprobante A es solo para clientes Responsables Inscriptos o monotributistas. Revisá la condición de IVA del cliente o emití un comprobante B."
        : esMonotributo
          ? "A un cliente monotributista le corresponde un comprobante A (RG 5003). Cambiá el tipo de comprobante y reprocesalo desde Caja."
          : "A un cliente Responsable Inscripto le corresponde un comprobante A. Cambiá el tipo de comprobante y reprocesalo desde Caja.",
    );
  }

  if (esComprobanteA && voucherBase.DocTipo !== DOC_TIPO_AFIP.CUIT) {
    return prevalidacionFallida(
      ctx,
      "Los comprobantes A requieren el CUIT del cliente. Cargalo en Clientes y reprocesá el comprobante desde Caja.",
    );
  }

  // =========================================================================
  // FASE 2 — lease de la serie fiscal (TX corta, sin tocar la factura si está ocupada)
  // =========================================================================
  const serie = claveSerie({
    cuitEmisor: arcaConfig.cuit,
    entornoProduccion: arcaConfig.production,
    puntoVenta,
    cbteTipo: cbteTipoAfip,
  });
  const owner = generarOwnerLease();

  const sinTurno = (error: unknown): AutorizacionFiscalResultado | null => {
    if (error instanceof SerieConReservaActivaError) {
      return {
        success: false,
        errores: "Serie fiscal aguardando verificación de un intento previo. Reintentá cuando se verifique.",
        facturaElectronicaId: facturaElectronica?.Id,
        estadoVisible: estadoVisibleDe(facturaElectronica),
        motivo: "SERIE_CON_RESERVA_ACTIVA",
      };
    }
    if (error instanceof SerieOcupadaError) {
      return {
        success: false,
        errores: "Otra emisión en curso en esta serie fiscal, reintentá en unos segundos.",
        facturaElectronicaId: facturaElectronica?.Id,
        estadoVisible: estadoVisibleDe(facturaElectronica),
        motivo: "SERIE_OCUPADA",
      };
    }
    return null;
  };

  let lease: LeaseAdquirido;
  try {
    lease = await adquirirLease(prisma, serie, owner);
  } catch (error) {
    const respuesta = sinTurno(error);
    if (respuesta) return respuesta;
    throw error;
  }

  // =========================================================================
  // FASE 3 — número, reserva durable y llamada a ARCA (fuera de toda TX)
  // =========================================================================

  // Último número autorizado por ARCA
  let numero: number;
  try {
    const ultimoNumero = await getUltimoComprobanteAutorizado(
      arcaConfig,
      puntoVenta,
      cbteTipoAfip,
    );
    numero = ultimoNumero + 1;
  } catch (error) {
    await liberarLeaseTemprano(lease.serieId, owner, lease.fence);
    return {
      success: false,
      errores: `Error al consultar último comprobante ARCA: ${mensajeDeError(error)}`,
      facturaElectronicaId: facturaElectronica?.Id,
      estadoVisible: estadoVisibleDe(facturaElectronica),
      motivo: "ERROR_CONSULTA_ARCA",
    };
  }

  // Payload congelado: es exactamente lo que se guarda y lo que se envía
  const voucherData: VoucherData = { ...voucherBase, CbteDesde: numero, CbteHasta: numero };

  // TX 3B: intento SOLICITANDO + reserva durable, fenced por owner + fence
  let reserva: NumeroReservado;
  try {
    reserva = await reservarNumero(prisma, {
      serieId: lease.serieId,
      owner,
      fence: lease.fence,
      comprobanteId,
      tenantId,
      sucursalId,
      numero,
      identidad: {
        cuitEmisor: arcaConfig.cuit,
        entornoProduccion: arcaConfig.production,
        puntoVenta,
        cbteTipo: cbteTipoAfip,
        cbteFch: voucherData.CbteFch,
      },
      payloadNormalizado: voucherData,
      tipoAccion: ctx.tipoAccion,
      usuarioId: ctx.usuarioId,
      procesoOrigen: ctx.procesoOrigen,
      loteId: ctx.loteId,
    });
  } catch (error) {
    await liberarLeaseTemprano(lease.serieId, owner, lease.fence);
    const respuesta = sinTurno(error);
    if (respuesta) return respuesta;
    if (error instanceof LeasePerdidoError) {
      // El proceso perdió su turno (pausa, lease vencido): no se envía nada a ARCA
      return {
        success: false,
        errores: "Se perdió el turno sobre la serie fiscal antes de enviar a ARCA. No se envió nada; reintentá la operación.",
        facturaElectronicaId: facturaElectronica?.Id,
        estadoVisible: estadoVisibleDe(facturaElectronica),
        motivo: "LEASE_PERDIDO",
      };
    }
    if (error instanceof NumeroOcupadoError) {
      return {
        success: false,
        errores: `El número ${error.cbteNumero} de la serie fiscal ya figura ocupado por otra solicitud o comprobante. No se envió nada a ARCA; reintentá en unos minutos.`,
        facturaElectronicaId: facturaElectronica?.Id,
        estadoVisible: estadoVisibleDe(facturaElectronica),
        motivo: "NUMERO_OCUPADO",
      };
    }
    if (
      error instanceof ComprobanteConIntentoVivoError ||
      error instanceof IntentoConcurrenteError
    ) {
      return resultadoPorIntentoVivo(comprobanteId, "COMPROBANTE_CON_INTENTO_VIVO");
    }
    throw error;
  }

  // Última verificación local del fence ANTES de abrir el SOAP: si se perdió, no se envía.
  // (Una ventana no atómica queda siempre: lo que pase después se trata como incierto.)
  try {
    await renovarLease(prisma, { serieId: lease.serieId, owner, fence: lease.fence });
  } catch (error) {
    if (!(error instanceof LeasePerdidoError)) {
      console.error(
        `[facturacion] No se pudo renovar el lease antes de enviar el comprobante ${comprobanteId}:`,
        error,
      );
    }
    // La reserva queda: el intento sigue SOLICITANDO con el lease vencido, o sea "Por verificar"
    return {
      success: false,
      errores: `Se perdió el turno sobre la serie fiscal antes de enviar a ARCA. El número ${numero} queda reservado hasta verificarlo; no se emite otro.`,
      facturaElectronicaId: reserva.facturaElectronicaId,
      intentoId: reserva.intentoId,
      estadoVisible: "Por verificar",
      motivo: "LEASE_PERDIDO",
    };
  }

  // Llamada a ARCA: nunca lanza hacia afuera, siempre se consolida
  let resultado: VoucherResult | undefined;
  let errorEnvio: unknown;
  try {
    resultado = await autorizarVoucher(arcaConfig, voucherData);
  } catch (error) {
    errorEnvio = error;
  }

  // No se envió nada y hay prueba positiva: la reserva se libera con esa evidencia.
  //  - ArcaPrevalidacionError: el cliente validó el comprobante antes de tocar la red.
  //  - ArcaTransporteError en etapa WSAA: falló el login, nada llegó a WSFE.
  // (Un error de transporte en etapa WSFE sí es incierto: ARCA pudo haber procesado el pedido.)
  const noEnvio =
    errorEnvio instanceof ArcaPrevalidacionError
      ? {
          mensaje: errorEnvio.message,
          motivoFiscal: "PREVALIDACION" as const,
          motivoLiberacion: `Falló la prevalidación local antes de enviar a ARCA: ${errorEnvio.message}`,
          detalle: { codigo: errorEnvio.code, mensaje: errorEnvio.message, cbteNumero: numero },
        }
      : errorEnvio instanceof ArcaTransporteError && errorEnvio.etapa === "WSAA"
        ? {
            mensaje: `Error de autenticación con ARCA: ${mensajeDeError(errorEnvio)}. No se envió nada: podés volver a autorizar el comprobante.`,
            motivoFiscal: "ERROR_AUTENTICACION_ARCA" as const,
            motivoLiberacion: `Falló el login en WSAA antes de enviar a WSFE: ${mensajeDeError(errorEnvio)}`,
            detalle: {
              codigo: errorEnvio.code,
              etapa: errorEnvio.etapa,
              operacion: errorEnvio.operacion,
              mensaje: mensajeDeError(errorEnvio),
              cbteNumero: numero,
            },
          }
        : null;
  if (noEnvio) {
    try {
      await liberarReservaConEvidencia(prisma, {
        serieId: lease.serieId,
        owner,
        fence: lease.fence,
        intentoId: reserva.intentoId,
        evidencia: {
          tipo: "NO_ENVIO_DEMOSTRADO",
          motivo: noEnvio.motivoLiberacion,
          detalle: noEnvio.detalle,
        },
        usuarioId: ctx.usuarioId,
      });
      return {
        success: false,
        errores: noEnvio.mensaje,
        facturaElectronicaId: reserva.facturaElectronicaId,
        intentoId: reserva.intentoId,
        estadoVisible: "No",
        motivo: noEnvio.motivoFiscal,
      };
    } catch (error) {
      // Sin poder demostrarlo en la base, se conserva la reserva como incierta (abajo)
      console.error(
        `[facturacion] No se pudo liberar la reserva del comprobante ${comprobanteId} tras un envío que no salió:`,
        error,
      );
    }
  }

  // FASE 4 — consolidación fenced
  let aConsolidar: ResultadoConsolidacion;
  if (resultado && resultado.clasificacion === "AUTORIZADO" && resultado.CAE) {
    aConsolidar = {
      tipo: "AUTORIZADO",
      cae: resultado.CAE,
      caeFchVto: resultado.CAEFchVto || null,
      // FchProceso viene en hora Argentina: se interpreta como tal (sin corrimiento de día)
      fechaAutorizacionArca: parsearFchProceso(resultado.FchProceso),
      respuesta: resultado,
    };
  } else if (resultado && resultado.clasificacion === "RECHAZO_CONFIRMADO") {
    aConsolidar = {
      tipo: "RECHAZO_CONFIRMADO",
      errores: resultado.Errores ?? null,
      observaciones: resultado.Observaciones ?? null,
      respuesta: resultado,
    };
  } else if (resultado) {
    aConsolidar = {
      tipo: "INCIERTO",
      motivo: "ARCA respondió sin un resultado definitivo (ni autorizado ni rechazo explícito)",
      codigo: null,
    };
  } else {
    aConsolidar = {
      tipo: "INCIERTO",
      motivo: mensajeDeError(errorEnvio),
      codigo: errorEnvio instanceof ArcaTransporteError ? errorEnvio.code : null,
    };
  }

  let consolidada: ConsolidacionAplicada | ConsolidacionTardia;
  try {
    consolidada = await consolidar(prisma, {
      serieId: lease.serieId,
      owner,
      fence: lease.fence,
      intentoId: reserva.intentoId,
      resultado: aConsolidar,
    });
  } catch (error) {
    // No se pudo guardar lo que dijo ARCA: el intento queda SOLICITANDO con su reserva y se
    // resuelve verificándolo en ARCA. No se pierde el rastro ni se pide otro número.
    console.error(
      `[facturacion] No se pudo consolidar la respuesta de ARCA del comprobante ${comprobanteId}:`,
      error,
    );
    return {
      success: false,
      errores: `No se pudo guardar la respuesta de ARCA. El número ${numero} queda reservado hasta verificarlo en ARCA; no se emite otro.`,
      facturaElectronicaId: reserva.facturaElectronicaId,
      intentoId: reserva.intentoId,
      estadoVisible: "Por verificar",
      motivo: "ERROR_GUARDADO",
    };
  }

  if (consolidada.tardia) {
    // Perdimos el fence mientras esperábamos a ARCA: la respuesta quedó como evidencia y
    // no se tocó la serie ni la factura. Se verifica/consolida después.
    // Si el lease siguiera siendo nuestro (la reserva ya no) se suelta ya; es fenced, así que
    // si lo tomó otro no toca nada.
    await liberarLeaseTemprano(lease.serieId, owner, lease.fence);
    return {
      success: false,
      errores: `La respuesta de ARCA llegó cuando ya se había perdido el turno sobre la serie. Se guardó como evidencia; el número ${numero} queda por verificar.`,
      facturaElectronicaId: reserva.facturaElectronicaId,
      intentoId: reserva.intentoId,
      estadoVisible: "Por verificar",
      motivo: "RESPUESTA_TARDIA",
    };
  }

  const comun = {
    facturaElectronicaId: consolidada.facturaElectronicaId,
    intentoId: consolidada.intentoId,
  };

  if (consolidada.tipo === "AUTORIZADO" && resultado) {
    // Solo si fue aprobado: un rechazo no cambia los datos fiscales
    await retomarFotoTrasAutorizar(comprobanteId, tenantId);
    return {
      success: true,
      cae: resultado.CAE,
      caeFchVto: resultado.CAEFchVto || undefined,
      cbteNumero: numero,
      resultado: RESULTADO_AFIP.APROBADO,
      observaciones: resultado.Observaciones,
      errores: resultado.Errores,
      estadoVisible: "Sí",
      ...comun,
    };
  }

  if (consolidada.tipo === "RECHAZO_CONFIRMADO" && resultado) {
    return {
      success: false,
      cbteNumero: numero,
      resultado: RESULTADO_AFIP.RECHAZADO,
      observaciones: resultado.Observaciones,
      errores: resultado.Errores,
      estadoVisible: "Rechazada",
      motivo: "RECHAZO_ARCA",
      ...comun,
    };
  }

  // Incierto: la reserva sigue, no se vuelve a pedir un número para este comprobante
  const detalle = resultado
    ? "ARCA respondió sin un resultado definitivo"
    : `Error de conexión con ARCA/AFIP: ${mensajeDeError(errorEnvio)}`;
  return {
    success: false,
    errores: `${detalle}. El comprobante quedó por verificar en ARCA y el número ${numero} queda reservado: no se emite otro hasta confirmarlo.`,
    estadoVisible: "Por verificar",
    motivo: "RESULTADO_INCIERTO",
    ...comun,
  };
}

/**
 * Prepara los datos del comprobante en el formato que requiere ARCA (WSFEv1).
 * El número (`CbteDesde`/`CbteHasta`) queda en 0: se asigna recién en la Fase 3,
 * cuando se tiene el lease de la serie y se reserva el número.
 */
function prepararDatosAfip(
  comprobante: ComprobanteConDetalle,
  cbteTipoAfip: number,
  puntoVenta: number,
  cuitEmisor: number,
  facturaAsociada: FacturaAsociada | null,
): VoucherData {
  // Determinar documento del receptor
  let docTipo: number = DOC_TIPO_AFIP.SIN_IDENTIFICAR;
  let docNro = 0;

  // El cliente de una Nota de Crédito o de Débito es el mismo de la factura
  // que corrige: la nota en sí no tiene Comprobante_Factura propio.
  const clienteData =
    comprobante.Comprobante_Factura?.Persona_Cliente ??
    facturaAsociada?.Comprobante_Factura?.Persona_Cliente;
  // Código de la tabla de ARCA (RG 5616): sin condición cargada, consumidor final
  const condicionIva: number = condicionIvaAfipDesdeDescripcion(
    clienteData?.CondicionIva?.Descripcion,
  );

  const esConsumidorFinal =
    condicionIva === CONDICION_IVA_AFIP.CONSUMIDOR_FINAL;

  // Para Consumidor Final: DocTipo=99, DocNro=0 (sin identificar)
  // ARCA rechaza si se envía DNI/CUIT con condición Consumidor Final
  if (!esConsumidorFinal && clienteData?.Persona?.Dni) {
    const dni = clienteData.Persona.Dni.replace(/[^\d]/g, "");
    if (dni.length === 11) {
      docTipo = DOC_TIPO_AFIP.CUIT;
      docNro = Number(dni);
    } else if (dni.length >= 7 && dni.length <= 8) {
      docTipo = DOC_TIPO_AFIP.DNI;
      docNro = Number(dni);
    }
  }

  // Fecha YYYYMMDD: el día del comprobante en hora Argentina (el servidor está
  // en UTC y una venta de las 22 h caía al día siguiente). Es la misma función
  // que usa el QR, así que siempre coinciden.
  const cbteFch = diaComprobante(comprobante.Fecha).replace(/-/g, ""); // "20260623"

  // ImpTotal viene del comprobante (precio con IVA incluido y ya con el
  // descuento aplicado)
  const total = redondear(Number(comprobante.Total));

  // Importe con IVA de cada alícuota, según los renglones
  const porAlicuota = new Map<number, { porcentaje: number; bruto: number }>();
  let sumaRenglones = 0;
  let todosConAlicuota = true;

  for (const detalle of comprobante.DetalleComprobante) {
    // Renglón sin artículo (concepto de una Nota de Débito): la alícuota
    // está guardada en el propio renglón.
    const porcentaje = Number(detalle.Articulo?.Iva.Porcentaje ?? detalle.Iva);
    const afipIvaId = PORCENTAJE_IVA_A_AFIP[porcentaje.toString()];
    const subtotal = Number(detalle.SubTotal);
    sumaRenglones += subtotal;

    if (afipIvaId) {
      const grupo = porAlicuota.get(afipIvaId) || { porcentaje, bruto: 0 };
      grupo.bruto += subtotal;
      porAlicuota.set(afipIvaId, grupo);
    } else {
      todosConAlicuota = false;
    }
  }

  // El descuento del comprobante se reparte en proporción entre las
  // alícuotas: ARCA exige que neto + IVA sea igual al total.
  const factor = sumaRenglones > 0 ? total / sumaRenglones : 1;
  const grupos = Array.from(porAlicuota.entries()).map(([id, g]) => ({
    id,
    porcentaje: g.porcentaje,
    bruto: redondear(g.bruto * factor),
  }));
  if (todosConAlicuota && grupos.length > 0) {
    // Los centavos de redondeo van a la alícuota de mayor importe
    const diferencia = redondear(
      total - grupos.reduce((acc, g) => acc + g.bruto, 0),
    );
    const mayor = grupos.reduce((a, b) => (b.bruto > a.bruto ? b : a));
    mayor.bruto = redondear(mayor.bruto + diferencia);
  }

  const ivaArray = grupos.map((g) => {
    const baseImp = redondear(g.bruto / (1 + g.porcentaje / 100));
    return { Id: g.id, BaseImp: baseImp, Importe: redondear(g.bruto - baseImp) };
  });

  // ImpNeto = suma de BaseImp
  const impNeto = redondear(ivaArray.reduce((acc, iva) => acc + iva.BaseImp, 0));

  // ImpIVA = suma exacta de Importe (mismo valor que ARCA va a validar)
  const impIvaTotal = redondear(
    ivaArray.reduce((acc, iva) => acc + iva.Importe, 0),
  );

  /**
   * Factura C (CbteTipo 11, 12, 13): el emisor es monotributista.
   * AFIP exige ImpIVA = 0, ImpNeto = ImpTotal y sin array Iva.
   * Factura A/B: se discrimina IVA normalmente.
   */
  const esComprobanteC = [
    CBTE_TIPO_AFIP.FACTURA_C,
    CBTE_TIPO_AFIP.NOTA_DEBITO_C,
    CBTE_TIPO_AFIP.NOTA_CREDITO_C,
  ].includes(cbteTipoAfip as any);

  const data: VoucherData = {
    CantReg: 1,
    PtoVta: puntoVenta,
    CbteTipo: cbteTipoAfip,
    Concepto: CONCEPTO_AFIP.PRODUCTOS,
    DocTipo: docTipo,
    DocNro: docNro,
    CbteDesde: 0,
    CbteHasta: 0,
    CbteFch: cbteFch,
    ImpTotal: total,
    ImpTotConc: 0,
    ImpNeto: esComprobanteC ? total : impNeto,
    ImpOpEx: 0,
    ImpIVA: esComprobanteC ? 0 : impIvaTotal,
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: condicionIva,
  };

  // Array Iva solo para Factura A/B (comprobantes con IVA discriminado)
  if (!esComprobanteC && ivaArray.length > 0) {
    data.Iva = ivaArray;
  }

  // Comprobantes asociados: obligatorio para Notas de Crédito y Débito,
  // referencia a la factura que se corrige con el PtoVta/Nro con los que
  // ARCA ya la autorizó (no el número interno del sistema). OJO: "Tipo" acá
  // es el código AFIP de la FACTURA original (ej. 11 = Factura C), no el de
  // la Nota de Crédito (ej. 13 = NC-C) — son campos distintos aunque ambos
  // salgan del mismo tipo local de comprobante.
  if (facturaAsociada?.FacturaElectronica) {
    const cbteTipoFacturaAsociada =
      TIPO_COMPROBANTE_LOCAL_A_AFIP[facturaAsociada.TipoComprobante];
    data.CbtesAsoc = [
      {
        Tipo: cbteTipoFacturaAsociada,
        PtoVta: facturaAsociada.FacturaElectronica.PuntoVenta,
        Nro: facturaAsociada.FacturaElectronica.CbteNumero,
        Cuit: String(cuitEmisor),
      },
    ];
  }

  return data;
}

/** Redondea a centavos. */
function redondear(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}
