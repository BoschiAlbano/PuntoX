/** GET: lo que tiene para rendir. PATCH `{ accion: "RENDIR", efectivoContado }` (SPEC-CALLE-003 D11). */
import { NextRequest, NextResponse } from "next/server";
import { TRABAJAR_EN_LA_CALLE, contextoCalle } from "@/lib/calle/contexto";
import { miRendicion, rendir } from "@/lib/calle/rendicion";
import { handleError } from "@/lib/errors/handler";
import { rendirSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await miRendicion(await contextoCalle(req, TRABAJAR_EN_LA_CALLE)));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, TRABAJAR_EN_LA_CALLE);
    const { efectivoContado } = rendirSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await rendir(ctx, efectivoContado));
  } catch (error) {
    return handleError(error);
  }
}
