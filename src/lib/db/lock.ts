import { Prisma } from "../../../prisma/generated/prisma";

/**
 * Toma un lock advisory de Postgres a nivel transacción para una clave de texto
 * (por ejemplo `caja:{tenantId}:{sucursalId}`). Si otra transacción ya tiene el
 * lock de esa clave, espera a que termine. Sirve para serializar secciones del
 * tipo "buscar y después crear" que de otro modo se pisan entre sí.
 *
 * El lock dura hasta el fin de la transacción (commit o rollback) y se libera
 * solo: sin transacción no sirve, por eso exige el cliente `tx`.
 */
export async function bloquearClave(
  tx: Prisma.TransactionClient,
  clave: string,
): Promise<void> {
  // $executeRaw (no $queryRaw): pg_advisory_xact_lock devuelve void y Prisma no lo deserializa.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clave}, 0))`;
}

/**
 * Igual que `bloquearClave` pero en modo COMPARTIDO (`pg_advisory_xact_lock_shared`):
 * varias transacciones pueden tener la misma clave a la vez, pero ninguna toma el
 * modo exclusivo (`bloquearClave`) mientras haya compartidos, ni al revés.
 *
 * Se usa para las claves de autorización (`auth-usuario`, `auth-rol`): las
 * escrituras financieras no se esperan entre sí, y una revocación (exclusiva)
 * espera a las que están en curso y frena a las nuevas.
 */
export async function bloquearClaveCompartida(
  tx: Prisma.TransactionClient,
  clave: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${clave}, 0))`;
}

/**
 * Limita la espera de locks de la transacción en curso (`SET LOCAL lock_timeout`).
 * Toda transacción de caja lo llama ANTES de su primer lock: si otra operación
 * tiene la caja más de 5 s, Postgres corta con `55P03` y `handleError` responde
 * 409. Es menor que el timeout de hasta 30 s de las transacciones financieras.
 *
 * `SET LOCAL` dura hasta el commit/rollback, así que no pisa otras conexiones.
 * Sin parámetros: el valor es una constante, no entra nada del usuario.
 */
export async function configurarTimeoutLocks(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
}
