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
