/** Imagen de un comunicado (SPEC-PROV-012: D5, PD12): bucket público, una carpeta por proveedor. */
import { randomUUID } from "node:crypto";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";

export const BUCKET_COMUNICADOS = "comunicados";

const bucket = () => getSupabaseServiceClient().storage.from(BUCKET_COMUNICADOS);

export function urlImagenComunicado(path: string): string {
  return bucket().getPublicUrl(path).data.publicUrl;
}

/** `true` si la ruta es un archivo de la carpeta del proveedor: "{tenantId}/archivo.webp". */
export function esImagenDelProveedor(path: string, tenantId: bigint): boolean {
  const [carpeta, archivo, ...resto] = path.split("/");
  return carpeta === String(tenantId) && resto.length === 0 && /^[\w-]+\.webp$/.test(archivo ?? "");
}

export async function subirImagenComunicado(
  tenantId: bigint,
  webp: Buffer
): Promise<{ path: string; url: string }> {
  const path = `${tenantId}/${Date.now()}-${randomUUID()}.webp`;
  const { error } = await bucket().upload(path, webp, { contentType: "image/webp" });
  if (error) throw error;
  return { path, url: urlImagenComunicado(path) };
}

/** Nunca lanza: si falla queda un archivo suelto, sin efecto para nadie. */
export async function borrarImagenComunicado(path: string): Promise<void> {
  try {
    const { error } = await bucket().remove([path]);
    if (error) throw error;
  } catch (error) {
    console.error("[comunicados] No se pudo borrar una imagen", error);
  }
}
