/**
 * Sube la imagen de un comunicado (SPEC-PROV-012: D5, PD12). Multipart con el campo `imagen`.
 * Responde `{ path, url }`: el `path` se manda después en el borrador.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { subirImagenComunicado } from "@/lib/comunicados/imagen";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { optimizeImageToWebp } from "@/lib/utils/imageOptimizer";

const TIPOS = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
/** Vercel corta los pedidos de más de 4,5 MB. */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const imagen = (await req.formData().catch(() => null))?.get("imagen");
    if (!(imagen instanceof File) || imagen.size === 0) {
      throw createError.validation("Elegí una imagen");
    }
    if (!TIPOS.includes(imagen.type.toLowerCase())) {
      throw createError.validation("La imagen tiene que ser PNG, JPG o WebP");
    }
    if (imagen.size > MAX_BYTES) throw createError.validation("La imagen no puede superar los 4 MB");

    const original = Buffer.from(await imagen.arrayBuffer());
    const { buffer } = await optimizeImageToWebp(original).catch(() => {
      throw createError.validation("No se pudo leer la imagen. Probá con otra");
    });
    const subida = await subirImagenComunicado(BigInt(tenantId), buffer).catch((error) => {
      console.error("[comunicados] No se pudo subir una imagen", error);
      throw createError.internal("No se pudo subir la imagen. Probá de nuevo");
    });
    return NextResponse.json(subida, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
