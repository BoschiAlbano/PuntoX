/**
 * Verificar, Recuperar y Resolver una solicitud fiscal incierta o inconsistente
 * (SPEC-FISC-003 T07, §9.2 de la spec).
 *
 * Tres acciones, con permisos distintos (los valida la ruta, T08; acá se recibe al usuario
 * ya autorizado):
 *
 * - `verificarEnArca`        (comprobantes:get)  SOLO LECTURA. Consulta `FECompConsultar` con la
 *                            identidad congelada del intento y registra un evento. No toma lease,
 *                            no consolida, no llama `FECAESolicitar`, no cuenta como intento.
 * - `recuperarAutorizacion`  (comprobantes:set)  Con lease de la serie. Si ARCA tiene EXACTAMENTE lo
 *                            que se solicitó (matching canónico, `matchingArca.ts`) consolida el CAE;
 *                            si tiene algo distinto o no se puede probar que es nuestro, `INCONSISTENTE`;
 *                            si no figura o hay un error transitorio, sigue `RESULTADO_INCIERTO`
 *                            conservando la reserva.
 * - `resolverInconsistencia` (facturacion_supervision:set) Acciones ACOTADAS sobre un `INCONSISTENTE`.
 *
 * Reglas que no se rompen en ninguna de las tres (FIS-D10, F3-D05, F3-RN-03):
 * - Siempre se usa la identidad congelada del intento (CUIT, entorno, PV, tipo, número), nunca la
 *   configuración actual. La configuración actual sólo aporta las credenciales, y sólo se usan si
 *   corresponden al mismo CUIT y entorno que el intento.
 * - "ARCA no lo ve" (aunque el último autorizado sea menor) NO libera la reserva ni habilita otro número.
 * - Un error de red, timeout o 5xx jamás produce `INCONSISTENTE`.
 * - Nada se borra. No existe ninguna vía para ingresar un CAE a mano, vincular una autorización ajena,
 *   alterar importes, fechas o receptor, ni liberar una reserva sin evidencia.
 * - Nunca hay una transacción ni un lock abierto durante la llamada a ARCA.
 */

