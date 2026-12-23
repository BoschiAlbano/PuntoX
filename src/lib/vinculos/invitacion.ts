/**
 * Invitación del proveedor a un cliente y CUIT (SPEC-PROV-003, D3, D14, R5, R6).
 *
 * Funciones puras. El estado de la invitación se calcula, no se guarda (PD3).
 */
import { generarTokenPublico } from "@/lib/utils/tokenPublico";

/** Días que dura una invitación (D3, Q5). */
export const DIAS_VIGENCIA_INVITACION = 30;

/** Texto cuando la invitación no se puede usar (R5). */
export const MENSAJE_INVITACION_INVALIDA =
  "La invitación venció o ya se usó. Pedile una nueva a tu proveedor";

export type EstadoInvitacion = "VIGENTE" | "USADA" | "VENCIDA" | "REVOCADA";

/** Lo que hace falta de una invitación para calcular su estado. */
export interface DatosInvitacion {
  UsadaEn: Date | null;
  Revocada: boolean;
  VenceEn: Date;
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Código nuevo para el link de la invitación (16 bytes, base64url, 22 caracteres). */
export function generarTokenInvitacion(): string {
  return generarTokenPublico();
}

/** Fecha de vencimiento de una invitación creada en `ahora` (+30 días). */
export function venceEn(ahora: Date): Date {
  return new Date(ahora.getTime() + DIAS_VIGENCIA_INVITACION * MS_POR_DIA);
}

/**
 * Estado calculado. Prioridad: usada, revocada, vencida.
 * Vence cuando `ahora` es igual o posterior a `VenceEn`.
 */
export function estadoInvitacion(
  invitacion: DatosInvitacion,
  ahora: Date,
): EstadoInvitacion {
  if (invitacion.UsadaEn) return "USADA";
  if (invitacion.Revocada) return "REVOCADA";
  if (ahora.getTime() >= invitacion.VenceEn.getTime()) return "VENCIDA";
  return "VIGENTE";
}

/** `true` si la invitación se puede aceptar (R5). */
export function esValida(invitacion: DatosInvitacion, ahora: Date): boolean {
  return estadoInvitacion(invitacion, ahora) === "VIGENTE";
}

// La regla del CUIT vive en `cuit.ts` (sin `crypto`, se usa también en el navegador).
export { normalizarCuit, cuitValido, mismoCuit } from "./cuit";
