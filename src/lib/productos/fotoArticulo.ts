/**
 * Sube la foto de un artículo al bucket `articulos`, ya convertida a WebP.
 *
 * Va ANTES de la transacción: subir un archivo puede tardar más que lo que ella espera. Nunca
 * lanza: si algo falla, el artículo se guarda igual y la respuesta lleva `avisoFoto`, para que la
 * pantalla lo diga en lugar de mostrar solo "Éxito".
 */
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";

export const AVISO_FOTO_NO_GUARDADA =
  "La foto no se pudo guardar. Editá el producto para volver a cargarla.";

export type ResultadoFoto =
  /** No vino una foto nueva (vacía, o la URL de la que ya tenía). */
  | { estado: "SIN_CAMBIOS" }
  | { estado: "GUARDADA"; url: string; buffer: Buffer }
  | { estado: "FALLO"; aviso: string };

export async function subirFotoArticulo(
  tenantId: number | bigint,
  foto: unknown,
): Promise<ResultadoFoto> {
  if (typeof foto !== "string" || !foto || foto.startsWith("http")) return { estado: "SIN_CAMBIOS" };
  try {
    const base64 = foto.includes("base64,") ? foto.split("base64,")[1] : foto;
    const imagen = await optimizeImageToWebp(Buffer.from(base64, "base64"));
    const bucket = getSupabaseServiceClient().storage.from("articulos");
    const archivo = `${tenantId}/art-${Date.now()}.${imagen.extension}`;
    const { error } = await bucket.upload(archivo, imagen.buffer, {
      contentType: imagen.contentType,
      upsert: true,
    });
    if (error) throw error;
    return { estado: "GUARDADA", url: bucket.getPublicUrl(archivo).data.publicUrl, buffer: imagen.buffer };
  } catch (error) {
    console.error("[productos] No se pudo guardar la foto del artículo", error);
    return { estado: "FALLO", aviso: AVISO_FOTO_NO_GUARDADA };
  }
}
