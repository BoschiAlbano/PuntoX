/**
 * Quién es el usuario de la sesión en la tienda (SPEC-PROV-009, T08): empleado y sucursal activa.
 * Los permisos (D14: `marketplace:set` + `compras:set`) los pide cada ruta con `getAuthContext`.
 * El comercio sale siempre de la sesión, nunca del body (R4).
 */
import prisma from "@/DB/prisma";
import type { AuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";

/** Contexto de una ruta de la tienda: la sesión más el empleado y la sucursal activa. */
export interface SesionRecepcion {
  tenantId: number;
  usuarioId: number;
  /** Sucursal activa (header `x-sucursal-id`); sin header, la por defecto del usuario. */
  sucursalId: bigint | null;
  /** Empleado del usuario; `null` si no tiene. */
  empleadoId: bigint | null;
}

/**
 * Empleado y sucursal activa del usuario de la sesión. Con `exigirEmpleado` (todo lo que crea
 * comprobantes), un usuario sin empleado es un 400.
 */
export async function actorDeLaSesion(
  ctx: Pick<AuthContext, "tenantId" | "usuarioId" | "sucursalId">,
  opciones: { exigirEmpleado?: boolean } = {},
): Promise<SesionRecepcion> {
  const usuario = await prisma.usuario.findFirst({
    where: { Id: BigInt(ctx.usuarioId), TenantId: BigInt(ctx.tenantId), EstaEliminado: false },
    select: {
      EmpleadoId: true,
      Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
    },
  });
  if (!usuario) throw createError.notFound("Usuario no encontrado");
  if (opciones.exigirEmpleado && usuario.EmpleadoId === null) {
    throw createError.validation("Tu usuario no tiene un empleado asociado");
  }
  const sucursalId = ctx.sucursalId ? BigInt(ctx.sucursalId) : (usuario.Sucursales[0]?.SucursalId ?? null);
  return {
    tenantId: ctx.tenantId,
    usuarioId: ctx.usuarioId,
    sucursalId,
    empleadoId: usuario.EmpleadoId,
  };
}

/** La sucursal activa o un 400: la recepción y el pago dependen de ella (R7, `CAJA-3`). */
export function exigirSucursal(sucursalId: bigint | null): bigint {
  if (sucursalId === null) throw createError.validation("Elegí una sucursal para continuar");
  return sucursalId;
}