import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { tomarFotoComprobante } from "@/lib/comprobantes/datosImpresion";
import { estadoVisibleDe, type EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import {
  ACCIONES_RESOLUCION,
  MOTIVO_MAX,
  MOTIVO_MIN,
  type AccionResolucion,
} from "@/lib/facturacion/accionesResolucion";
import { compararConArca, type InformeMatching } from "@/lib/facturacion/matchingArca";
import {
  ESTADOS_INTENTO_DUENO_VIVO,
  adquirirLease,
  claveSerie,
  consolidar,
  generarOwnerLease,
  liberarLease,
  marcarInconsistente,
  sanitizarJson,
} from "@/lib/facturacion/serieFiscal";
import {
  consultarComprobanteCrudo,
  getArcaConfig,
  getUltimoComprobanteAutorizado,
  type ArcaConfig,
  type VoucherData,
} from "@/lib/services/arca.service";
import {
  limpiarMensaje,
  parsearFchProceso,
  type ConsultaComprobanteCruda,
} from "@/lib/services/wsfev1.client";
import type {
  Prisma,
  TipoAccionFiscal,
  TipoEventoIntentoFiscal,
} from "../../../prisma/generated/prisma";

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

/**
 * Lo que se observó en ARCA al consultar el número reservado:
 * - `AUTORIZADO_EN_ARCA_COINCIDE`: ARCA lo tiene autorizado con los mismos datos que se solicitaron.
 * - `DISTINTO_EN_ARCA`: ARCA tiene en ese número un comprobante con datos distintos.
 * - `NO_FIGURA`: ARCA no informa ese comprobante (no prueba que no se haya enviado).
 * - `ERROR_CONSULTA`: no se pudo consultar (red, timeout, WSAA, credenciales). Transitorio.
 * - `NO_CONCLUYENTE`: ARCA devolvió el comprobante pero no alcanza para probar que es el nuestro
 *   (falta algún dato esencial o el CAE). Se agrega a los cuatro estados del contrato original.
 */
export type EstadoObservadoArca =
  | "AUTORIZADO_EN_ARCA_COINCIDE"
  | "DISTINTO_EN_ARCA"
  | "NO_FIGURA"
  | "ERROR_CONSULTA"
  | "NO_CONCLUYENTE";

export interface ResultadoVerificacion {
  estadoObservado: EstadoObservadoArca;
  comprobanteId: bigint;
  /** Intento vivo que se verificó. */
  intentoId: bigint;
  facturaElectronicaId?: bigint;
  cbteNumero: number;
  /** Estado visible del comprobante: una verificación nunca lo cambia. */
  estadoVisible: EstadoVisibleFiscal;
  mensaje: string;
  /** Detalle campo por campo (enviado, devuelto, comparable, resultado). `null` si no hubo respuesta. */
  detalle: InformeMatching | null;
  /** Último autorizado según ARCA, sólo como dato de apoyo cuando el comprobante no figura. */
  ultimoAutorizado: number | null;
  /** Evento append-only de verificación (si se pudo registrar). */
  eventoId?: bigint;
}

export type AccionRecuperacion =
  | "YA_AUTORIZADO"
  | "CONSOLIDADO"
  | "INCONSISTENTE"
  | "SIGUE_INCIERTO"
  | "ERROR_CONSULTA"
  | "NO_APLICADO";

export interface ResultadoRecuperacion {
  /** `true` sólo si el comprobante quedó autorizado (`Sí`). */
  success: boolean;
  accion: AccionRecuperacion;
  estadoObservado: EstadoObservadoArca | null;
  estadoVisible: EstadoVisibleFiscal;
  comprobanteId: bigint;
  intentoId: bigint;
  facturaElectronicaId?: bigint;
  cbteNumero?: number;
  cae?: string;
  caeFchVto?: string;
  resultado?: "A";
  mensaje: string;
  detalle: InformeMatching | null;
  ultimoAutorizado?: number | null;
  /** Intento de tipo `RECUPERACION` registrado (si se pudo). */
  registroId?: bigint;
}

/**
 * Acciones permitidas de `resolverInconsistencia` y largo del motivo: viven en
 * `accionesResolucion.ts` (puro) para que la UI y el esquema Zod usen los mismos valores.
 * Ninguna permite ingresar un CAE, vincular una autorización ajena, alterar importes, fechas
 * o receptor, borrar la factura o los intentos, ni liberar la reserva (FIS-D10).
 */
export { ACCIONES_RESOLUCION, type AccionResolucion };
export const MOTIVO_RESOLUCION_MIN = MOTIVO_MIN;
const MOTIVO_RESOLUCION_MAX = MOTIVO_MAX;

export interface ResultadoResolucion {
  /** `true` sólo si la reverificación consolidó la autorización. */
  success: boolean;
  accion: AccionResolucion;
  /** `true` si el comprobante dejó de estar inconsistente (quedó autorizado). */
  resuelto: boolean;
  estadoVisible: EstadoVisibleFiscal;
  comprobanteId: bigint;
  intentoId: bigint;
  facturaElectronicaId?: bigint;
  cbteNumero?: number;
  cae?: string;
  mensaje: string;
  estadoObservado: EstadoObservadoArca | null;
  detalle: InformeMatching | null;
  /** Sólo en `DERIVAR_A_SOPORTE`: trazabilidad sanitizada, sin secretos. */
  exportacionSoporte?: Prisma.InputJsonValue;
  /** Intento de tipo `RESOLUCION_SUPERVISADA` registrado (si se pudo). */
  registroId?: bigint;
}

/**
 * Estado con el que se guardan los registros de acciones (`RECUPERACION`,
 * `RESOLUCION_SUPERVISADA`). El esquema no tiene un estado neutro y los estados "con dueño
 * vivo" chocarían con el único parcial del número del intento original, así que se usa uno que
 * NO ocupa número. El resultado real va en `Mensaje` y `Evidencia`; los consumidores del
 * historial deben guiarse por `TipoAccion`, no por este estado.
 */
const ESTADO_INTENTO_REGISTRO_ACCION = "ERROR_PREVALIDACION" as const;

// ---------------------------------------------------------------------------
// Carga del contexto (identidad congelada del intento vivo)
// ---------------------------------------------------------------------------

interface FeCargada {
  Id: bigint;
  Estado: string;
  EstadoTecnico: string;
  CAE: string | null;
  CAEFchVto: Date | null;
  CbteNumero: number | null;
}

interface IntentoCargado {
  Id: bigint;
  FacturaElectronicaId: bigint | null;
  SerieFiscalId: bigint | null;
  EstadoIntento: string;
  CuitEmisor: string | null;
  EntornoProduccion: boolean | null;
  PuntoVenta: number | null;
  CbteTipo: number | null;
  CbteNumero: number | null;
  PayloadNormalizado: unknown;
  SerieFiscal: { LeaseExpiraEn: Date | null } | null;
}

interface IdentidadCongelada {
  cuit: string;
  entornoProduccion: boolean;
  puntoVenta: number;
  cbteTipo: number;
  cbteNumero: number;
}

interface ContextoFiscal {
  comprobanteId: bigint;
  tenantId: bigint;
  fe: FeCargada | null;
  intento: IntentoCargado;
  serieId: bigint;
  identidad: IdentidadCongelada;
  /** Payload exacto que se solicitó (congelado antes del envío). */
  payload: VoucherData;
}

async function cargarEstado(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<{ fe: FeCargada | null; intento: IntentoCargado | null }> {
  const fe = (await prisma.facturaElectronica.findFirst({
    where: { ComprobanteId: comprobanteId, TenantId: tenantId },
  })) as FeCargada | null;

  // Las acciones sólo viven sobre un intento con dueño vivo; los registros de acciones
  // anteriores (RECUPERACION, ...) no ocupan número y no aparecen acá.
  const intento = (await prisma.intentoFacturaElectronica.findFirst({
    where: {
      TenantId: tenantId,
      ComprobanteId: comprobanteId,
      EstadoIntento: { in: [...ESTADOS_INTENTO_DUENO_VIVO] },
    },
    orderBy: { IntentoNumero: "desc" },
    include: { SerieFiscal: { select: { LeaseExpiraEn: true } } },
  })) as IntentoCargado | null;

  return { fe, intento };
}

function armarContexto(
  comprobanteId: bigint,
  tenantId: bigint,
  fe: FeCargada | null,
  intento: IntentoCargado | null,
): ContextoFiscal {
  if (!intento) {
    if (!fe) throw createError.notFound("El comprobante no tiene una solicitud fiscal a ARCA");
    throw createError.conflict(
      "Esta factura electrónica no tiene un intento fiscal registrado (es anterior al registro de intentos) y por eso no tiene la identidad fiscal congelada. No se verifica ni se recupera con la configuración actual: derivala a soporte.",
      { motivo: "SIN_IDENTIDAD_CONGELADA" },
    );
  }
  if (
    intento.CuitEmisor == null ||
    intento.EntornoProduccion == null ||
    intento.PuntoVenta == null ||
    intento.CbteTipo == null ||
    intento.CbteNumero == null ||
    intento.SerieFiscalId == null
  ) {
    // El CHECK de la base lo impide para un intento con dueño vivo
    throw createError.internal("El intento fiscal vivo no tiene la identidad congelada completa");
  }
  const payload = intento.PayloadNormalizado;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw createError.internal("El intento fiscal no tiene el payload congelado");
  }
  return {
    comprobanteId,
    tenantId,
    fe,
    intento,
    serieId: intento.SerieFiscalId,
    identidad: {
      cuit: intento.CuitEmisor,
      entornoProduccion: intento.EntornoProduccion,
      puntoVenta: intento.PuntoVenta,
      cbteTipo: intento.CbteTipo,
      cbteNumero: intento.CbteNumero,
    },
    payload: payload as VoucherData,
  };
}

function leaseVigente(intento: IntentoCargado): boolean {
  const vence = intento.SerieFiscal?.LeaseExpiraEn;
  return !!vence && vence.getTime() > Date.now();
}

/** Estado visible actual del comprobante (una verificación o una consulta fallida no lo cambian). */
function estadoVisibleActual(ctx: ContextoFiscal): EstadoVisibleFiscal {
  if (ctx.intento.EstadoIntento === "INCONSISTENTE") return "Inconsistente";
  if (ctx.intento.EstadoIntento === "SOLICITANDO") {
    return leaseVigente(ctx.intento) ? "Procesando" : "Por verificar";
  }
  if (ctx.intento.EstadoIntento === "AUTORIZADO") return "Sí";
  return ctx.fe ? estadoVisibleDe(ctx.fe, { leaseVigente: false }) : "Por verificar";
}

// ---------------------------------------------------------------------------
// Consulta a ARCA con la identidad congelada
// ---------------------------------------------------------------------------

function mensajeDeError(error: unknown): string {
  return (
    limpiarMensaje((error as { message?: unknown } | null)?.message) ||
    "Error desconocido al comunicarse con ARCA"
  );
}

type Credenciales = { ok: true; cfg: ArcaConfig } | { ok: false; mensaje: string };

/**
 * Credenciales para consultar. La configuración actual aporta SÓLO certificado y clave: tienen
 * que ser del mismo CUIT y entorno que el intento. Si el comercio cambió de CUIT o de entorno,
 * esas credenciales consultarían OTRA serie: no se consulta (error transitorio de consulta).
 * No se exige `AfipHabilitado`: consultar no emite nada y un incierto tiene que poder resolverse.
 */
async function credencialesDelIntento(ctx: ContextoFiscal): Promise<Credenciales> {
  let cfg: ArcaConfig | null;
  try {
    cfg = await getArcaConfig(ctx.tenantId, false);
  } catch (error) {
    return { ok: false, mensaje: `No se pudo leer la configuración fiscal: ${mensajeDeError(error)}` };
  }
  if (!cfg) {
    return {
      ok: false,
      mensaje: "La facturación electrónica no tiene certificados cargados: no se puede consultar ARCA.",
    };
  }
  if (
    String(cfg.cuit).padStart(11, "0") !== ctx.identidad.cuit ||
    cfg.production !== ctx.identidad.entornoProduccion
  ) {
    return {
      ok: false,
      mensaje:
        "El CUIT o el entorno de la configuración fiscal actual no coinciden con los de la solicitud original, así que esas credenciales no sirven para consultarla. Restaurá la configuración original o derivalo a soporte.",
    };
  }
  return { ok: true, cfg };
}

function consultarEnArca(
  cfg: ArcaConfig,
  ctx: ContextoFiscal,
): Promise<ConsultaComprobanteCruda> {
  // Identidad congelada: PV, tipo y número del intento, nunca los de la configuración actual
  return consultarComprobanteCrudo(
    cfg,
    ctx.identidad.puntoVenta,
    ctx.identidad.cbteTipo,
    ctx.identidad.cbteNumero,
  );
}

/** Dato de apoyo: último autorizado de la serie. Si falla no importa. */
async function ultimoAutorizadoSiSePuede(
  cfg: ArcaConfig,
  ctx: ContextoFiscal,
): Promise<number | null> {
  try {
    return await getUltimoComprobanteAutorizado(cfg, ctx.identidad.puntoVenta, ctx.identidad.cbteTipo);
  } catch {
    return null;
  }
}

function listaDiferencias(informe: InformeMatching): string {
  return informe.diferencias.join(", ");
}

function identidadParaEvidencia(ctx: ContextoFiscal) {
  return {
    cuitEmisor: ctx.identidad.cuit,
    entornoProduccion: ctx.identidad.entornoProduccion,
    puntoVenta: ctx.identidad.puntoVenta,
    cbteTipo: ctx.identidad.cbteTipo,
    cbteNumero: ctx.identidad.cbteNumero,
  };
}

// ---------------------------------------------------------------------------
// Registro de eventos y de acciones (append-only)
// ---------------------------------------------------------------------------

interface DatosRegistro {
  tipoAccion: Extract<TipoAccionFiscal, "RECUPERACION" | "RESOLUCION_SUPERVISADA">;
  usuarioId: bigint;
  fence: bigint | null;
  /** Resultado corto del evento (máx. 20 caracteres). */
  resultado: string;
  mensaje: string;
  motivo?: string;
  evidencia: Record<string, unknown>;
}

/**
 * Registra, en una TX corta y DESPUÉS de la operación, un intento de tipo `RECUPERACION` /
 * `RESOLUCION_SUPERVISADA` (historial fiscal) y un evento append-only sobre el intento original.
 * Si falla, la operación ya hecha no se revierte: se registra el error y se sigue.
 */
async function registrarAccion(
  ctx: ContextoFiscal,
  datos: DatosRegistro,
): Promise<{ registroId?: bigint; eventoId?: bigint }> {
  const evidencia = sanitizarJson({ ...datos.evidencia, identidadCongelada: identidadParaEvidencia(ctx) });
  const tipoEvento: TipoEventoIntentoFiscal =
    datos.tipoAccion === "RECUPERACION" ? "RECUPERACION" : "OBSERVACION";

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const maximo = await tx.intentoFacturaElectronica.aggregate({
            where: { TenantId: ctx.tenantId, ComprobanteId: ctx.comprobanteId },
            _max: { IntentoNumero: true },
          });
          const registro = await tx.intentoFacturaElectronica.create({
            data: {
              TenantId: ctx.tenantId,
              ComprobanteId: ctx.comprobanteId,
              FacturaElectronicaId: ctx.intento.FacturaElectronicaId,
              SerieFiscalId: ctx.serieId,
              IntentoNumero: (maximo._max.IntentoNumero ?? 0) + 1,
              TipoAccion: datos.tipoAccion,
              EstadoIntento: ESTADO_INTENTO_REGISTRO_ACCION,
              FenceTokenUsado: datos.fence,
              CuitEmisor: ctx.identidad.cuit,
              EntornoProduccion: ctx.identidad.entornoProduccion,
              PuntoVenta: ctx.identidad.puntoVenta,
              CbteTipo: ctx.identidad.cbteTipo,
              CbteNumero: ctx.identidad.cbteNumero,
              PayloadNormalizado: sanitizarJson(ctx.payload),
              Mensaje: datos.mensaje,
              Evidencia: evidencia,
              Motivo: datos.motivo ?? null,
              UsuarioId: datos.usuarioId,
              ProcesoOrigen: datos.tipoAccion,
            },
            select: { Id: true },
          });
          const evento = await tx.eventoIntentoFiscal.create({
            data: {
              TenantId: ctx.tenantId,
              IntentoId: ctx.intento.Id,
              Tipo: tipoEvento,
              FenceTokenUsado: datos.fence,
              Resultado: datos.resultado.slice(0, 20),
              Mensaje: datos.mensaje,
              Evidencia: evidencia,
              UsuarioId: datos.usuarioId,
            },
            select: { Id: true },
          });
          return { registroId: registro.Id, eventoId: evento.Id };
        },
        { timeout: 15_000, maxWait: 10_000 },
      );
    } catch (error) {
      // Dos acciones crearon a la vez el mismo número de intento: se reintenta
      if ((error as { code?: string } | null)?.code === "P2002" && vuelta < 2) continue;
      console.error(
        `[facturacion] No se pudo registrar la acción ${datos.tipoAccion} del comprobante ${ctx.comprobanteId}:`,
        error,
      );
      return {};
    }
  }
  return {};
}

