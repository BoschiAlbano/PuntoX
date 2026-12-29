/**
 * POST: registra o actualiza la visita de hoy (SPEC-CALLE-002 D5, D6). Acepta JSON, o multipart
 * con `datos` (el mismo JSON) y `foto`.
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { leerCuerpo } from "@/lib/calle/cuerpo";
import { registrarVisita } from "@/lib/calle/visita";
import { handleError } from "@/lib/errors/handler";
import { registrarVisitaSchema } from "@/lib/validations/calle.schema";

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    const { datos, foto } = await leerCuerpo(req);
    return NextResponse.json(await registrarVisita(ctx, registrarVisitaSchema.parse(datos), foto));
  } catch (error) {
    return handleError(error);
  }
}
