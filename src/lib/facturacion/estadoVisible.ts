/**
 * Estado visible de una factura electrónica (SPEC-FISC-003, §8.1 de la spec).
 *
 * Función pura, sin Prisma ni red: sirve igual en el servidor (rutas, tablero,
 * lotes) y en el cliente (chip de `CajaActual`, historial fiscal).
 *
 * Los ocho estados visibles salen del subestado técnico (`EstadoTecnico`) de la
 * `FacturaElectronica`; `Estado` (`PENDIENTE | RECHAZADO | AUTORIZADO`) se conserva
 * por compatibilidad y solo desempata filas históricas.
 */

/** Los ocho estados que ve el operador. */
export const ESTADOS_VISIBLES_FISCALES = [
  "Sí",
  "No",
  "Pendiente",
  "Procesando",
  "Rechazada",
  "Por verificar",
  "Inconsistente",
  "No aplica",
] as const;

export type EstadoVisibleFiscal = (typeof ESTADOS_VISIBLES_FISCALES)[number];

/** Subestado técnico (mismo catálogo que el enum `EstadoTecnicoFiscal` de Prisma). */
export type EstadoTecnicoFacturaElectronica =
  | "NO_FISCAL"
  | "HISTORICO_OTRA_MODALIDAD"
  | "NO_SOLICITADA"
  | "ERROR_PREVALIDACION"
  | "HISTORICO_SIN_EVIDENCIA"
  | "PENDIENTE_PROCESAMIENTO"
  | "SOLICITANDO"
  | "RESULTADO_INCIERTO"
  | "RECHAZO_ARCA_CONFIRMADO"
  | "AUTORIZADO"
  | "INCONSISTENTE";

/** Lo mínimo que hace falta de una `FacturaElectronica` para calcular su estado visible. */
export interface FacturaParaEstadoVisible {
  Estado?: string | null;
  EstadoTecnico?: string | null;
  CAE?: string | null;
  CbteNumero?: number | null;
}

export interface OpcionesEstadoVisible {
  /**
   * `false` = el comprobante no es de los que van a ARCA (`NO_FISCAL`): sin factura
   * electrónica se muestra `No aplica` en lugar de `No`. Por defecto se asume que sí.
   */
  requiereArca?: boolean;
  /**
   * Solo para `SOLICITANDO`: si el lease de la serie ya venció, la solicitud está en
   * ejecución sin dueño vivo y se muestra `Por verificar` (spec §8.1, "lease vencido").
   * Sin dato (`undefined`) se asume que el lease sigue vigente.
   */
  leaseVigente?: boolean;
}

/**
 * Mapeo de §8.1: subestado técnico a estado visible.
 *
 * - Sin factura electrónica: `No` (sujeto a CAE y todavía no solicitado), o `No aplica`
 *   si el comprobante no requiere ARCA.
 * - Un CAE guardado en una factura `AUTORIZADO` manda siempre: `Sí`.
 * - Filas históricas sin subestado confiable (`HISTORICO_SIN_EVIDENCIA`): `PENDIENTE` con
 *   número es una solicitud posiblemente enviada (`Por verificar`, spec §11); el resto es `No`.
 */
export function estadoVisibleDe(
  fe: FacturaParaEstadoVisible | null | undefined,
  opciones: OpcionesEstadoVisible = {},
): EstadoVisibleFiscal {
  if (!fe) return opciones.requiereArca === false ? "No aplica" : "No";

  if (fe.Estado === "AUTORIZADO" && fe.CAE) return "Sí";

  switch (fe.EstadoTecnico as EstadoTecnicoFacturaElectronica | null | undefined) {
    case "NO_FISCAL":
    case "HISTORICO_OTRA_MODALIDAD":
      return "No aplica";
    case "NO_SOLICITADA":
    case "ERROR_PREVALIDACION":
      return "No";
    case "PENDIENTE_PROCESAMIENTO":
      return "Pendiente";
    case "SOLICITANDO":
      return opciones.leaseVigente === false ? "Por verificar" : "Procesando";
    case "RESULTADO_INCIERTO":
      return "Por verificar";
    case "RECHAZO_ARCA_CONFIRMADO":
      return "Rechazada";
    case "AUTORIZADO":
      return "Sí";
    case "INCONSISTENTE":
      return "Inconsistente";
    case "HISTORICO_SIN_EVIDENCIA":
    default:
      // Sin subestado confiable: nunca se asume que "no se envió" si hay número.
      if (fe.Estado === "PENDIENTE" && fe.CbteNumero != null) return "Por verificar";
      return "No";
  }
}
