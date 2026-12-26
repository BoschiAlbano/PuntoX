import prisma from "@/DB/prisma";
import { variantesCodigo } from "@/lib/articulosBase/codigo";

/** Solo entradas con foto y no ocultas (SPEC-ART-001 §5.2). */
const CON_FOTO_VISIBLE = {
  ImageUrl: { not: null },
  Estado: { not: "OCULTO" },
} as const;

/** Busca el código en todas sus formas (12, 13 o 14 dígitos), con preferencia por la única. */
export async function buscarCacheExacto(codigoBarra: string) {
  const formas = variantesCodigo(codigoBarra);
  if (formas.length === 0) return null;
  const entradas = await prisma.articuloBase.findMany({
    where: { CodigoBarra: { in: formas }, ...CON_FOTO_VISIBLE },
  });
  return entradas.find((e) => e.CodigoBarra === formas[0]) ?? entradas[0] ?? null;
}

export async function buscarCacheTexto(texto: string, limit = 4) {
  if (!texto) return [];
  return prisma.articuloBase.findMany({
    where: { Descripcion: { contains: texto, mode: "insensitive" }, ...CON_FOTO_VISIBLE },
    take: limit,
    orderBy: { FechaCreacion: "desc" },
  });
}

export async function descargarImagenComoBuffer(
  url: string,
  timeoutMs = 8000,
): Promise<Buffer | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
