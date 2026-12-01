/**
 * Filtro de sucursal de Analíticas (`?sucursal=<Id>`). Sin el parámetro (o
 * con "todas") se analiza todo el comercio.
 *
 * Es independiente de la sucursal activa del header (`x-sucursal-id`): un
 * administrador puede analizar cualquier sucursal del comercio aunque no esté
 * asignado a ella; un empleado, solo las que tiene asignadas.
 */
import type { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import type { AuthContext } from "@/lib/auth/getAuthUser";

export async function sucursalDeAnaliticas(
  req: NextRequest,
  ctx: Pick<AuthContext, "tenantId" | "usuarioId" | "isAdministrador" | "isSuperAdmin">,
): Promise<bigint | undefined> {
  const valor = req.nextUrl.searchParams.get("sucursal");
  if (!valor || valor === "todas") return undefined;
  if (!/^\d+$/.test(valor)) throw createError.validation("Sucursal inválida");

  const sucursalId = BigInt(valor);
  const tenantId = BigInt(ctx.tenantId);
  const sucursal = await prisma.sucursal.findFirst({
    where: { Id: sucursalId, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true },
  });
  if (!sucursal) throw createError.notFound("Sucursal no encontrada");

  if (!ctx.isAdministrador && !ctx.isSuperAdmin) {
    const asignada = await prisma.usuarioSucursal.findFirst({
      where: {
        UsuarioId: BigInt(ctx.usuarioId),
        SucursalId: sucursalId,
        TenantId: tenantId,
      },
      select: { SucursalId: true },
    });
    if (!asignada) {
      throw createError.forbidden("No tenés acceso a esa sucursal");
    }
  }
  return sucursalId;
}
