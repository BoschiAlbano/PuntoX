/** GET: los conceptos de gasto. POST: un gasto a rendir, con la foto del ticket (SPEC-CALLE-003 D9). */
import { NextRequest, NextResponse } from "next/server";
import { TRABAJAR_EN_LA_CALLE, contextoCalle } from "@/lib/calle/contexto";
import { leerCuerpo } from "@/lib/calle/cuerpo";
import { conceptosDeGasto, registrarGastoCalle } from "@/lib/calle/gasto";
import { handleError } from "@/lib/errors/handler";
import { gastoCalleSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, TRABAJAR_EN_LA_CALLE);
    return NextResponse.json({ data: await conceptosDeGasto(ctx) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, TRABAJAR_EN_LA_CALLE);
    const { datos, foto } = await leerCuerpo(req);
    return NextResponse.json(await registrarGastoCalle(ctx, gastoCalleSchema.parse(datos), foto));
  } catch (error) {
    return handleError(error);
  }
}
