/**
 * Cliente WSFEv1 (facturación electrónica de ARCA) propio y delgado.
 *
 * Existe porque `@arcasdk/core` 1.3.1 no admite timeout ni `AbortSignal`, y su
 * `getVoucherInfo` descarta IVA, tributos, asociados y fechas de servicio
 * (SPEC-FISC-003, `caracterizacion.md` §2 y §5.2). Acá se resuelven tres
 * operaciones (`FECompUltimoAutorizado`, `FECompConsultar` y `FECAESolicitar`)
 * con `soap` y un timeout real por llamada. El login WSAA sigue siendo del SDK
 * (`AuthRepository`, con el mismo almacén de tickets que usa `Arca`), pero con
 * un `SoapClient` que también le pone timeout.
 *
 * Reglas:
 * - Nunca se loguea ni se guarda certificado, clave, token ni sign. Los errores
 *   que salen de acá llevan solo un mensaje saneado y un código.
 * - Un error de transporte (`ArcaTransporteError`) NO es un rechazo: si ocurre
 *   en la etapa `WSFE`, ARCA pudo haber procesado la solicitud igual.
 * - Una respuesta vacía, sin `Resultado`, `P` o desconocida es INCIERTA.
 */

import type { Client } from "soap";
import type { VoucherData } from "./arca.service";

/** Tiempo máximo de cada llamada SOAP (WSAA o WSFE). */
export const TIMEOUT_ARCA_MS = 25_000;

const URL_WSFEV1_PRODUCCION = "https://servicios1.afip.gov.ar/wsfev1/service.asmx";
const URL_WSFEV1_HOMOLOGACION = "https://wswhomo.afip.gov.ar/wsfev1/service.asmx";
const WSDL_PRODUCCION = "wsfe-production.wsdl";
const WSDL_HOMOLOGACION = "wsfe.wsdl";
const SERVICIO_WSAA = "wsfe";

// ---------------------------------------------------------------------------
// Errores tipados
// ---------------------------------------------------------------------------

/** Etapa en la que falló: `WSAA` = login (nada llegó a WSFE), `WSFE` = el servicio de facturación. */
export type ArcaEtapa = "WSAA" | "WSFE";

export type ArcaTransporteCode =
  | "TIMEOUT"
  | "RED"
  | "HTTP"
  | "AUTENTICACION"
  | "DESCONOCIDO";

/**
 * Falla de comunicación con ARCA (timeout, red, HTTP, SOAP Fault, login).
 * No dice nada sobre el comprobante: en etapa `WSFE` el resultado es incierto.
 */
export class ArcaTransporteError extends Error {
  readonly code: ArcaTransporteCode;
  readonly etapa: ArcaEtapa;
  readonly operacion: string;
  readonly httpStatus?: number;

  constructor(
    message: string,
    detalle: {
      code: ArcaTransporteCode;
      etapa: ArcaEtapa;
      operacion: string;
      httpStatus?: number;
    },
  ) {
    super(message);
    this.name = "ArcaTransporteError";
    this.code = detalle.code;
    this.etapa = detalle.etapa;
    this.operacion = detalle.operacion;
    this.httpStatus = detalle.httpStatus;
  }
}

/** El comprobante no pasó las validaciones locales: no se envió nada a ARCA. */
export class ArcaPrevalidacionError extends Error {
  readonly code = "PREVALIDACION" as const;

  constructor(message: string) {
    super(message);
    this.name = "ArcaPrevalidacionError";
  }
}

/** ARCA respondió con `Errors` o sin el dato esperado (no es un fallo de transporte). */
export class ArcaRespuestaError extends Error {
  readonly code = "RESPUESTA_ARCA" as const;
  readonly errores: ArcaMensaje[];
  readonly operacion: string;

  constructor(message: string, operacion: string, errores: ArcaMensaje[] = []) {
    super(message);
    this.name = "ArcaRespuestaError";
    this.operacion = operacion;
    this.errores = errores;
  }
}

// ---------------------------------------------------------------------------
// Tipos de la respuesta (cruda, tal cual la deja `soap`)
// ---------------------------------------------------------------------------

