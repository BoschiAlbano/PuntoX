/** GET: ficha de un cliente de mi cartera; de otro preventista, 404 (SPEC-CALLE-002 D4, R1). */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { leerFicha } from "@/lib/calle/ficha";
import { handleError } from "@/lib/errors/handler";
import { idCalleSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:get");
    return NextResponse.json(await leerFicha(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}
