/**
 * Nombre de sucursal repetido dentro del comercio. El índice único
 * (TenantId, Nombre) incluye las sucursales inactivas y las eliminadas, así
 * que se busca entre todas para dar un aviso claro en lugar del error de la
 * base.
 */
import prisma from "@/DB/prisma";

export async function avisoNombreDuplicado(
  tenantId: bigint,
  nombre: string,
  excluirId?: bigint,
): Promise<string | null> {
  const otra = await prisma.sucursal.findFirst({
    where: {
      TenantId: tenantId,
      Nombre: { equals: nombre.trim(), mode: "insensitive" },
      ...(excluirId !== undefined && { Id: { not: excluirId } }),
    },
    select: { EstaActiva: true, EstaEliminado: true },
  });
  if (!otra) return null;
  if (otra.EstaEliminado) {
    return "Ese nombre ya lo usó una sucursal eliminada: elegí otro.";
  }
  if (!otra.EstaActiva) {
    return 'Ya existe una sucursal inactiva con ese nombre: reactivala desde "Mostrar inactivos".';
  }
  return "Ya existe una sucursal con ese nombre";
}
