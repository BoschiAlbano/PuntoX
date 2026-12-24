/**
 * Aviso al operador según el estado fiscal real de una operación (SPEC-FISC-003 T12, §8.1).
 *
 * Función pura, sin Prisma ni red, para las pantallas que reciben el bloque `fiscal` de la
 * venta, el cobro, la nota de crédito o la de débito. La operación comercial ya está
 * confirmada: esto solo decide qué tono y qué texto se muestran.
 *
 * - Éxito (toast verde): solo `Sí` y `No aplica`.
 * - Rechazo confirmado (toast rojo): `Rechazada`.
 * - Todo lo demás es una advertencia (toast amarillo): `Por verificar`, `No`, `Inconsistente`,
 *   `Pendiente` y `Procesando`. Nunca se presenta como éxito algo que no tiene CAE.
 * - Una nota que el operador dejó para autorizar después (SPEC-FISC-005) va en tono neutral.
 */
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";

/** Colores de `addToast` que usa el aviso. */
export type TonoAvisoFiscal = "success" | "warning" | "danger" | "default";

/** Lo mínimo del bloque `fiscal` que hace falta (compatible con `RespuestaFiscal`). */
export interface FiscalEntrada {
  estadoVisible?: EstadoVisibleFiscal | null;
  mensaje?: string | null;
  postergada?: boolean;
}

export interface AvisoFiscal {
  estadoVisible: EstadoVisibleFiscal;
  tono: TonoAvisoFiscal;
  /** `true` solo en `Sí` y `No aplica`: ahí corresponde el toast de éxito de siempre. */
  exitoso: boolean;
  /** Título corto del toast cuando no es un éxito. */
  titulo: string;
  /** Texto del servidor (`fiscal.mensaje`) o uno genérico del estado si no vino. */
  mensaje: string;
}

const TITULOS: Record<EstadoVisibleFiscal, string> = {
  Sí: "Autorizada por ARCA",
  "No aplica": "No requiere ARCA",
  Rechazada: "ARCA rechazó el comprobante",
  "Por verificar": "Comprobante por verificar en ARCA",
  No: "Comprobante sin autorizar en ARCA",
  Inconsistente: "Comprobante inconsistente con ARCA",
  Pendiente: "Comprobante pendiente en ARCA",
  Procesando: "Comprobante en proceso en ARCA",
};

const MENSAJES: Record<EstadoVisibleFiscal, string> = {
  Sí: "ARCA autorizó el comprobante.",
  "No aplica": "Este comprobante no requiere autorización de ARCA.",
  Rechazada: "ARCA rechazó el comprobante. Reprocesalo desde Caja.",
  "Por verificar": "No se sabe si ARCA lo autorizó. Verificalo en ARCA desde Caja.",
  No: "El comprobante todavía no se autorizó en ARCA. Podés autorizarlo desde Caja.",
  Inconsistente: "El comprobante quedó inconsistente con ARCA y requiere a un supervisor.",
  Pendiente: "El comprobante quedó pendiente de autorización en ARCA.",
  Procesando: "El comprobante se está autorizando en ARCA. Consultá su estado en unos segundos.",
};

/** Los estados que se anuncian como éxito. */
export function esEstadoFiscalExitoso(estado: EstadoVisibleFiscal): boolean {
  return estado === "Sí" || estado === "No aplica";
}

/** Tono del toast de un estado visible. */
export function tonoDeEstadoFiscal(estado: EstadoVisibleFiscal): TonoAvisoFiscal {
  if (esEstadoFiscalExitoso(estado)) return "success";
  return estado === "Rechazada" ? "danger" : "warning";
}

/**
 * Aviso a mostrar para el bloque `fiscal` de una respuesta, o `null` si la respuesta no lo
 * trae (versión vieja del servidor): el que llama usa entonces los campos de siempre.
 */
export function avisoFiscalDe(fiscal: FiscalEntrada | null | undefined): AvisoFiscal | null {
  const estado = fiscal?.estadoVisible;
  if (!estado || !(estado in TITULOS)) return null;
  const postergada = estado === "No" && fiscal?.postergada === true;
  return {
    estadoVisible: estado,
    tono: postergada ? "default" : tonoDeEstadoFiscal(estado),
    exitoso: esEstadoFiscalExitoso(estado),
    titulo: postergada ? "Para autorizar después" : TITULOS[estado],
    mensaje: fiscal?.mensaje?.trim() || MENSAJES[estado],
  };
}
