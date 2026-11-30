/**
 * Códigos únicos de un artículo dentro del comercio. La regla vale entre
 * artículos ACTIVOS (los combos son artículos): uno desactivado libera sus
 * códigos, y para reactivarlo tienen que seguir libres.
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";

interface Codigos {
  /** Código interno. Si es undefined no se verifica. */
  codigo?: number;
  /** Código de barras. Si es undefined no se verifica. */
  codigoBarra?: string;
}

/**
 * Tira 409 si otro artículo activo del comercio ya usa alguno de los códigos.
 * `excluirId`: el propio artículo, al editarlo o reactivarlo.
 */
export async function assertCodigosLibres(
  tenantId: bigint,
  { codigo, codigoBarra }: Codigos,
  excluirId?: bigint,
): Promise<void> {
  const base = {
    TenantId: tenantId,
    EstaEliminado: false,
    ...(excluirId !== undefined && { Id: { not: excluirId } }),
  };

  if (codigo !== undefined) {
    const otro = await prisma.articulo.findFirst({
      where: { ...base, Codigo: codigo },
      select: { Descripcion: true },
    });
    if (otro) {
      throw createError.conflict(
        `El código ${codigo} ya está en uso por "${otro.Descripcion}"`,
        { field: "Codigo" },
      );
    }
  }

  if (codigoBarra !== undefined) {
    const otro = await prisma.articulo.findFirst({
      where: { ...base, CodigoBarra: codigoBarra },
      select: { Descripcion: true },
    });
    if (otro) {
      throw createError.conflict(
        `El código de barras ${codigoBarra} ya está en uso por "${otro.Descripcion}"`,
        { field: "CodigoBarra" },
      );
    }
  }
}
