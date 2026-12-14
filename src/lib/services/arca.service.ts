/**
 * Servicio de integración con ARCA (ex-AFIP) para facturación electrónica.
 * Wrapper de @arcasdk/core adaptado a PuntoX.
 */

import { decryptText } from "./crypto.service";
import prisma from "@/DB/prisma";
import {
  ArcaPrevalidacionError,
  ArcaRespuestaError,
  ArcaTransporteError,
  crearClienteWsfe,
  type ArcaMensaje,
  type ClasificacionArca,
  type ConsultaComprobanteCruda,
  type ResultGetCrudo,
} from "./wsfev1.client";
import {
  TIPO_COMPROBANTE_LOCAL_A_AFIP,
  CONCEPTO_AFIP,
  MONEDA_LOCAL_A_AFIP,
  PORCENTAJE_IVA_A_AFIP,
  ESTADO_FACTURA_ELECTRONICA,
  RESULTADO_AFIP,
  requiereAutorizacionAfip,
} from "@/lib/constants/afip";

export {
  ArcaPrevalidacionError,
  ArcaRespuestaError,
  ArcaTransporteError,
  type ClasificacionArca,
  type ConsultaComprobanteCruda,
  type ResultGetCrudo,
};

// Types for ARCA integration
export interface ArcaConfig {
  cuit: number;
  cert: string; // Certificado PEM desencriptado
  key: string; // Clave privada PEM desencriptada
  production: boolean;
}

export interface VoucherData {
  CantReg: number;
  PtoVta: number;
  CbteTipo: number;
  Concepto: number;
  DocTipo: number;
  DocNro: number;
  CbteDesde: number;
  CbteHasta: number;
  CbteFch: string; // YYYYMMDD
  ImpTotal: number;
  ImpTotConc: number;
  ImpNeto: number;
  ImpOpEx: number;
  ImpIVA: number;
  ImpTrib: number;
  MonId: string;
  MonCotiz: number;
  CondicionIVAReceptorId: number;
  // Campos de servicio (Concepto 2 o 3)
  FchServDesde?: string;
  FchServHasta?: string;
  FchVtoPago?: string;
  // Detalle IVA
  Iva?: Array<{
    Id: number;
    BaseImp: number;
    Importe: number;
  }>;
  // Comprobantes asociados (obligatorio para Notas de Crédito/Débito): el
  // comprobante que se está acreditando/debitando.
  CbtesAsoc?: Array<{
    Tipo: number;
    PtoVta: number;
    Nro: number;
    Cuit: string;
    CbteFch?: string;
  }>;
  // Tributos, opcionales, compradores y período asociado (WSFEv1 v4.8)
  Tributos?: Array<{
    Id: number;
    Desc?: string;
    BaseImp: number;
    Alic: number;
    Importe: number;
  }>;
  Opcionales?: Array<{ Id: string; Valor: string }>;
  Compradores?: Array<{ DocTipo: number; DocNro: number; Porcentaje: number }>;
  PeriodoAsoc?: { FchDesde: string; FchHasta: string };
}

export interface VoucherResult {
  CAE: string;
  CAEFchVto: string;
  CbteDesde: number;
  CbteHasta: number;
  /**
   * Compatibilidad: 'A' autorizado, 'R' rechazo confirmado por ARCA. Si el
   * resultado es INCIERTO nunca es 'A' ni 'R': es 'P' (parcial) o '' (sin dato).
   * Para decidir, usar `clasificacion`.
   */
  Resultado: string;
  /** Clasificación estricta (FISC-003): solo `RECHAZO_CONFIRMADO` es un rechazo. */
  clasificacion: ClasificacionArca;
  /**
   * `FeCabResp.FchProceso` tal cual lo informó ARCA (`yyyymmddHHMMSS`, hora Argentina).
   * Se interpreta con `parsearFchProceso` (no con `new Date`).
   */
  FchProceso?: string;
  Observaciones?: string;
  Errores?: string;
}

export interface AutorizarComprobanteInput {
  comprobanteId: bigint;
  tenantId: bigint;
  sucursalId: bigint;
}

export interface AutorizarComprobanteResult {
  success: boolean;
  cae?: string;
  caeFchVto?: string;
  cbteNumero?: number;
  resultado?: string;
  observaciones?: string;
  errores?: string;
  facturaElectronicaId?: bigint;
}

/**
 * Traduce mensajes de error crudos de ARCA/WSAA a mensajes claros y
 * accionables para el usuario. Si no reconoce el patrón, devuelve el
 * mensaje original sin modificar (nunca se pierde información).
 */
export function interpretarErrorArca(mensaje: string | undefined): string {
  if (!mensaje) return mensaje ?? "Error desconocido al comunicarse con ARCA";

  if (mensaje.includes("cms.cert.untrusted")) {
    return (
      "El certificado AFIP cargado no es válido para el entorno seleccionado. " +
      "Los certificados de Homologación y Producción son distintos aunque " +
      "correspondan al mismo CUIT: verificá en Configuración → Fiscal que el " +
      "certificado subido corresponda al entorno tildado (Producción u " +
      "Homologación)."
    );
  }

  return mensaje;
}

