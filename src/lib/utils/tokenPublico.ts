/**
 * Código aleatorio para links públicos (comprobantes, invitaciones de vínculo).
 * 16 bytes en base64url: 22 caracteres, nunca derivados de un Id.
 */
import { randomBytes } from "crypto";

/** Largo del código: 16 bytes en base64url ocupan 22 caracteres. */
export const LARGO_TOKEN_PUBLICO = 22;

/** Formato válido de un código público. */
export const FORMATO_TOKEN_PUBLICO = /^[A-Za-z0-9_-]{22}$/;

/** Código nuevo: 16 bytes aleatorios en base64url (22 caracteres). */
export function generarTokenPublico(): string {
  return randomBytes(16).toString("base64url");
}
