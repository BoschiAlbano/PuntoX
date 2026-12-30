import type { NextRequest } from "next/server";

/** Lee JSON, o multipart con `datos` (el mismo JSON) y `foto`. */
export async function leerCuerpo(req: NextRequest): Promise<{ datos: unknown; foto: File | null }> {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return { datos: await req.json().catch(() => null), foto: null };
  }
  const form = await req.formData().catch(() => null);
  const foto = form?.get("foto");
  let datos: unknown = null;
  try {
    datos = JSON.parse(String(form?.get("datos")));
  } catch {
    // Queda en null: lo rechaza el esquema
  }
  return { datos, foto: foto instanceof File ? foto : null };
}
