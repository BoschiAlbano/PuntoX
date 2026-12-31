/** POST: el link para compartir un recibo que cobró esta persona (SPEC-CALLE-003 D8). */
import { NextRequest, NextResponse } from "next/server";
import { enlaceDeMiRecibo } from "@/lib/calle/cobro";
import { TRABAJAR_EN_LA_CALLE, contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";
import { idCalleSchema } from "@/lib/validations/calle.schema";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, TRABAJAR_EN_LA_CALLE);
    return NextResponse.json(await enlaceDeMiRecibo(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}
