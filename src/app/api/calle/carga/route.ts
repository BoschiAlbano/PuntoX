/** GET "Mi carga": lo que salió, lo entregado y lo que le queda (SPEC-CALLE-002 D16). */
import { NextRequest, NextResponse } from "next/server";
import { miCarga } from "@/lib/calle/cargaPreventista";
import { contextoCalle, VER_LO_QUE_VENDO } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await miCarga(await contextoCalle(req, VER_LO_QUE_VENDO)));
  } catch (error) {
    return handleError(error);
  }
}
