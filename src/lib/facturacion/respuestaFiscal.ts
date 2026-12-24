/**
 * Bloque fiscal uniforme de las respuestas de venta, cobro, nota de crédito y nota de
 * débito (SPEC-FISC-003, T11; §8.2 de la spec).
 *
 * Funciones puras, sin Prisma ni red: sirven en el servidor (rutas) y los tipos se pueden
 * importar desde la UI. La operación comercial ya está confirmada cuando esto se arma:
 * ninguna falla fiscal la revierte (F3-D10 / F3-RN-05). Lo único que cambia es qué se le
 * cuenta al operador sobre el estado REAL de la factura electrónica.
 */
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import type { MotivoFiscal } from "@/lib/services/facturacion.service";

/** Qué operación comercial disparó la autorización (define el texto de los mensajes). */
export type OperacionFiscal = "venta" | "cobro" | "nota-credito" | "nota-debito";

/** Bloque fiscal que devuelven las cuatro operaciones, además de los campos de compatibilidad. */
export interface RespuestaFiscal {
  /** Uno de los ocho estados visibles (§8.1). */
  estadoVisible: EstadoVisibleFiscal;
  /** Texto listo para mostrar, en español rioplatense. */
  mensaje: string;
  /** Sólo con `estadoVisible = "Sí"`. */
  cae?: string;
  /** Número con el que ARCA autorizó. Sólo con `estadoVisible = "Sí"` (nunca uno reservado). */
  cbteNumero?: number;
  /** Intento fiscal (`IntentoFacturaElectronica`) que originó el estado, si lo hay. */
  intentoId?: number;
  /** Por qué no se completó la autorización (sólo cuando no quedó autorizada). */
  motivo?: MotivoFiscal;
  /** El operador la dejó para autorizar después (SPEC-FISC-005): no es una falla. */
  postergada?: true;
}

/**
 * Lo único que hace falta del resultado de `autorizarComprobante()`. Es estructural a
 * propósito: no depende del servicio y se puede armar a mano en un test.
 */
export interface ResultadoFiscalEntrada {
  success: boolean;
  estadoVisible?: EstadoVisibleFiscal;
  cae?: string;
  caeFchVto?: string;
  cbteNumero?: number;
  errores?: string;
  observaciones?: string;
  intentoId?: bigint | number;
  motivo?: MotivoFiscal;
}

/**
 * Campos de siempre (`arcaStatus`, `cae`, `arcaErrores`…) que leen las pantallas actuales.
 *
 * `arcaStatus` usa el vocabulario de `FacturaElectronica.Estado`: `AUTORIZADO` sólo con
 * CAE, `RECHAZADO` sólo con un rechazo confirmado por ARCA, `PENDIENTE` para todo lo demás
 * (por verificar, procesando, inconsistente, sin autorizar) y `null` si no aplica ARCA.
 * Nunca es `null` con ARCA activa y la factura sin CAE: así "Compartir" sigue bloqueado.
 */
export interface CompatArca {
  arcaStatus: "AUTORIZADO" | "RECHAZADO" | "PENDIENTE" | null;
  cae?: string;
  caeFchVto?: string;
  cbteNumero?: number;
  arcaErrores?: string;
}

const REGISTRADO: Record<OperacionFiscal, string> = {
  venta: "La venta quedó registrada",
  cobro: "El cobro quedó registrado",
  "nota-credito": "La nota de crédito quedó registrada",
  "nota-debito": "La nota de débito quedó registrada",
};

/** Con artículo, para armar la frase: "la factura", "la nota de crédito". */
const DOCUMENTO: Record<OperacionFiscal, string> = {
  venta: "la factura",
  cobro: "la factura",
  "nota-credito": "la nota de crédito",
  "nota-debito": "la nota de débito",
};

/** Dónde se reintenta: las notas y las facturas se reprocesan desde Caja. */
const DONDE = "desde Caja";

function limpiar(texto: string | undefined): string {
  return (texto ?? "").trim().replace(/[.\s]+$/, "");
}

/** Une `errores` y `observaciones` de ARCA en un solo texto (el formato de siempre). */
export function detalleDeArca(entrada: {
  errores?: string;
  observaciones?: string;
}): string | undefined {
  const detalle = [entrada.errores, entrada.observaciones]
    .map((t) => limpiar(t))
    .filter(Boolean)
    .join(" | ");
  return detalle || undefined;
}