/**
 * Obtiene la configuración AFIP del tenant, desencriptando los certificados.
 * Retorna null si no hay configuración AFIP habilitada.
 */
export async function getArcaConfig(
  tenantId: bigint,
  checkHabilitado = true,
): Promise<ArcaConfig | null> {
  const config = await prisma.configuracion.findFirst({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
    },
    select: {
      Cuit: true,
      AfipCertificado: true,
      AfipClavePrivada: true,
      AfipEntornoProduccion: true,
      AfipHabilitado: true,
    },
  });

  if (!config || !config.AfipCertificado || !config.AfipClavePrivada) {
    return null;
  }

  if (checkHabilitado && !config.AfipHabilitado) {
    return null;
  }

  // Limpiar CUIT (quitar guiones)
  const cuitLimpio = config.Cuit.replace(/[-\s]/g, "");
  if (!/^\d{11}$/.test(cuitLimpio)) {
    throw new Error(`CUIT inválido: ${config.Cuit}. Debe tener 11 dígitos.`);
  }

  try {
    const cert = decryptText(config.AfipCertificado);
    const key = decryptText(config.AfipClavePrivada);

    return {
      cuit: Number(cuitLimpio),
      cert,
      key,
      production: config.AfipEntornoProduccion,
    };
  } catch (error) {
    throw new Error(
      "Error al desencriptar certificados AFIP. Verifique que AFIP_ENCRYPTION_KEY sea correcta.",
    );
  }
}

/**
 * Obtiene el punto de venta AFIP asignado a una sucursal.
 */
export async function getPuntoVentaSucursal(
  tenantId: bigint,
  sucursalId: bigint,
): Promise<number | null> {
  const sucursal = await prisma.sucursal.findFirst({
    where: {
      Id: sucursalId,
      TenantId: tenantId,
      EstaEliminado: false,
    },
    select: {
      PuntoVentaAfip: true,
    },
  });

  return sucursal?.PuntoVentaAfip ?? null;
}

/** Texto "[code] msg | [code] msg" a partir de los mensajes de ARCA. */
function formatearMensajes(mensajes: ArcaMensaje[]): string | undefined {
  if (mensajes.length === 0) return undefined;
  return mensajes.map((m) => `[${m.Code}] ${m.Msg}`).join(" | ");
}

/**
 * Registra una falla de ARCA sin secretos (solo operación, código y mensaje) y
 * devuelve el error a relanzar. Los errores tipados conservan su clase y su
 * `code`; el mensaje se traduce con `interpretarErrorArca`.
 */
function registrarYTraducir(operacion: string, error: unknown): Error {
  if (error instanceof ArcaTransporteError) {
    const traducido = new ArcaTransporteError(
      interpretarErrorArca(error.message),
      {
        code: error.code,
        etapa: error.etapa,
        operacion: error.operacion,
        httpStatus: error.httpStatus,
      },
    );
    console.error(
      `[ARCA] ${operacion} falló (${traducido.etapa}/${traducido.code}):`,
      traducido.message,
    );
    return traducido;
  }
  if (
    error instanceof ArcaPrevalidacionError ||
    error instanceof ArcaRespuestaError
  ) {
    console.error(`[ARCA] ${operacion} falló (${error.code}):`, error.message);
    return error;
  }
  const mensaje = interpretarErrorArca(
    (error as { message?: string } | null)?.message ||
      "Error desconocido al comunicarse con ARCA",
  );
  console.error(`[ARCA] ${operacion} falló:`, mensaje);
  return new Error(mensaje);
}

/**
 * Obtiene el último número de comprobante autorizado por AFIP para un PDV + tipo
 * (`FECompUltimoAutorizado`). Devuelve 0 solo si ARCA informa `CbteNro = 0`
 * (serie vacía). Si la respuesta no trae el número lanza `ArcaRespuestaError`;
 * si no se pudo consultar, `ArcaTransporteError`.
 */
export async function getUltimoComprobanteAutorizado(
  arcaConfig: ArcaConfig,
  puntoVenta: number,
  cbteTipo: number,
): Promise<number> {
  try {
    return await crearClienteWsfe(arcaConfig).ultimoAutorizado(
      puntoVenta,
      cbteTipo,
    );
  } catch (error) {
    throw registrarYTraducir("Consulta del último comprobante", error);
  }
}

/**
 * Consulta un comprobante en ARCA (`FECompConsultar`) y devuelve la respuesta
 * CRUDA completa: cabecera, `Iva`, `Tributos`, `CbtesAsoc`, `Opcionales`,
 * `Compradores`, `PeriodoAsoc`, `Observaciones`, `Resultado`, `CodAutorizacion`,
 * `EmisionTipo`, `FchVto`, `FchProceso` y `CbteDesde/Hasta`.
 * `existe: false` solo si ARCA respondió el error 602; "no se pudo consultar"
 * lanza (`ArcaTransporteError` / `ArcaRespuestaError`), no equivale a "no existe".
 */