export interface ArcaMensaje {
  Code: number;
  Msg: string;
}

type Lista<T> = T | T[] | undefined | null;

/** Normaliza el "uno o varios" que devuelve `soap` a un arreglo. */
export function aLista<T>(valor: Lista<T>): T[] {
  if (valor == null) return [];
  return Array.isArray(valor) ? valor : [valor];
}

export interface ResultGetCrudo {
  Concepto?: number;
  DocTipo?: number;
  DocNro?: number;
  CbteDesde?: number;
  CbteHasta?: number;
  CbteFch?: string;
  ImpTotal?: number;
  ImpTotConc?: number;
  ImpNeto?: number;
  ImpOpEx?: number;
  ImpTrib?: number;
  ImpIVA?: number;
  FchServDesde?: string;
  FchServHasta?: string;
  FchVtoPago?: string;
  MonId?: string;
  MonCotiz?: number;
  CondicionIVAReceptorId?: number;
  Resultado?: string;
  CodAutorizacion?: string;
  EmisionTipo?: string;
  FchVto?: string;
  FchProceso?: string;
  Observaciones?: { Obs?: Lista<ArcaMensaje> };
  CbtesAsoc?: {
    CbteAsoc?: Lista<{
      Tipo: number;
      PtoVta: number;
      Nro: number;
      Cuit?: string;
      CbteFch?: string;
    }>;
  };
  Tributos?: {
    Tributo?: Lista<{
      Id: number;
      Desc?: string;
      BaseImp: number;
      Alic: number;
      Importe: number;
    }>;
  };
  Iva?: { AlicIva?: Lista<{ Id: number; BaseImp: number; Importe: number }> };
  Opcionales?: { Opcional?: Lista<{ Id: string; Valor: string }> };
  Compradores?: {
    Comprador?: Lista<{ DocTipo: number; DocNro: number; Porcentaje: number }>;
  };
  PeriodoAsoc?: { FchDesde?: string; FchHasta?: string };
  [campo: string]: unknown;
}

/** Resultado de `FECompConsultar`, sin recortar nada de lo que devolvió ARCA. */
export interface ConsultaComprobanteCruda {
  /** `true` si ARCA devolvió el comprobante; `false` solo si respondió el error 602 (inexistente). */
  existe: boolean;
  /** `FECompConsultarResult.ResultGet` tal cual (cabecera, `Iva`, `Tributos`, `CbtesAsoc`, ...). */
  resultGet: ResultGetCrudo | null;
  errores: ArcaMensaje[];
  eventos: ArcaMensaje[];
  /** `FECompConsultarResult` completo. */
  respuesta: unknown;
}

export type ClasificacionArca = "AUTORIZADO" | "RECHAZO_CONFIRMADO" | "INCIERTO";

/** Resultado de `FECAESolicitar` ya clasificado. */
export interface RespuestaSolicitudCae {
  clasificacion: ClasificacionArca;
  /** `Resultado` explícito de ARCA (detalle o cabecera); `null` si no vino. */
  resultado: string | null;
  cae: string;
  caeFchVto: string;
  /** `FeCabResp.FchProceso` tal cual (`yyyymmddHHMMSS`, hora Argentina); `null` si no vino. */
  fchProceso: string | null;
  errores: ArcaMensaje[];
  observaciones: ArcaMensaje[];
  eventos: ArcaMensaje[];
  /** `FECAESolicitarResult` completo (puede ser `undefined` si ARCA no devolvió nada). */
  respuesta: unknown;
}

export interface ArcaCredenciales {
  cuit: number;
  cert: string;
  key: string;
  production: boolean;
}

/** Ajustes internos (tests): el tiempo de espera, otra URL de WSFE o un login ya resuelto. */
export interface OpcionesWsfe {
  timeoutMs?: number;
  endpointWsfe?: string;
  /** Si viene, reemplaza al login WSAA del SDK. */
  obtenerAuth?: () => Promise<{ Auth: { Token: string; Sign: string; Cuit: number } }>;
}

// ---------------------------------------------------------------------------
// Utilidades (saneo y clasificación de errores)
// ---------------------------------------------------------------------------