/** Foto de impresión con el CAE ya guardado. Si falla, el CAE no se revierte. */
async function retomarFoto(comprobanteId: bigint, tenantId: bigint): Promise<void> {
  try {
    await tomarFotoComprobante(prisma, comprobanteId, tenantId);
  } catch (error) {
    console.error(
      `[datosImpresion] No se pudo retomar la foto del comprobante ${comprobanteId} tras recuperar su CAE:`,
      error,
    );
  }
}

// ---------------------------------------------------------------------------
// Verificar en ARCA (solo lectura)
// ---------------------------------------------------------------------------

/** Código corto del evento (la columna `Resultado` admite 20 caracteres). */
const RESULTADO_EVENTO: Record<EstadoObservadoArca, string> = {
  AUTORIZADO_EN_ARCA_COINCIDE: "COINCIDE",
  DISTINTO_EN_ARCA: "DISTINTO",
  NO_FIGURA: "NO_FIGURA",
  ERROR_CONSULTA: "ERROR_CONSULTA",
  NO_CONCLUYENTE: "NO_CONCLUYENTE",
};

function textoEstadoObservado(
  estado: EstadoObservadoArca,
  numero: number,
  informe: InformeMatching | null,
): string {
  switch (estado) {
    case "AUTORIZADO_EN_ARCA_COINCIDE":
      return `ARCA tiene autorizado el comprobante ${numero} con los mismos datos que se solicitaron. Ejecutá "Recuperar autorización" para consolidarlo.`;
    case "DISTINTO_EN_ARCA":
      return `ARCA tiene en el número ${numero} un comprobante con datos distintos a los solicitados${informe ? ` (difieren: ${listaDiferencias(informe)})` : ""}.`;
    case "NO_CONCLUYENTE":
      return `ARCA devolvió un comprobante en el número ${numero}, pero no alcanza para probar que es el solicitado${informe?.motivosAmbiguedad.length ? `: ${informe.motivosAmbiguedad.join("; ")}` : ""}.`;
    case "NO_FIGURA":
      return `ARCA no informa el comprobante ${numero}. Eso no prueba que no se haya enviado: el número sigue reservado y no se emite otro hasta tener evidencia suficiente.`;
    case "ERROR_CONSULTA":
      return "No se pudo consultar ARCA en este momento. Es un error temporal de la consulta: el comprobante sigue igual; reintentá más tarde.";
  }
}

