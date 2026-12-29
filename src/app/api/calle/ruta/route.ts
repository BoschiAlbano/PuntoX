/** GET: la ruta de hoy del preventista de la sesión, con estados y avance (SPEC-CALLE-002 D2). */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { rutaDeHoy } from "@/lib/calle/ruta";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:get");
    return NextResponse.json(await rutaDeHoy(ctx));
  } catch (error) {
    return handleError(error);
  }
}
