/**
 * Estados del vínculo comercial proveedor–tienda (SPEC-PROV-003, D2, D4, D16, R7, R11).
 *
 * Funciones puras: no tocan la base. Las rutas llaman a `transicion` y después
 * actualizan con un `updateMany` condicional por estado (PD1).
 * Los tipos son uniones de strings con los mismos nombres que los enums de Prisma.
 */
import { createError } from "@/lib/errors/types";

export type EstadoVinculo =
  | "PENDIENTE"
  | "APROBADO"
  | "RECHAZADO"
  | "SUSPENDIDO"
  | "BLOQUEADO"
  | "CANCELADO";

export type AccionVinculo =
  | "SOLICITAR"
  | "ACEPTAR_INVITACION"
  | "APROBAR"
  | "RECHAZAR"
  | "SUSPENDER"
  | "BLOQUEAR"
  | "REACTIVAR"
  | "CANCELAR"
  | "CAMBIAR_SUCURSAL";

/** Quién hace la acción. */
export type LadoVinculo = "PROVEEDOR" | "TIENDA";

/** Resultado de una transición: el estado en el que queda el vínculo. */
export type ResultadoTransicion = EstadoVinculo;

/** Opciones de `transicion`: `cuitCoincide` solo importa al aceptar una invitación (D4). */
export interface OpcionesTransicion {
  cuitCoincide?: boolean;
}

/** Resultado de `puedePedir` (R11). */
export type PuedePedir = "SI" | "REVISION" | "NO";

/** Quién puede hacer cada acción. */
const LADO_DE_ACCION: Record<AccionVinculo, LadoVinculo> = {
  SOLICITAR: "TIENDA",
  ACEPTAR_INVITACION: "TIENDA",
  APROBAR: "PROVEEDOR",
  RECHAZAR: "PROVEEDOR",
  SUSPENDER: "PROVEEDOR",
  BLOQUEAR: "PROVEEDOR",
  REACTIVAR: "PROVEEDOR",
  CANCELAR: "TIENDA",
  CAMBIAR_SUCURSAL: "TIENDA",
};

/** Cómo se llama cada estado en lenguaje simple, para los mensajes de error. */
const NOMBRE_ESTADO: Record<EstadoVinculo, string> = {
  PENDIENTE: "pendiente de aprobación",
  APROBADO: "aprobado",
  RECHAZADO: "rechazado",
  SUSPENDIDO: "suspendido",
  BLOQUEADO: "bloqueado",
  CANCELADO: "cancelado",
};

/** Acciones que arrancan (o reinician) un vínculo desde la tienda. */
const ESTADOS_QUE_REINICIAN: ReadonlyArray<EstadoVinculo | null> = [
  null,
  "RECHAZADO",
  "CANCELADO",
];

const MENSAJE_YA_VINCULADO = "Ya estás vinculado con este proveedor";

/** Describe el estado actual para el mensaje de error. */
function describirEstado(estado: EstadoVinculo | null): string {
  return estado === null
    ? "todavía no hay un vínculo"
    : `el vínculo está ${NOMBRE_ESTADO[estado]}`;
}

/** Error 409 con el estado actual en lenguaje simple (R7). */
function transicionInvalida(
  estado: EstadoVinculo | null,
  accion: AccionVinculo,
): Error {
  const que: Record<AccionVinculo, string> = {
    SOLICITAR: "solicitar el vínculo",
    ACEPTAR_INVITACION: "aceptar la invitación",
    APROBAR: "aprobar el vínculo",
    RECHAZAR: "rechazar el vínculo",
    SUSPENDER: "suspender el vínculo",
    BLOQUEAR: "bloquear el vínculo",
    REACTIVAR: "reactivar el vínculo",
    CANCELAR: "cancelar el vínculo",
    CAMBIAR_SUCURSAL: "cambiar la sucursal de entrega",
  };
  return createError.conflict(
    `No se puede ${que[accion]}: ${describirEstado(estado)}.`,
    { estadoActual: estado, accion },
  );
}