/**
 * Verifica en ARCA el comprobante de un intento fiscal vivo. SOLO LECTURA (`comprobantes:get`):
 * no toma lease ni escribe estado alguno; sólo deja un `EventoIntentoFiscal` de verificación
 * con el resultado sanitizado. No llama `FECAESolicitar` ni cuenta como intento de emisión.
 */
export async function verificarEnArca(
  comprobanteId: bigint,
  tenantId: bigint,
  usuarioId: bigint,
): Promise<ResultadoVerificacion> {
  const { fe, intento } = await cargarEstado(comprobanteId, tenantId);
  const ctx = armarContexto(comprobanteId, tenantId, fe, intento);

  let estadoObservado: EstadoObservadoArca;
  let detalle: InformeMatching | null = null;
  let ultimoAutorizado: number | null = null;
  let respuestaArca: unknown = null;
  let errorConsulta: string | null = null;

  const cred = await credencialesDelIntento(ctx);
  if (!cred.ok) {
    estadoObservado = "ERROR_CONSULTA";
    errorConsulta = cred.mensaje;
  } else {
    try {
      const consulta = await consultarEnArca(cred.cfg, ctx);
      respuestaArca = consulta.existe ? consulta.resultGet : consulta.errores;
      if (!consulta.existe || !consulta.resultGet) {
        estadoObservado = "NO_FIGURA";
        ultimoAutorizado = await ultimoAutorizadoSiSePuede(cred.cfg, ctx);
      } else {
        detalle = compararConArca(ctx.payload, ctx.identidad.cbteNumero, consulta.resultGet);
        estadoObservado =
          detalle.veredicto === "COINCIDE"
            ? "AUTORIZADO_EN_ARCA_COINCIDE"
            : detalle.veredicto === "DISTINTO"
              ? "DISTINTO_EN_ARCA"
              : "NO_CONCLUYENTE";
      }
    } catch (error) {
      estadoObservado = "ERROR_CONSULTA";
      errorConsulta = mensajeDeError(error);
    }
  }

  const mensaje = textoEstadoObservado(estadoObservado, ctx.identidad.cbteNumero, detalle);

  let eventoId: bigint | undefined;
  try {
    const evento = await prisma.eventoIntentoFiscal.create({
      data: {
        TenantId: tenantId,
        IntentoId: ctx.intento.Id,
        Tipo: "VERIFICACION",
        Resultado: RESULTADO_EVENTO[estadoObservado],
        Mensaje: mensaje,
        UsuarioId: usuarioId,
        Evidencia: sanitizarJson({
          identidadCongelada: identidadParaEvidencia(ctx),
          estadoObservado,
          detalle,
          ultimoAutorizado,
          errorConsulta,
          respuestaArca,
        }),
      },
      select: { Id: true },
    });
    eventoId = evento.Id;
  } catch (error) {
    console.error(
      `[facturacion] No se pudo registrar la verificación del comprobante ${comprobanteId}:`,
      error,
    );
  }

  return {
    estadoObservado,
    comprobanteId,
    intentoId: ctx.intento.Id,
    facturaElectronicaId: ctx.intento.FacturaElectronicaId ?? undefined,
    cbteNumero: ctx.identidad.cbteNumero,
    estadoVisible: estadoVisibleActual(ctx),
    mensaje: errorConsulta ? `${mensaje} (${errorConsulta})` : mensaje,
    detalle,
    ultimoAutorizado,
    eventoId,
  };
}