/** Quita de un mensaje todo lo que parezca token, sign o PEM, y lo acota. */
export function limpiarMensaje(mensaje: unknown): string {
  const texto = typeof mensaje === "string" ? mensaje : "";
  return texto
    .replace(/<(token|sign)>[\s\S]*?<\/\1>/gi, "<$1>[oculto]</$1>")
    .replace(/\b(token|sign)\b\s*[=:]\s*\S+/gi, "$1=[oculto]")
    .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[pem oculto]")
    .slice(0, 500);
}

const CODIGOS_RED = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ERR_NETWORK",
]);

function convertirError(
  error: unknown,
  vencido: boolean,
  etapa: ArcaEtapa,
  operacion: string,
  timeoutMs: number,
): ArcaTransporteError {
  if (error instanceof ArcaTransporteError) return error;

  const e = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    response?: { status?: unknown };
  };
  const codigoOriginal = typeof e.code === "string" ? e.code : undefined;
  const status =
    typeof e.response?.status === "number" ? e.response.status : undefined;
  const base = { etapa, operacion, httpStatus: status };

  if (vencido) {
    return new ArcaTransporteError(
      `ARCA no respondió en ${Math.round(timeoutMs / 1000)} s (${operacion})`,
      { ...base, code: "TIMEOUT" },
    );
  }

  const mensaje = limpiarMensaje(e.message) || "Error de comunicación con ARCA";

  if (codigoOriginal && (CODIGOS_RED.has(codigoOriginal) || codigoOriginal.startsWith("UND_ERR"))) {
    return new ArcaTransporteError(mensaje, { ...base, code: "RED" });
  }
  if (etapa === "WSAA") {
    return new ArcaTransporteError(mensaje, { ...base, code: "AUTENTICACION" });
  }
  if (status !== undefined) {
    return new ArcaTransporteError(mensaje, { ...base, code: "HTTP" });
  }
  return new ArcaTransporteError(mensaje, { ...base, code: "DESCONOCIDO" });
}

/**
 * Corre `fn` con un `AbortSignal` que se dispara a los `timeoutMs`. Además de
 * cancelar la solicitud, deja de esperar: aunque el cliente ignore la señal, la
 * promesa se rechaza como `TIMEOUT`.
 */
