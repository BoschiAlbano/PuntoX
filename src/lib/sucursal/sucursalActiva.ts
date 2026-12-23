import { createError } from "@/lib/errors/types";

/** Exige una sucursal activa (el header `x-sucursal-id`; sin él, `getAuthContext` devuelve 0). */
export function exigirSucursalActiva(sucursalId: number): void {
  if (!sucursalId) throw createError.validation("Elegí una sucursal para continuar");
}