// ---------------------------------------------------------------------------
// Consulta + aplicación con lease (Recuperar y reverificación supervisada)
// ---------------------------------------------------------------------------

type Desenlace =
  | {
      tipo: "CONSOLIDADO";
      estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE";
      informe: InformeMatching;
      cae: string;
      caeFchVto: string | null;
      facturaElectronicaId: bigint;
      fence: bigint;
      evidencia: Record<string, unknown>;
    }
  | {
      /** Divergencia o ambigüedad: `INCONSISTENTE` (o ya lo estaba y se mantiene). */
      tipo: "INCONSISTENTE";
      estadoObservado: "DISTINTO_EN_ARCA" | "NO_CONCLUYENTE";
      informe: InformeMatching;
      mensaje: string;
      fence: bigint;
      evidencia: Record<string, unknown>;
    }
  | {
      tipo: "SIGUE_INCIERTO";
      estadoObservado: "NO_FIGURA";
      ultimoAutorizado: number | null;
      fence: bigint;
      evidencia: Record<string, unknown>;
    }
  | { tipo: "ERROR_CONSULTA"; mensaje: string; fence: bigint | null; evidencia: Record<string, unknown> }
  | { tipo: "NO_APLICADO"; mensaje: string; fence: bigint; evidencia: Record<string, unknown> }
  | {
      /** Otra recuperación ya consolidó este intento: no hay nada que aplicar ni evento tardío. */
      tipo: "YA_AUTORIZADO";
      facturaElectronicaId: bigint | null;
      cae: string | null;
      caeFchVto: string | null;
      fence: bigint;
      evidencia: Record<string, unknown>;
    };

interface OpcionesConsultaConLease {
  /** `false` en la reverificación supervisada: el intento ya es `INCONSISTENTE`. */
  marcarInconsistenteSiDifiere: boolean;
}

/** Arma el desenlace "ya autorizado por otra recuperación" con los datos de la factura consolidada. */
async function desenlaceYaAutorizado(
  ctx: ContextoFiscal,
  facturaElectronicaId: bigint | null,
  fence: bigint,
  evidencia: Record<string, unknown>,
): Promise<Desenlace> {
  let cae: string | null = null;
  let caeFchVto: string | null = null;
  if (facturaElectronicaId != null) {
    try {
      const fe = await prisma.facturaElectronica.findFirst({
        where: { Id: facturaElectronicaId, TenantId: ctx.tenantId },
        select: { CAE: true, CAEFchVto: true },
      });
      cae = fe?.CAE ?? null;
      caeFchVto = fe?.CAEFchVto?.toISOString() ?? null;
    } catch {
      // dato de apoyo: si falla la lectura se responde sin CAE
    }
  }
  return { tipo: "YA_AUTORIZADO", facturaElectronicaId, cae, caeFchVto, fence, evidencia };
}

/**
 * Toma el lease de la serie (la reserva es de este mismo intento), consulta ARCA fuera de toda
 * transacción y aplica UNA sola transición atómica fenced: consolidar el CAE, marcar
 * `INCONSISTENTE`, o nada (no figura / error transitorio). El lease se suelta siempre.
 */
async function consultarYAplicar(
  ctx: ContextoFiscal,
  opciones: OpcionesConsultaConLease,
): Promise<Desenlace> {
  const cred = await credencialesDelIntento(ctx);
  if (!cred.ok) {
    return {
      tipo: "ERROR_CONSULTA",
      mensaje: cred.mensaje,
      fence: null,
      evidencia: { errorConsulta: cred.mensaje },
    };
  }

  // Un solo dueño a la vez: otra recuperación o una emisión con lease vigente sale 409
  const owner = generarOwnerLease();
  const lease = await adquirirLease(
    prisma,
    claveSerie({
      cuitEmisor: ctx.identidad.cuit,
      entornoProduccion: ctx.identidad.entornoProduccion,
      puntoVenta: ctx.identidad.puntoVenta,
      cbteTipo: ctx.identidad.cbteTipo,
    }),
    owner,
    { recuperarIntentoId: ctx.intento.Id },
  );

  let leaseTomado = true;
  let desenlace: Desenlace;
  try {
    let consulta: ConsultaComprobanteCruda;
    try {
      consulta = await consultarEnArca(cred.cfg, ctx);
    } catch (error) {
      // Caso D: error transitorio. Nada cambia; jamás INCONSISTENTE.
      const mensaje = mensajeDeError(error);
      return {
        tipo: "ERROR_CONSULTA",
        mensaje,
        fence: lease.fence,
        evidencia: { errorConsulta: mensaje },
      };
    }

    if (!consulta.existe || !consulta.resultGet) {
      // Caso C: "no figura" NO libera la reserva ni habilita otro número
      desenlace = {
        tipo: "SIGUE_INCIERTO",
        estadoObservado: "NO_FIGURA",
        ultimoAutorizado: null,
        fence: lease.fence,
        evidencia: { errores: consulta.errores, respuestaArca: consulta.respuesta },
      };
    } else {
      const informe = compararConArca(ctx.payload, ctx.identidad.cbteNumero, consulta.resultGet);
      const evidencia = { informe, respuestaArca: consulta.resultGet };

      if (informe.veredicto === "COINCIDE") {
        // Caso A: coincidencia completa y CAE
        const consolidacion = await consolidar(prisma, {
          serieId: lease.serieId,
          owner,
          fence: lease.fence,
          intentoId: ctx.intento.Id,
          resultado: {
            tipo: "AUTORIZADO",
            cae: informe.autorizacion.cae as string,
            caeFchVto: informe.autorizacion.caeFchVto,
            // FchProceso es hora Argentina: se interpreta como tal (sin corrimiento de día)
            fechaAutorizacionArca: parsearFchProceso(informe.autorizacion.fchProceso),
            respuesta: consulta.resultGet,
          },
          omitirEventoSiYaAutorizado: true,
        });
        // Aplicada: consolidar ya soltó el lease. Tardía: puede seguir siendo nuestro (p. ej. otro
        // Recuperar consolidó antes y la reserva ya no existe), así que se suelta en el finally.
        leaseTomado = consolidacion.tardia;
        desenlace = consolidacion.tardia
          ? consolidacion.yaAutorizado
            ? await desenlaceYaAutorizado(ctx, consolidacion.facturaElectronicaId ?? null, lease.fence, evidencia)
            : {
                tipo: "NO_APLICADO",
                mensaje:
                  "Se perdió el turno sobre la serie fiscal mientras se consultaba ARCA, así que no se guardó nada. Volvé a intentarlo.",
                fence: lease.fence,
                evidencia,
              }
          : {
              tipo: "CONSOLIDADO",
              estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
              informe,
              cae: informe.autorizacion.cae as string,
              caeFchVto: informe.autorizacion.caeFchVto,
              facturaElectronicaId: consolidacion.facturaElectronicaId,
              fence: lease.fence,
              evidencia,
            };
      } else {
        // Caso B (distinto) o ambigüedad (no se puede probar que es nuestro): no se consolida
        const distinto = informe.veredicto === "DISTINTO";
        const mensaje = distinto
          ? `ARCA tiene en el número ${ctx.identidad.cbteNumero} un comprobante con datos distintos a los solicitados (difieren: ${listaDiferencias(informe)}). No se asignó ningún CAE.`
          : `ARCA devolvió un comprobante en el número ${ctx.identidad.cbteNumero}, pero no alcanza para probar que es el solicitado (${informe.motivosAmbiguedad.join("; ")}). No se asignó ningún CAE.`;
        if (opciones.marcarInconsistenteSiDifiere) {
          await marcarInconsistente(prisma, {
            serieId: lease.serieId,
            owner,
            fence: lease.fence,
            intentoId: ctx.intento.Id,
            motivo: mensaje,
            evidencia,
          });
          leaseTomado = false;
        }
        desenlace = {
          tipo: "INCONSISTENTE",
          estadoObservado: distinto ? "DISTINTO_EN_ARCA" : "NO_CONCLUYENTE",
          informe,
          mensaje,
          fence: lease.fence,
          evidencia,
        };
      }
    }
  } finally {
    // Cualquier salida sin transición que libere el lease (error, no figura, reverificación,
    // consolidación tardía). Es fenced: si el lease ya no es nuestro no toca nada.
    if (leaseTomado) {
      try {
        await liberarLease(prisma, { serieId: lease.serieId, owner, fence: lease.fence });
      } catch {
        // base caída: el TTL lo vence solo
      }
    }
  }

  // Dato de apoyo para el caso "no figura", ya sin el lease tomado
  if (desenlace.tipo === "SIGUE_INCIERTO") {
    desenlace.ultimoAutorizado = await ultimoAutorizadoSiSePuede(cred.cfg, ctx);
    desenlace.evidencia = { ...desenlace.evidencia, ultimoAutorizado: desenlace.ultimoAutorizado };
  }
  return desenlace;
}

