/**
 * PUT `{ latitud, longitud, precision?, reemplazar? }`: guarda dónde queda el cliente
 * (SPEC-CALLE-002 D4). Si ya tenía una y no llega `reemplazar`, 409.
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { guardarUbicacion } from "@/lib/calle/visita";
import { handleError } from "@/lib/errors/handler";
import { guardarUbicacionSchema, idCalleSchema } from "@/lib/validations/calle.schema";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    const id = idCalleSchema.parse((await params).id);
    const input = guardarUbicacionSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await guardarUbicacion(ctx, id, input));
  } catch (error) {
    return handleError(error);
  }
}