/**
 * Devuelve el estado en el que queda el vínculo, o lanza un 409 (R7).
 *
 * @param estadoActual `null` si todavía no hay vínculo entre las dos partes.
 * @param accion lo que se quiere hacer.
 * @param lado quién lo hace; limita las acciones permitidas.
 * @param opciones `cuitCoincide` al aceptar una invitación (D4).
 */
export function transicion(
  estadoActual: EstadoVinculo | null,
  accion: AccionVinculo,
  lado: LadoVinculo,
  opciones: OpcionesTransicion = {},
): ResultadoTransicion {
  if (LADO_DE_ACCION[accion] !== lado) {
    throw createError.conflict(
      lado === "PROVEEDOR"
        ? "Esta acción solo la puede hacer la tienda."
        : "Esta acción solo la puede hacer el proveedor.",
      { estadoActual, accion, lado },
    );
  }

  switch (accion) {
    case "SOLICITAR":
      if (ESTADOS_QUE_REINICIAN.includes(estadoActual)) return "PENDIENTE";
      throw transicionInvalida(estadoActual, accion);

    case "ACEPTAR_INVITACION":
      // D16: ya vinculados no se vuelve a aceptar; PENDIENTE lo resuelve como D4.
      if (
        estadoActual === "APROBADO" ||
        estadoActual === "SUSPENDIDO" ||
        estadoActual === "BLOQUEADO"
      ) {
        throw createError.conflict(MENSAJE_YA_VINCULADO, {
          estadoActual,
          accion,
        });
      }
      return opciones.cuitCoincide === true ? "APROBADO" : "PENDIENTE";

    case "APROBAR":
      if (estadoActual === "PENDIENTE") return "APROBADO";
      throw transicionInvalida(estadoActual, accion);

    case "RECHAZAR":
      if (estadoActual === "PENDIENTE") return "RECHAZADO";
      throw transicionInvalida(estadoActual, accion);

    case "SUSPENDER":
      if (estadoActual === "APROBADO") return "SUSPENDIDO";
      throw transicionInvalida(estadoActual, accion);

    case "BLOQUEAR":
      if (estadoActual === "APROBADO") return "BLOQUEADO";
      throw transicionInvalida(estadoActual, accion);

    case "REACTIVAR":
      if (estadoActual === "SUSPENDIDO" || estadoActual === "BLOQUEADO") {
        return "APROBADO";
      }
      throw transicionInvalida(estadoActual, accion);

    case "CANCELAR":
      // La tienda no puede salir de un bloqueo: solo lo levanta el proveedor (D2).
      if (
        estadoActual === "PENDIENTE" ||
        estadoActual === "APROBADO" ||
        estadoActual === "SUSPENDIDO"
      ) {
        return "CANCELADO";
      }
      throw transicionInvalida(estadoActual, accion);

    case "CAMBIAR_SUCURSAL":
      if (
        estadoActual === "PENDIENTE" ||
        estadoActual === "APROBADO" ||
        estadoActual === "SUSPENDIDO"
      ) {
        return estadoActual;
      }
      throw transicionInvalida(estadoActual, accion);
  }
}

/** El motivo es obligatorio al suspender y al bloquear (D2); al rechazar o cancelar es opcional. */
export function motivoObligatorio(accion: AccionVinculo): boolean {
  return accion === "SUSPENDER" || accion === "BLOQUEAR";
}

/**
 * Qué pasa con un pedido nuevo según el estado del vínculo (R11, PD9).
 * `SUSPENDIDO` lo manda a revisión; `BLOQUEADO`, `CANCELADO` y el resto no dejan pedir.
 */
export function puedePedir(estado: EstadoVinculo | null): PuedePedir {
  if (estado === "APROBADO") return "SI";
  if (estado === "SUSPENDIDO") return "REVISION";
  return "NO";
}