// ---------------------------------------------------------------------------
// Recuperar autorización
// ---------------------------------------------------------------------------

/**
 * Recupera la autorización de una solicitud incierta (`comprobantes:set`).
 *
 * Con el lease de la serie consulta ARCA con la identidad congelada y aplica el matching
 * canónico de §9.2:
 * - Caso A (coincidencia completa + CAE): consolida `AUTORIZADO` con la `FechaAutorizacionArca`
 *   de ARCA, retoma la foto de impresión y libera la reserva.
 * - Caso B (distinto) o ambigüedad: `INCONSISTENTE`, conserva la reserva, no se asigna ningún CAE.
 * - Caso C (no figura, aunque `ultimo < número`): sigue `RESULTADO_INCIERTO` con su reserva.
 * - Caso D (error transitorio): igual, sin `INCONSISTENTE`.
 *
 * Lanza 409 si otro proceso tiene la serie (reintentable), si la solicitud sigue en curso o si el
 * comprobante está `Inconsistente` (eso es una resolución supervisada).
 */
export async function recuperarAutorizacion(
  comprobanteId: bigint,
  tenantId: bigint,
  usuarioId: bigint,
): Promise<ResultadoRecuperacion> {
  const { fe, intento } = await cargarEstado(comprobanteId, tenantId);

  // Idempotente: un comprobante ya autorizado no se vuelve a consultar
  if (fe && fe.Estado === "AUTORIZADO" && fe.CAE) {
    return {
      success: true,
      accion: "YA_AUTORIZADO",
      estadoObservado: null,
      estadoVisible: "Sí",
      comprobanteId,
      intentoId: intento?.Id ?? BigInt(0),
      facturaElectronicaId: fe.Id,
      cbteNumero: fe.CbteNumero ?? undefined,
      cae: fe.CAE,
      caeFchVto: fe.CAEFchVto?.toISOString() || undefined,
      resultado: "A",
      mensaje: "El comprobante ya está autorizado: no hay nada que recuperar.",
      detalle: null,
    };
  }

  const ctx = armarContexto(comprobanteId, tenantId, fe, intento);

  switch (ctx.intento.EstadoIntento) {
    case "INCONSISTENTE":
      throw createError.conflict(
        "El comprobante está Inconsistente con ARCA: no se recupera automáticamente. Requiere una resolución supervisada.",
        { motivo: "INCONSISTENTE" },
      );
    case "AUTORIZADO":
      throw createError.conflict(
        "El intento figura autorizado pero la factura no quedó consolidada. Derivalo a soporte.",
        { motivo: "ESTADO_DESFASADO" },
      );
    case "SOLICITANDO":
      if (leaseVigente(ctx.intento)) {
        throw createError.conflict(
          "La solicitud a ARCA sigue en curso. Esperá unos segundos y volvé a intentarlo.",
          { motivo: "PROCESANDO", reintentable: true },
        );
      }
      break;
    default:
      break;
  }

  const d = await consultarYAplicar(ctx, { marcarInconsistenteSiDifiere: true });
  const base = {
    comprobanteId,
    intentoId: ctx.intento.Id,
    facturaElectronicaId: ctx.intento.FacturaElectronicaId ?? undefined,
    cbteNumero: ctx.identidad.cbteNumero,
  };
  const numero = ctx.identidad.cbteNumero;

  let resultado: ResultadoRecuperacion;
  let mensajeRegistro: string;
  let resultadoCorto: string;

  switch (d.tipo) {
    case "CONSOLIDADO":
      mensajeRegistro = `Autorización recuperada desde ARCA: comprobante ${numero} con los mismos datos que se solicitaron.`;
      resultadoCorto = "AUTORIZADO";
      resultado = {
        ...base,
        success: true,
        accion: "CONSOLIDADO",
        estadoObservado: d.estadoObservado,
        estadoVisible: "Sí",
        facturaElectronicaId: d.facturaElectronicaId,
        cae: d.cae,
        caeFchVto: d.caeFchVto ?? undefined,
        resultado: "A",
        mensaje: mensajeRegistro,
        detalle: d.informe,
      };
      break;
    case "INCONSISTENTE":
      mensajeRegistro = d.mensaje;
      resultadoCorto = "INCONSISTENTE";
      resultado = {
        ...base,
        success: false,
        accion: "INCONSISTENTE",
        estadoObservado: d.estadoObservado,
        estadoVisible: "Inconsistente",
        mensaje: d.mensaje,
        detalle: d.informe,
      };
      break;
    case "SIGUE_INCIERTO":
      mensajeRegistro = textoEstadoObservado("NO_FIGURA", numero, null);
      resultadoCorto = "SIGUE_INCIERTO";
      resultado = {
        ...base,
        success: false,
        accion: "SIGUE_INCIERTO",
        estadoObservado: "NO_FIGURA",
        estadoVisible: "Por verificar",
        mensaje: mensajeRegistro,
        detalle: null,
        ultimoAutorizado: d.ultimoAutorizado,
      };
      break;
    case "ERROR_CONSULTA":
      mensajeRegistro = `${textoEstadoObservado("ERROR_CONSULTA", numero, null)} (${d.mensaje})`;
      resultadoCorto = "ERROR_CONSULTA";
      resultado = {
        ...base,
        success: false,
        accion: "ERROR_CONSULTA",
        estadoObservado: "ERROR_CONSULTA",
        estadoVisible: estadoVisibleActual(ctx),
        mensaje: mensajeRegistro,
        detalle: null,
      };
      break;
    case "YA_AUTORIZADO":
      // Otra recuperación lo consolidó mientras esta esperaba: se informa, sin evento tardío
      mensajeRegistro = "El comprobante ya fue autorizado por otra recuperación: no hay nada que recuperar.";
      resultadoCorto = "YA_AUTORIZADO";
      resultado = {
        ...base,
        success: true,
        accion: "YA_AUTORIZADO",
        estadoObservado: null,
        estadoVisible: "Sí",
        facturaElectronicaId: d.facturaElectronicaId ?? base.facturaElectronicaId,
        cae: d.cae ?? undefined,
        caeFchVto: d.caeFchVto ?? undefined,
        resultado: "A",
        mensaje: mensajeRegistro,
        detalle: null,
      };
      break;
    case "NO_APLICADO":
      mensajeRegistro = d.mensaje;
      resultadoCorto = "NO_APLICADO";
      resultado = {
        ...base,
        success: false,
        accion: "NO_APLICADO",
        estadoObservado: null,
        estadoVisible: estadoVisibleActual(ctx),
        mensaje: d.mensaje,
        detalle: null,
      };
      break;
  }

  const { registroId } = await registrarAccion(ctx, {
    tipoAccion: "RECUPERACION",
    usuarioId,
    fence: d.fence,
    resultado: resultadoCorto,
    mensaje: mensajeRegistro,
    evidencia: { accion: resultado.accion, estadoObservado: resultado.estadoObservado, ...d.evidencia },
  });
  resultado.registroId = registroId;

  // La foto va DESPUÉS de haber guardado el CAE; si falla no se revierte nada
  if (d.tipo === "CONSOLIDADO") await retomarFoto(comprobanteId, tenantId);

  return resultado;
}

