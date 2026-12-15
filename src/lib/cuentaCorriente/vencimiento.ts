// Vencimiento de la parte en cuenta corriente de un comprobante (SPEC-CTA-001, D9 y R13).
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { fechaStringADb } from "@/lib/utils/rangoFechas";

export interface FijarVencimientoPagoArgs {
  tenantId: bigint;
  comprobanteId: bigint;
  /** Día del vencimiento, "AAAA-MM-DD". */
  fecha: string;
}

/**
 * Pone el vencimiento a un comprobante que todavía no lo tiene.
 *
 * Es idempotente (R13): si ya tiene uno, no hace nada; nunca cambia un vencimiento puesto.
 * Filtra por comercio: un comprobante de otro comercio tampoco se toca.
 */
export async function fijarVencimientoPago(
  tx: Pick<Prisma.TransactionClient, "comprobante">,
  { tenantId, comprobanteId, fecha }: FijarVencimientoPagoArgs,
): Promise<void> {
  let fechaDb: Date;
  try {
    fechaDb = fechaStringADb(fecha);
  } catch {
    throw createError.validation("La fecha de vencimiento no es válida (se espera AAAA-MM-DD)");
  }

  await tx.comprobante.updateMany({
    where: { Id: comprobanteId, TenantId: tenantId, FechaVencimientoPago: null },
    data: { FechaVencimientoPago: fechaDb },
  });
}
