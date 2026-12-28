/**
 * Módulo opcional de preventa, lado servidor (SPEC-CALLE-001 D1, R1).
 *
 * Lee la base en cada pedido, sin caché: apagarlo rige en el momento. No es un permiso, así
 * que vale también para el administrador y el superadmin.
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";

export const MENSAJE_PREVENTA_APAGADA =
  "El módulo de preventa está apagado. El administrador lo prende en Perfil comercial";

export async function moduloPreventaActivo(tenantId: number | bigint): Promise<boolean> {
  const perfil = await prisma.perfilProveedor.findUnique({
    where: { TenantId: BigInt(tenantId) },
    select: { ModuloPreventaActivo: true },
  });
  return perfil?.ModuloPreventaActivo === true;
}

/** 403 si el comercio no tiene la preventa prendida. Va en todas las rutas de preventa y de calle. */
export async function exigirModuloPreventa(tenantId: number | bigint): Promise<void> {
  if (!(await moduloPreventaActivo(tenantId))) throw createError.forbidden(MENSAJE_PREVENTA_APAGADA);
}