// ---------------------------------------------------------------------------
// Resolver inconsistencia (supervisión)
// ---------------------------------------------------------------------------

/** Trazabilidad completa del comprobante, sanitizada, para entregar a soporte técnico. */
async function exportacionParaSoporte(ctx: ContextoFiscal): Promise<Prisma.InputJsonValue> {
  const intentos = await prisma.intentoFacturaElectronica.findMany({
    where: { TenantId: ctx.tenantId, ComprobanteId: ctx.comprobanteId },
    orderBy: { IntentoNumero: "asc" },
  });
  const eventos = await prisma.eventoIntentoFiscal.findMany({
    where: { TenantId: ctx.tenantId, IntentoId: { in: intentos.map((i) => i.Id) } },
    orderBy: { Id: "asc" },
  });

  // Campos elegidos a mano: nada de XML crudo, y sin claves que parezcan secretos
  return sanitizarJson({
    version: 1,
    generadoEn: new Date(),
    comprobanteId: ctx.comprobanteId,
    tenantId: ctx.tenantId,
    identidadCongelada: identidadParaEvidencia(ctx),
    facturaElectronica: ctx.fe
      ? {
          id: ctx.fe.Id,
          estado: ctx.fe.Estado,
          estadoTecnico: ctx.fe.EstadoTecnico,
          cbteNumero: ctx.fe.CbteNumero,
        }
      : null,
    intentos: intentos.map((i) => ({
      id: i.Id,
      intentoNumero: i.IntentoNumero,
      tipoAccion: i.TipoAccion,
      estadoIntento: i.EstadoIntento,
      fenceUsado: i.FenceTokenUsado,
      cbteNumero: i.CbteNumero,
      cbteFch: i.CbteFch,
      payload: i.PayloadNormalizado,
      resultado: i.Resultado,
      codigosError: i.CodigosError,
      mensaje: i.Mensaje,
      evidencia: i.Evidencia,
      motivo: i.Motivo,
      usuarioId: i.UsuarioId,
      procesoOrigen: i.ProcesoOrigen,
      creadoEn: i.CreatedAt,
    })),
    eventos: eventos.map((e) => ({
      id: e.Id,
      intentoId: e.IntentoId,
      tipo: e.Tipo,
      fenceUsado: e.FenceTokenUsado,
      resultado: e.Resultado,
      mensaje: e.Mensaje,
      evidencia: e.Evidencia,
      usuarioId: e.UsuarioId,
      creadoEn: e.CreatedAt,
    })),
  });
}

/**
 * Resolución supervisada de un comprobante `Inconsistente` (`facturacion_supervision:set`, FIS-D10).
 *
 * Exige un motivo de al menos 10 caracteres y una de las acciones de `ACCIONES_RESOLUCION`;
 * cualquier otra se rechaza sin tocar nada. Registra un intento `RESOLUCION_SUPERVISADA` con el
 * motivo y la evidencia. Nunca ingresa un CAE manual, vincula una autorización ajena, altera
 * importes/fechas/receptor, borra la factura o los intentos, ni libera la reserva.
 */
