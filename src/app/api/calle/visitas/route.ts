/**
 * POST: registra o actualiza la visita de hoy (SPEC-CALLE-002 D5, D6). Acepta JSON, o multipart
 * con `datos` (el mismo JSON) y `foto`.
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { registrarVisita } from "@/lib/calle/visita";
import { handleError } from "@/lib/errors/handler";
import { registrarVisitaSchema } from "@/lib/validations/calle.schema";

async function leerCuerpo(req: NextRequest): Promise<{ datos: unknown; foto: File | null }> {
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

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    const { datos, foto } = await leerCuerpo(req);
    return NextResponse.json(await registrarVisita(ctx, registrarVisitaSchema.parse(datos), foto));
  } catch (error) {
    return handleError(error);
  }
}