async function conTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  detalle: { etapa: ArcaEtapa; operacion: string; timeoutMs: number },
): Promise<T> {
  const controlador = new AbortController();
  let vencido = false;
  const timer = setTimeout(() => {
    vencido = true;
    controlador.abort();
  }, detalle.timeoutMs);

  const abortada = new Promise<never>((_resolve, reject) => {
    controlador.signal.addEventListener(
      "abort",
      () => reject(new Error("solicitud cancelada")),
      { once: true },
    );
  });

  try {
    return await Promise.race([fn(controlador.signal), abortada]);
  } catch (error) {
    throw convertirError(
      error,
      vencido,
      detalle.etapa,
      detalle.operacion,
      detalle.timeoutMs,
    );
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Fechas de ARCA
// ---------------------------------------------------------------------------

// Argentina no tiene horario de verano: el offset es fijo (UTC-3).
const OFFSET_ARGENTINA = "-03:00";

/**
 * Interpreta `FchProceso` de ARCA (`yyyymmddHHMMSS`, o `yyyymmdd`) como hora ARGENTINA y
 * devuelve el instante real. Así el día que ve el operador (en hora argentina) es el que
 * informó ARCA, aunque el servidor corra en UTC (una autorización de las 23:30 no pasa
 * al día siguiente). `null` si falta o no tiene un formato válido.
 */
export function parsearFchProceso(valor: unknown): Date | null {
  if (valor == null) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?$/.exec(String(valor).trim());
  if (!m) return null;
  const [, anio, mes, dia, hora = "00", min = "00", seg = "00"] = m;
  const fecha = new Date(`${anio}-${mes}-${dia}T${hora}:${min}:${seg}.000${OFFSET_ARGENTINA}`);
  if (Number.isNaN(fecha.getTime())) return null;
  // Rechaza fechas que JS "corrige" (31 de febrero, hora 25...)
  const comoFecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  if (comoFecha.getUTCMonth() !== Number(mes) - 1) return null;
  if (Number(hora) > 23 || Number(min) > 59 || Number(seg) > 59) return null;
  return fecha;
}

// ---------------------------------------------------------------------------
// Prevalidación local (la misma lógica que hacía `Voucher` del SDK)
// ---------------------------------------------------------------------------

/**
 * Valida el comprobante antes de tocar la red. Lanza `ArcaPrevalidacionError`:
 * en ese caso no se envió nada y no hay incertidumbre.
 */
export function prevalidarVoucher(v: VoucherData): void {
  if (!v.PtoVta || v.PtoVta <= 0) {
    throw new ArcaPrevalidacionError("Punto de venta inválido. Debe ser mayor a cero.");
  }
  if (!v.CbteTipo || v.CbteTipo <= 0) {
    throw new ArcaPrevalidacionError("Tipo de comprobante inválido. Debe ser mayor a cero.");
  }
  if (!v.CbteDesde || !v.CbteHasta) {
    throw new ArcaPrevalidacionError(
      "Números de comprobante inválidos. CbteDesde y CbteHasta son requeridos.",
    );
  }
  if (v.CbteDesde > v.CbteHasta) {
    throw new ArcaPrevalidacionError("CbteDesde no puede ser mayor que CbteHasta.");
  }
  const cantidad = v.CbteHasta - v.CbteDesde + 1;
  if (v.CantReg !== cantidad) {
    throw new ArcaPrevalidacionError(
      `CantReg (${v.CantReg}) debe ser igual a la cantidad de comprobantes (${cantidad})`,
    );
  }
  if (v.CbteTipo === 11) {
    if (v.ImpIVA !== 0) {
      throw new ArcaPrevalidacionError(
        "El campo ImpIVA (Importe de IVA) para comprobantes tipo C debe ser igual a cero (0).",
      );
    }
    if (v.Iva && v.Iva.length > 0) {
      throw new ArcaPrevalidacionError(
        "Para comprobantes tipo C el array Iva no debe informarse.",
      );
    }
  }
  if ((v.CbteTipo === 1 || v.CbteTipo === 6) && v.ImpIVA > 0 && !(v.Iva && v.Iva.length > 0)) {
    throw new ArcaPrevalidacionError(
      `Para comprobantes tipo ${v.CbteTipo === 1 ? "A" : "B"}, si ImpIVA es mayor a 0, debe informarse el array Iva con el detalle de alícuotas.`,
    );
  }
  if (v.Iva && v.Iva.length > 0) {
    const totalIva = v.Iva.reduce((suma, iva) => suma + iva.Importe, 0);
    if (Math.abs(v.ImpIVA - totalIva) > 0.01) {
      throw new ArcaPrevalidacionError(
        `El campo ImpIVA (${v.ImpIVA}) debe ser igual a la suma de los importes del array Iva (${totalIva}).`,
      );
    }
  }
  const sumaImportes =
    (v.ImpTotConc ?? 0) + v.ImpNeto + (v.ImpOpEx ?? 0) + v.ImpTrib + v.ImpIVA;
  if (Math.abs(v.ImpTotal - sumaImportes) > 0.01) {
    throw new ArcaPrevalidacionError(
      `El campo 'Importe Total' ImpTotal (${v.ImpTotal}) debe ser igual a la suma de ImpTotConc + ImpNeto + ImpOpEx + ImpTrib + ImpIVA = ${sumaImportes}.`,
    );
  }
  if (!v.Concepto || v.Concepto < 1 || v.Concepto > 3) {
    throw new ArcaPrevalidacionError(
      "Concepto inválido. Debe ser 1 (Productos), 2 (Servicios) o 3 (Productos y Servicios).",
    );
  }
  if (!v.DocTipo || v.DocTipo <= 0) {
    throw new ArcaPrevalidacionError("Tipo de documento inválido.");
  }
  if (!v.MonId || v.MonId.length === 0) {
    throw new ArcaPrevalidacionError("Moneda (MonId) es requerida.");
  }
  if (!v.MonCotiz || v.MonCotiz <= 0) {
    throw new ArcaPrevalidacionError("Cotización de moneda (MonCotiz) debe ser mayor a cero.");
  }
}

// ---------------------------------------------------------------------------
// Clasificación de la respuesta de FECAESolicitar
// ---------------------------------------------------------------------------

/**
 * Clasifica `FECAESolicitarResult` sin deducir nada de lo que no dice:
 * - `Resultado === "A"` con CAE: AUTORIZADO.
 * - `Resultado === "R"` explícito: RECHAZO_CONFIRMADO.
 * - Todo lo demás (vacío, sin `Resultado`, `P`, desconocido, `A` sin CAE): INCIERTO.
 * El `Resultado` del detalle manda; la cabecera se usa solo si no hay detalle.
 */
export function clasificarRespuestaCae(respuesta: unknown): RespuestaSolicitudCae {
  const r = (respuesta ?? {}) as {
    FeCabResp?: { Resultado?: unknown; FchProceso?: unknown };
    FeDetResp?: { FECAEDetResponse?: Lista<Record<string, unknown>> };
    Errors?: { Err?: Lista<ArcaMensaje> };
    Events?: { Evt?: Lista<ArcaMensaje> };
  };
  const detalle = aLista(r.FeDetResp?.FECAEDetResponse)[0] as
    | {
        Resultado?: unknown;
        CAE?: unknown;
        CAEFchVto?: unknown;
        Observaciones?: { Obs?: Lista<ArcaMensaje> };
      }
    | undefined;

  const textoResultado = (valor: unknown): string | null =>
    typeof valor === "string" && valor.trim() !== "" ? valor.trim().toUpperCase() : null;

  const resultado =
    textoResultado(detalle?.Resultado) ?? textoResultado(r.FeCabResp?.Resultado);
  const cae = detalle?.CAE != null ? String(detalle.CAE).trim() : "";
  const caeFchVto = detalle?.CAEFchVto != null ? String(detalle.CAEFchVto).trim() : "";

  let clasificacion: ClasificacionArca = "INCIERTO";
  if (resultado === "A" && cae !== "") clasificacion = "AUTORIZADO";
  else if (resultado === "R") clasificacion = "RECHAZO_CONFIRMADO";

  const fchProceso =
    r.FeCabResp?.FchProceso != null && String(r.FeCabResp.FchProceso).trim() !== ""
      ? String(r.FeCabResp.FchProceso).trim()
      : null;

  return {
    clasificacion,
    resultado,
    cae: clasificacion === "AUTORIZADO" ? cae : "",
    caeFchVto: clasificacion === "AUTORIZADO" ? caeFchVto : "",
    fchProceso,
    errores: aLista(r.Errors?.Err),
    observaciones: aLista(detalle?.Observaciones?.Obs),
    eventos: aLista(r.Events?.Evt),
    respuesta,
  };
}

// ---------------------------------------------------------------------------
// Cliente
// ---------------------------------------------------------------------------

export interface ClienteWsfe {
  /** `FECompUltimoAutorizado`: último número autorizado (0 = serie vacía). */
  ultimoAutorizado(puntoVenta: number, cbteTipo: number): Promise<number>;
  /** `FECompConsultar`: respuesta cruda completa. */
  consultar(
    puntoVenta: number,
    cbteTipo: number,
    cbteNumero: number,
  ): Promise<ConsultaComprobanteCruda>;
  /** `FECAESolicitar`: pide el CAE y clasifica la respuesta. */
  solicitarCae(voucher: VoucherData): Promise<RespuestaSolicitudCae>;
}

/** Arma el detalle de `FECAEDetRequest` (mismo formato que el SDK, más tributos y compradores). */
function armarDetalle(v: VoucherData) {
  return {
    Concepto: v.Concepto,
    DocTipo: v.DocTipo,
    DocNro: v.DocNro,
    CbteDesde: v.CbteDesde,
    CbteHasta: v.CbteHasta,
    CbteFch: v.CbteFch,
    ImpTotal: v.ImpTotal,
    ImpTotConc: v.ImpTotConc,
    ImpNeto: v.ImpNeto,
    ImpOpEx: v.ImpOpEx,
    ImpIVA: v.ImpIVA,
    ImpTrib: v.ImpTrib,
    FchServDesde: v.FchServDesde,
    FchServHasta: v.FchServHasta,
    FchVtoPago: v.FchVtoPago,
    MonId: v.MonId,
    MonCotiz: v.MonCotiz,
    CondicionIVAReceptorId: v.CondicionIVAReceptorId,
    CbtesAsoc: v.CbtesAsoc ? { CbteAsoc: v.CbtesAsoc } : undefined,
    Tributos: v.Tributos ? { Tributo: v.Tributos } : undefined,
    Iva: v.Iva ? { AlicIva: v.Iva } : undefined,
    Opcionales: v.Opcionales ? { Opcional: v.Opcionales } : undefined,
    Compradores: v.Compradores ? { Comprador: v.Compradores } : undefined,
    PeriodoAsoc: v.PeriodoAsoc,
  };
}

/** Código de error de ARCA para "no hay datos para los parámetros" (comprobante inexistente). */
const CODIGO_INEXISTENTE = 602;

/**
 * Crea el cliente WSFEv1 para un comercio. Cada operación hace login WSAA (con
 * ticket cacheado por el SDK) y una llamada SOAP, ambas con timeout.
 */
export function crearClienteWsfe(
  credenciales: ArcaCredenciales,
  opciones: OpcionesWsfe = {},
): ClienteWsfe {
  const timeoutMs = opciones.timeoutMs ?? TIMEOUT_ARCA_MS;
  const endpoint =
    opciones.endpointWsfe ??
    (credenciales.production ? URL_WSFEV1_PRODUCCION : URL_WSFEV1_HOMOLOGACION);
  const wsdl = credenciales.production ? WSDL_PRODUCCION : WSDL_HOMOLOGACION;

  /** Ejecuta una operación de WSFE: login, cliente SOAP y llamada con timeout. */
  async function invocar(operacion: string, parametros: Record<string, unknown>): Promise<unknown> {
    // Import dinámico: no falla si el paquete no está instalado (igual que antes)
    const sdk = await import("@arcasdk/core");

    class SoapClientConTimeout extends sdk.SoapClient {
      override async call(client: Client, methodName: string, params: unknown) {
        const etapa: ArcaEtapa = methodName === "loginCmsAsync" ? "WSAA" : "WSFE";
        const nombre = etapa === "WSAA" ? "WSAA loginCms" : methodName.replace(/Async$/, "");
        return conTimeout(
          async (signal) => {
            const metodo = (client as unknown as Record<string, unknown>)[methodName];
            if (typeof metodo !== "function") {
              throw new Error(`Método ${methodName} no encontrado en el cliente SOAP`);
            }
            // `soap` acepta (args, opciones): las opciones llegan a axios (signal)
            return (await metodo.call(client, params, { signal })) as never;
          },
          { etapa, operacion: nombre, timeoutMs },
        );
      }
    }
    const soapClient = new SoapClientConTimeout(false);

    const auth = opciones.obtenerAuth
      ? await opciones.obtenerAuth()
      : await obtenerAuthSdk(sdk, soapClient, credenciales);

    let cliente: Client;
    try {
      cliente = await soapClient.createClient<Client>(wsdl, { forceSoap12Headers: true });
      soapClient.setEndpoint(cliente, endpoint);
    } catch (error) {
      throw convertirError(error, false, "WSFE", operacion, timeoutMs);
    }

    const [salida] = (await soapClient.call(
      cliente,
      `${operacion}Async`,
      { ...auth, ...parametros },
    )) as unknown as [Record<string, unknown> | undefined];
    return salida?.[`${operacion}Result`];
  }

  return {
    async ultimoAutorizado(puntoVenta, cbteTipo) {
      const resultado = (await invocar("FECompUltimoAutorizado", {
        PtoVta: puntoVenta,
        CbteTipo: cbteTipo,
      })) as { CbteNro?: unknown; Errors?: { Err?: Lista<ArcaMensaje> } } | undefined;

      const numero =
        resultado?.CbteNro == null || resultado.CbteNro === ""
          ? NaN
          : Number(resultado.CbteNro);
      if (Number.isInteger(numero) && numero >= 0) return numero;

      const errores = aLista(resultado?.Errors?.Err);
      throw new ArcaRespuestaError(
        errores.length > 0
          ? `ARCA informó errores al consultar el último comprobante: ${errores
              .map((e) => `[${e.Code}] ${e.Msg}`)
              .join(" | ")}`
          : "ARCA no informó el último número autorizado (respuesta sin CbteNro)",
        "FECompUltimoAutorizado",
        errores,
      );
    },

    async consultar(puntoVenta, cbteTipo, cbteNumero) {
      const resultado = (await invocar("FECompConsultar", {
        FeCompConsReq: { CbteTipo: cbteTipo, CbteNro: cbteNumero, PtoVta: puntoVenta },
      })) as
        | {
            ResultGet?: ResultGetCrudo | null;
            Errors?: { Err?: Lista<ArcaMensaje> };
            Events?: { Evt?: Lista<ArcaMensaje> };
          }
        | undefined;

      const errores = aLista(resultado?.Errors?.Err);
      const eventos = aLista(resultado?.Events?.Evt);

      if (resultado?.ResultGet) {
        return {
          existe: true,
          resultGet: resultado.ResultGet,
          errores,
          eventos,
          respuesta: resultado,
        };
      }
      if (errores.some((e) => Number(e.Code) === CODIGO_INEXISTENTE)) {
        return { existe: false, resultGet: null, errores, eventos, respuesta: resultado };
      }
      // Sin comprobante y sin el 602: no se puede afirmar que no exista
      throw new ArcaRespuestaError(
        errores.length > 0
          ? `ARCA informó errores al consultar el comprobante: ${errores
              .map((e) => `[${e.Code}] ${e.Msg}`)
              .join(" | ")}`
          : "ARCA devolvió una respuesta vacía al consultar el comprobante",
        "FECompConsultar",
        errores,
      );
    },

    async solicitarCae(voucher) {
      prevalidarVoucher(voucher);
      const respuesta = await invocar("FECAESolicitar", {
        FeCAEReq: {
          FeCabReq: {
            CantReg: voucher.CbteHasta - voucher.CbteDesde + 1,
            PtoVta: voucher.PtoVta,
            CbteTipo: voucher.CbteTipo,
          },
          FeDetReq: { FECAEDetRequest: [armarDetalle(voucher)] },
        },
      });
      return clasificarRespuestaCae(respuesta);
    },
  };
}

/**
 * Login WSAA con `AuthRepository` del SDK. El ticket se guarda donde lo guarda
 * `Arca` por defecto (`ticketPath` de su contexto), así que se comparte con el
 * resto del SDK y WSAA no recibe logins de más.
 */
async function obtenerAuthSdk(
  sdk: typeof import("@arcasdk/core"),
  soapClient: InstanceType<typeof import("@arcasdk/core").SoapClient>,
  credenciales: ArcaCredenciales,
): Promise<{ Auth: { Token: string; Sign: string; Cuit: number } }> {
  const contexto = {
    cuit: credenciales.cuit,
    cert: credenciales.cert,
    key: credenciales.key,
    production: credenciales.production,
  };
  try {
    // El `Arca` solo se construye para leer la ruta de tickets por defecto
    const ticketPath = (new sdk.Arca(contexto) as unknown as { context?: { ticketPath?: string } })
      .context?.ticketPath;
    const ticketStorage = ticketPath
      ? new sdk.FileSystemTicketStorage({
          ticketPath,
          cuit: credenciales.cuit,
          production: credenciales.production,
        })
      : undefined;

    const authRepository = new sdk.AuthRepository({
      ...contexto,
      handleTicket: false,
      ticketStorage,
      useHttpsAgent: false,
      soapClient,
    });
    const ticket = await authRepository.login(SERVICIO_WSAA);
    return authRepository.getAuthParams(ticket, credenciales.cuit) as {
      Auth: { Token: string; Sign: string; Cuit: number };
    };
  } catch (error) {
    // Falla de login (red, timeout, certificado, ticket): nada llegó a WSFE
    throw convertirError(error, false, "WSAA", "WSAA loginCms", TIMEOUT_ARCA_MS);
  }
}