/** Mensaje claro para el operador según el estado real (§8.2). */
export function mensajeFiscal(
  operacion: OperacionFiscal,
  estado: EstadoVisibleFiscal,
  detalle?: string,
): string {
  const registrado = REGISTRADO[operacion];
  const doc = DOCUMENTO[operacion];
  const conDetalle = detalle ? `: ${limpiar(detalle)}` : "";

  switch (estado) {
    case "Sí":
      return `${registrado} y ${doc} fue autorizada por ARCA.`;
    case "Rechazada":
      return `${registrado}, pero ARCA rechazó ${doc}${conDetalle}. Corregí lo que corresponda y reprocesala ${DONDE}.`;
    case "Por verificar":
      return `${registrado}; ${doc} quedó por verificar en ARCA. No la vuelvas a emitir: verificala ${DONDE}.`;
    case "Procesando":
      return `${registrado}; ${doc} se está autorizando en ARCA en este momento. Consultá su estado en unos segundos.`;
    case "Pendiente":
      return `${registrado}; ${doc} quedó pendiente de autorización en ARCA.`;
    case "Inconsistente":
      return `${registrado}; ${doc} quedó inconsistente con ARCA y requiere la revisión de un supervisor.`;
    case "No aplica":
      return `${registrado}. Este comprobante no requiere autorización de ARCA.`;
    case "No":
    default:
      return `${registrado}, pero ${doc} no se autorizó en ARCA${conDetalle}. Podés autorizarla ${DONDE}.`;
  }
}

/** Convierte el estado visible en el `arcaStatus` de siempre (ver `CompatArca`). */
export function arcaStatusCompat(estado: EstadoVisibleFiscal): CompatArca["arcaStatus"] {
  if (estado === "Sí") return "AUTORIZADO";
  if (estado === "Rechazada") return "RECHAZADO";
  if (estado === "No aplica") return null;
  return "PENDIENTE";
}

/**
 * Arma el bloque fiscal y los campos de compatibilidad a partir del resultado de
 * `autorizarComprobante()`. Si el resultado no trae `estadoVisible` (no debería pasar) se
 * asume `Sí` cuando hubo éxito y `Por verificar` si no: nunca se inventa un rechazo.
 */
export function construirRespuestaFiscal(
  resultado: ResultadoFiscalEntrada,
  operacion: OperacionFiscal,
): { fiscal: RespuestaFiscal; compat: CompatArca } {
  const estadoVisible: EstadoVisibleFiscal =
    resultado.estadoVisible ?? (resultado.success ? "Sí" : "Por verificar");
  const autorizada = estadoVisible === "Sí";
  const detalle = resultado.success ? undefined : detalleDeArca(resultado);

  const fiscal: RespuestaFiscal = {
    estadoVisible,
    mensaje: mensajeFiscal(operacion, estadoVisible, detalle),
    ...(autorizada && resultado.cae ? { cae: resultado.cae } : {}),
    ...(autorizada && resultado.cbteNumero != null
      ? { cbteNumero: resultado.cbteNumero }
      : {}),
    ...(resultado.intentoId != null ? { intentoId: Number(resultado.intentoId) } : {}),
    ...(!autorizada && resultado.motivo ? { motivo: resultado.motivo } : {}),
  };

  const compat: CompatArca = {
    arcaStatus: arcaStatusCompat(estadoVisible),
    cae: resultado.cae,
    caeFchVto: resultado.caeFchVto,
    ...(autorizada && resultado.cbteNumero != null
      ? { cbteNumero: resultado.cbteNumero }
      : {}),
    arcaErrores: autorizada ? undefined : detalle,
  };

  return { fiscal, compat };
}

/**
 * Respuesta cuando ARCA no se llamó: el comprobante no requiere ARCA o el comercio no la
 * usa (`No aplica`), o todavía no se solicitó (`No`, p. ej. la factura se autoriza al
 * cobrarla, o falló algo antes de enviar).
 */
export function respuestaFiscalSinEnvio(
  operacion: OperacionFiscal,
  estado: Extract<EstadoVisibleFiscal, "No aplica" | "No">,
  opciones: {
    /** Detalle técnico (va a `arcaErrores` y al final del mensaje). */
    detalle?: string;
    /** Reemplaza el mensaje estándar. */
    mensaje?: string;
  } = {},
): { fiscal: RespuestaFiscal; compat: CompatArca } {
  return {
    fiscal: {
      estadoVisible: estado,
      mensaje: opciones.mensaje ?? mensajeFiscal(operacion, estado, opciones.detalle),
    },
    compat: {
      arcaStatus: arcaStatusCompat(estado),
      arcaErrores: estado === "No" ? opciones.detalle : undefined,
    },
  };
}

/**
 * Respuesta de una operación que el operador dejó para autorizar después (SPEC-FISC-005).
 * Queda en `No`, sin `motivo` ni errores: una falla técnica nunca se informa así.
 */
export function respuestaFiscalPostergada(
  operacion: OperacionFiscal,
): { fiscal: RespuestaFiscal; compat: CompatArca } {
  const { fiscal, compat } = respuestaFiscalSinEnvio(operacion, "No", {
    mensaje: `${REGISTRADO[operacion]} sin autorizar. Autorizala desde Ventas › Comprobantes.`,
  });
  return { fiscal: { ...fiscal, postergada: true }, compat };
}
