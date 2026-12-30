/** GET "Mi carga": lo que salió, lo entregado y lo que le queda (SPEC-CALLE-002 D16). */
import { NextRequest, NextResponse } from "next/server";
import { miCarga } from "@/lib/calle/cargaPreventista";
import { contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await miCarga(await contextoCalle(req, "calle_preventa:get")));
  } catch (error) {
    return handleError(error);
  }
}