export async function consultarComprobanteCrudo(
  arcaConfig: ArcaConfig,
  puntoVenta: number,
  cbteTipo: number,
  cbteNumero: number,
): Promise<ConsultaComprobanteCruda> {
  try {
    return await crearClienteWsfe(arcaConfig).consultar(
      puntoVenta,
      cbteTipo,
      cbteNumero,
    );
  } catch (error) {
    throw registrarYTraducir("Consulta de comprobante", error);
  }
}

/**
 * Obtiene la información de un comprobante específico desde ARCA.
 * Devuelve `null` solo si ARCA dice que el comprobante no existe (error 602). Si
 * la consulta falla (red, timeout, auth) relanza el error: "no se pudo consultar"
 * no es lo mismo que "no existe" (FIS-01b).
 *
 * Forma exacta que devuelve hoy: `{ ResultGet }`, donde `ResultGet` es el
 * `FECompConsultarResult.ResultGet` crudo de ARCA, en PascalCase y sin recortes
 * (`ImpTotal`, `DocTipo`, `DocNro`, `CodAutorizacion`, `FchVto`, `Resultado`,
 * `CbteDesde`, `CbteHasta`, `Iva.AlicIva`, `Tributos.Tributo`,
 * `CbtesAsoc.CbteAsoc`, ...). Es la forma que lee hoy `facturacion.service.ts`
 * (`voucherInfo.ResultGet.*`). Para el resto de la respuesta (errores, eventos)
 * usar `consultarComprobanteCrudo`.
 */
export async function getVoucherInfo(
  arcaConfig: ArcaConfig,
  puntoVenta: number,
  cbteTipo: number,
  cbteNumero: number,
): Promise<{ ResultGet: ResultGetCrudo } | null> {
  const consulta = await consultarComprobanteCrudo(
    arcaConfig,
    puntoVenta,
    cbteTipo,
    cbteNumero,
  );
  return consulta.existe && consulta.resultGet
    ? { ResultGet: consulta.resultGet }
    : null;
}

/**
 * Autoriza un comprobante contra ARCA (solicita CAE, `FECAESolicitar`).
 *
 * La respuesta se clasifica de forma estricta (`clasificacion`):
 * - `AUTORIZADO`: `Resultado = "A"` con CAE.
 * - `RECHAZO_CONFIRMADO`: `Resultado = "R"` explícito, con errores/observaciones.
 * - `INCIERTO`: respuesta vacía, sin `Resultado`, `P` o desconocida. NO es un rechazo.
 *
 * Errores que lanza (quien llama debe distinguirlos):
 * - `ArcaPrevalidacionError`: no pasó las validaciones locales; no se envió nada.
 * - `ArcaTransporteError`: timeout (25 s), red, HTTP o login. En etapa `WSFE` el
 *   resultado es incierto (ARCA pudo haber autorizado); en etapa `WSAA` no se envió.
 */
export async function autorizarVoucher(
  arcaConfig: ArcaConfig,
  voucherData: VoucherData,
): Promise<VoucherResult> {
  try {
    // Sin volcar el comprobante ni la respuesta a los logs: llevan CUIT /
    // documento del cliente e importes.
    const r = await crearClienteWsfe(arcaConfig).solicitarCae(voucherData);

    // Compatibilidad: nunca "A" sin CAE ni "R" sin que ARCA lo haya dicho
    const resultado =
      r.clasificacion === "AUTORIZADO"
        ? RESULTADO_AFIP.APROBADO
        : r.clasificacion === "RECHAZO_CONFIRMADO"
          ? RESULTADO_AFIP.RECHAZADO
          : r.resultado === RESULTADO_AFIP.PARCIAL
            ? RESULTADO_AFIP.PARCIAL
            : "";

    return {
      CAE: r.cae,
      CAEFchVto: r.caeFchVto,
      CbteDesde: voucherData.CbteDesde,
      CbteHasta: voucherData.CbteHasta,
      Resultado: resultado,
      clasificacion: r.clasificacion,
      FchProceso: r.fchProceso ?? undefined,
      Observaciones: formatearMensajes(r.observaciones),
      Errores: formatearMensajes(r.errores),
    };
  } catch (error) {
    // No devolver "R": no sabemos si ARCA llegó a autorizar el comprobante
    throw registrarYTraducir("Autorización de comprobante", error);
  }
}

/**
 * Verifica la conexión con ARCA autenticándose y consultando los PDV habilitados.
 */
export async function verificarConexionArca(
  arcaConfig: ArcaConfig,
): Promise<{ ok: boolean; puntosDeVenta?: any[]; error?: string }> {
  try {
    const { Arca } = await import("@arcasdk/core");

    const arca = new Arca({
      cuit: arcaConfig.cuit,
      cert: arcaConfig.cert,
      key: arcaConfig.key,
      production: arcaConfig.production,
    });

    const pdvs = await arca.electronicBillingService.getSalesPoints();

    return {
      ok: true,
      puntosDeVenta: Array.isArray(pdvs)
        ? pdvs
        : (pdvs as any).ResultGet || [pdvs],
    };
  } catch (error: any) {
    return {
      ok: false,
      error: error.message || "Error desconocido al conectar con ARCA",
    };
  }
}
