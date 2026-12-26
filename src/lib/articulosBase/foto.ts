/** Fotos de la base común: archivos del bucket público propio, no el de ningún comercio. */
import { randomUUID } from "node:crypto";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";

export const BUCKET_BASE = "articulos-cache";

const bucket = () => getSupabaseServiceClient().storage.from(BUCKET_BASE);

/** El nombre es único por subida: con el mismo, el navegador seguiría mostrando la foto vieja. */
export async function subirFotoBase(codigo: string, webp: Buffer): Promise<string> {
  const archivo = `${codigo.replace(/[^a-zA-Z0-9_-]/g, "_")}-${Date.now()}-${randomUUID().slice(0, 8)}.webp`;
  const { error } = await bucket().upload(archivo, webp, { contentType: "image/webp" });
  if (error) throw error;
  return bucket().getPublicUrl(archivo).data.publicUrl;
}

/** Nunca lanza: si falla queda un archivo suelto, sin efecto para nadie. */
export async function borrarFotoBase(url: string | null | undefined): Promise<void> {
  const archivo = url?.split(`/${BUCKET_BASE}/`)[1];
  if (!archivo) return;
  try {
    const { error } = await bucket().remove([archivo]);
    if (error) throw error;
  } catch (error) {
    console.error("[articulos-base] No se pudo borrar una foto", error);
  }
}
