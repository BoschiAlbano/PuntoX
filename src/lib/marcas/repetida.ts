/**
 * Marcas sin nombres repetidos dentro del comercio (sin distinguir
 * mayúsculas, acentos ni espacios).
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { normalizarTexto } from "@/lib/utils/normalizarTexto";

/**
 * Falla con 409 si otra marca activa ya usa ese nombre. Con
 * `avisarInactivas` (alta de una marca nueva) también falla si la usa una
 * desactivada, y sugiere reactivarla en lugar de crear otra.
 */
export async function assertMarcaNoRepetida(
  tenantId: bigint,
  descripcion: string,
  {
    excluirId,
    avisarInactivas = false,
  }: { excluirId?: bigint; avisarInactivas?: boolean } = {},
): Promise<void> {
  const otras = await prisma.marca.findMany({
    where: {
      TenantId: tenantId,
      ...(avisarInactivas ? {} : { EstaEliminado: false }),
      ...(excluirId !== undefined && { Id: { not: excluirId } }),
    },
    select: { Descripcion: true, EstaEliminado: true },
  });
  const nombre = normalizarTexto(descripcion);
  const iguales = otras.filter(
    (m) => normalizarTexto(m.Descripcion) === nombre,
  );
  const activa = iguales.find((m) => !m.EstaEliminado);
  if (activa) {
    throw createError.conflict(`Ya existe la marca "${activa.Descripcion}"`, {
      field: "Descripcion",
    });
  }
  if (iguales.length) {
    throw createError.conflict(
      `La marca "${iguales[0].Descripcion}" está desactivada: reactivala desde "Mostrar inactivos".`,
      { field: "Descripcion" },
    );
  }
}
