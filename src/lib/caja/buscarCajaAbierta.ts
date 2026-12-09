import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

export interface BuscarCajaAbiertaParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  /** Sucursal de la operación. */
  sucursalId: bigint;
}

/** Cliente de Prisma o transacción: solo hace falta el modelo `caja`. */
type ClienteCaja = Pick<Prisma.TransactionClient, "caja">;

/** Filtro de una caja abierta del usuario en el comercio. */
function filtroCajaAbierta(tenantId: bigint | number, usuarioId: bigint) {
  return {
    TenantId: BigInt(tenantId),
    UsuarioAperturaId: usuarioId,
    FechaCierre: null,
    UsuarioCierreId: null,
    EstaEliminado: false,
  };
}

/**
 * Busca la caja abierta del usuario en la sucursal de la operación (D8).
 * - La encuentra: la devuelve.
 * - No hay en la sucursal pero tiene una abierta en otra: lanza un error de
 *   validación que dice en cuál.
 * - No tiene ninguna: devuelve `null` (cada ruta responde su mensaje).
 *
 * Es el único lugar que decide qué caja usa una operación: cuando llegue la
 * caja compartida, solo cambia esta función.
 */
export async function buscarCajaAbierta(
  { tenantId, usuarioId, sucursalId }: BuscarCajaAbiertaParams,
  db: ClienteCaja = prisma,
) {
  const filtro = filtroCajaAbierta(tenantId, usuarioId);

  const caja = await db.caja.findFirst({
    where: { ...filtro, SucursalId: sucursalId },
  });
  if (caja) return caja;

  const enOtraSucursal = await db.caja.findFirst({
    where: { ...filtro, SucursalId: { not: sucursalId } },
    include: { Sucursal: { select: { Nombre: true } } },
  });
  if (enOtraSucursal) {
    const nombre = enOtraSucursal.Sucursal?.Nombre ?? "otra sucursal";
    throw createError.validation(
      `Tu caja está abierta en ${nombre}: cambiá a esa sucursal`,
    );
  }

  return null;
}
