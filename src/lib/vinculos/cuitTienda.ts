/**
 * CUIT y nombre de la tienda para vincularse con un proveedor (SPEC-PROV-003, D14).
 *
 * Todo se lee de la última `Configuracion` no eliminada del comercio de la
 * sesión (no es única por comercio).
 */
import { createError } from "@/lib/errors/types";
import type { Prisma } from "../../../prisma/generated/prisma";
import { cuitValido, normalizarCuit } from "./invitacion";

/** Cliente de Prisma o de una transacción, solo lo que usan estos lectores. */
type DbConfiguracion = Pick<Prisma.TransactionClient, "configuracion">;

/** Texto del 400 cuando la tienda no cargó un CUIT válido (D14). */
export const MENSAJE_TIENDA_SIN_CUIT =
  "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores";

/**
 * Devuelve el CUIT normalizado (solo dígitos) de la tienda, o lanza un 400 si
 * todavía no cargó uno válido (D14). `00000000000` cuenta como sin CUIT.
 */
export async function assertTiendaConCuit(
  db: DbConfiguracion,
  tiendaTenantId: bigint | number,
): Promise<string> {
  const config = await db.configuracion.findFirst({
    where: { TenantId: BigInt(tiendaTenantId), EstaEliminado: false },
    orderBy: { Id: "desc" },
    select: { Cuit: true },
  });
  if (!config || !cuitValido(config.Cuit)) {
    throw createError.validation(MENSAJE_TIENDA_SIN_CUIT);
  }
  return normalizarCuit(config.Cuit);
}

/**
 * Nombre con el que se avisa al otro comercio: nombre de fantasía o, si no hay,
 * razón social. `"Una tienda"` si todavía no tiene `Configuracion`.
 */
export async function nombreDeComercio(
  db: DbConfiguracion,
  tenantId: bigint | number,
): Promise<string> {
  const config = await db.configuracion.findFirst({
    where: { TenantId: BigInt(tenantId), EstaEliminado: false },
    orderBy: { Id: "desc" },
    select: { RazonSocial: true, NombreFantasia: true },
  });
  return config?.NombreFantasia?.trim() || config?.RazonSocial?.trim() || "Una tienda";
}

/**
 * CUIT de un comercio (la última `Configuracion` no eliminada), tal cual está
 * guardado, o `null`. Sirve para sugerir proveedores locales con el mismo CUIT:
 * nunca se devuelve en una respuesta.
 */
export async function cuitDeComercio(
  db: DbConfiguracion,
  tenantId: bigint | number,
): Promise<string | null> {
  const config = await db.configuracion.findFirst({
    where: { TenantId: BigInt(tenantId), EstaEliminado: false },
    orderBy: { Id: "desc" },
    select: { Cuit: true },
  });
  return config?.Cuit ?? null;
}