export async function resolverInconsistencia(
  comprobanteId: bigint,
  tenantId: bigint,
  usuarioId: bigint,
  datos: { motivo: string; accion: AccionResolucion },
): Promise<ResultadoResolucion> {
  const motivo = typeof datos?.motivo === "string" ? datos.motivo.trim() : "";
  if (motivo.length < MOTIVO_RESOLUCION_MIN) {
    throw createError.validation(
      `El motivo es obligatorio y debe tener al menos ${MOTIVO_RESOLUCION_MIN} caracteres`,
    );
  }
  if (motivo.length > MOTIVO_RESOLUCION_MAX) {
    throw createError.validation(`El motivo no puede superar los ${MOTIVO_RESOLUCION_MAX} caracteres`);
  }
  if (!ACCIONES_RESOLUCION.includes(datos?.accion as AccionResolucion)) {
    throw createError.validation(
      `Acción de resolución no permitida. Las acciones permitidas son: ${ACCIONES_RESOLUCION.join(", ")}`,
    );
  }

  const { fe, intento } = await cargarEstado(comprobanteId, tenantId);
  const ctx = armarContexto(comprobanteId, tenantId, fe, intento);
  if (ctx.intento.EstadoIntento !== "INCONSISTENTE") {
    throw createError.conflict("Sólo se resuelven comprobantes que están Inconsistentes con ARCA.", {
      motivo: "NO_ES_INCONSISTENTE",
    });
  }

  const base = {
    comprobanteId,
    intentoId: ctx.intento.Id,
    facturaElectronicaId: ctx.intento.FacturaElectronicaId ?? undefined,
    cbteNumero: ctx.identidad.cbteNumero,
  };

  // --- Derivar a soporte: no cambia ningún estado ---
  if (datos.accion === "DERIVAR_A_SOPORTE") {
    const mensaje =
      "Se derivó el caso a soporte técnico. El comprobante sigue Inconsistente y la serie sigue protegida; se adjunta la trazabilidad sanitizada.";
    const exportacionSoporte = await exportacionParaSoporte(ctx);
    const { registroId } = await registrarAccion(ctx, {
      tipoAccion: "RESOLUCION_SUPERVISADA",
      usuarioId,
      fence: null,
      resultado: "SOPORTE",
      mensaje,
      motivo,
      evidencia: { accion: datos.accion, motivo },
    });
    return {
      ...base,
      success: false,
      accion: datos.accion,
      resuelto: false,
      estadoVisible: "Inconsistente",
      mensaje,
      estadoObservado: null,
      detalle: null,
      exportacionSoporte,
      registroId,
    };
  }

  // --- Reverificar y consolidar si AHORA coincide por completo ---
  const d = await consultarYAplicar(ctx, { marcarInconsistenteSiDifiere: false });

  let mensaje: string;
  let resultadoCorto: string;
  let resultado: ResultadoResolucion;
  switch (d.tipo) {
    case "CONSOLIDADO":
      mensaje = `Se reverificó en ARCA y el comprobante ${ctx.identidad.cbteNumero} coincide por completo con lo solicitado: autorización consolidada.`;
      resultadoCorto = "AUTORIZADO";
      resultado = {
        ...base,
        success: true,
        accion: datos.accion,
        resuelto: true,
        estadoVisible: "Sí",
        facturaElectronicaId: d.facturaElectronicaId,
        cae: d.cae,
        mensaje,
        estadoObservado: d.estadoObservado,
        detalle: d.informe,
      };
      break;
    case "INCONSISTENTE":
      mensaje = `Se reverificó en ARCA y el comprobante sigue Inconsistente. ${d.mensaje}`;
      resultadoCorto = "SIGUE_INCONSIST";
      resultado = {
        ...base,
        success: false,
        accion: datos.accion,
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje,
        estadoObservado: d.estadoObservado,
        detalle: d.informe,
      };
      break;
    case "SIGUE_INCIERTO":
      mensaje =
        "Se reverificó en ARCA y el comprobante no figura. Sigue Inconsistente y la reserva se conserva: derivalo a soporte.";
      resultadoCorto = "SIGUE_INCONSIST";
      resultado = {
        ...base,
        success: false,
        accion: datos.accion,
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje,
        estadoObservado: "NO_FIGURA",
        detalle: null,
      };
      break;
    case "ERROR_CONSULTA":
      mensaje = `${textoEstadoObservado("ERROR_CONSULTA", ctx.identidad.cbteNumero, null)} (${d.mensaje})`;
      resultadoCorto = "ERROR_CONSULTA";
      resultado = {
        ...base,
        success: false,
        accion: datos.accion,
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje,
        estadoObservado: "ERROR_CONSULTA",
        detalle: null,
      };
      break;
    case "YA_AUTORIZADO":
      mensaje = "Otra operación ya consolidó la autorización de este comprobante: no hay nada que resolver.";
      resultadoCorto = "YA_AUTORIZADO";
      resultado = {
        ...base,
        success: true,
        accion: datos.accion,
        resuelto: true,
        estadoVisible: "Sí",
        facturaElectronicaId: d.facturaElectronicaId ?? base.facturaElectronicaId,
        cae: d.cae ?? undefined,
        mensaje,
        estadoObservado: null,
        detalle: null,
      };
      break;
    case "NO_APLICADO":
      mensaje = d.mensaje;
      resultadoCorto = "NO_APLICADO";
      resultado = {
        ...base,
        success: false,
        accion: datos.accion,
        resuelto: false,
        estadoVisible: "Inconsistente",
        mensaje,
        estadoObservado: null,
        detalle: null,
      };
      break;
  }

  const { registroId } = await registrarAccion(ctx, {
    tipoAccion: "RESOLUCION_SUPERVISADA",
    usuarioId,
    fence: d.fence,
    resultado: resultadoCorto,
    mensaje,
    motivo,
    evidencia: { accion: datos.accion, motivo, estadoObservado: resultado.estadoObservado, ...d.evidencia },
  });
  resultado.registroId = registroId;

  if (d.tipo === "CONSOLIDADO") await retomarFoto(comprobanteId, tenantId);

  return resultado;
}
