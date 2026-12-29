/**
 * Foto de una visita (SPEC-CALLE-002 D5). El espacio `visitas` es privado: se ve solo con un link
 * que vence, y siempre desde el mismo comercio.
 */
import { randomUUID } from "node:crypto";
import { createError } from "@/lib/errors/types";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";

const TIPOS = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
/** Vercel corta los pedidos de más de 4,5 MB; el teléfono la achica antes de mandarla. */
const MAX_BYTES = 4 * 1024 * 1024;
/** Cuánto dura el link de una foto. */
const SEGUNDOS_DEL_LINK = 10 * 60;

const bucket = () => getSupabaseServiceClient().storage.from("visitas");

/** Controla que sea una imagen de verdad, la convierte y la sube. Devuelve su ruta. */
export async function subirFotoVisita(tenantId: bigint, foto: File): Promise<string> {
  if (foto.size === 0 || !TIPOS.includes(foto.type.toLowerCase())) {
    throw createError.validation("La foto tiene que ser PNG, JPG o WebP");
  }
  if (foto.size > MAX_BYTES) throw createError.validation("La foto no puede superar los 4 MB");
  const original = Buffer.from(await foto.arrayBuffer());
  // Al convertirla se pierden los datos ocultos de la foto (lugar, teléfono)
  const { buffer } = await optimizeImageToWebp(original).catch(() => {
    throw createError.validation("No se pudo leer la foto. Probá con otra");
  });
  const path = `${tenantId}/${randomUUID()}.webp`;
  const { error } = await bucket().upload(path, buffer, { contentType: "image/webp" });
  if (error) {
    console.error("[calle] No se pudo subir la foto de una visita", error);
    throw createError.internal("No se pudo subir la foto. Probá de nuevo o guardá sin foto");
  }
  return path;
}

/** Nunca lanza: si falla queda un archivo suelto, sin efecto para nadie. */
export async function borrarFotoVisita(path: string): Promise<void> {
  try {
    const { error } = await bucket().remove([path]);
    if (error) throw error;
  } catch (error) {
    console.error("[calle] No se pudo borrar la foto de una visita", error);
  }
}

/**
 * Links que vencen, por ruta. Las rutas que no son de la carpeta del comercio se ignoran; si el
 * almacenamiento falla, el listado sale igual sin fotos.
 */
export async function linksDeFotos(tenantId: bigint, paths: string[]): Promise<Map<string, string>> {
  const propias = paths.filter((p) => p.startsWith(`${tenantId}/`));
  if (propias.length === 0) return new Map();
  try {
    const { data, error } = await bucket().createSignedUrls(propias, SEGUNDOS_DEL_LINK);
    if (error) throw error;
    return new Map(data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])));
  } catch (error) {
    console.error("[calle] No se pudieron firmar las fotos de las visitas", error);
    return new Map();
  }
}
