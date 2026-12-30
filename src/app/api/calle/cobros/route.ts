/** GET `?clienteId=`: lo que debe, para cobrarle. POST: un cobro a rendir (SPEC-CALLE-003 D7, D17). */
import { NextRequest, NextResponse } from "next/server";
import { cobrarDeuda, cuentaParaCobrar } from "@/lib/calle/cobro";
import { COBRAR_EN_LA_CALLE, contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";
import { clienteQuerySchema, cobroCalleSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, COBRAR_EN_LA_CALLE);
    const { clienteId } = clienteQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    return NextResponse.json(await cuentaParaCobrar(ctx, clienteId));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, COBRAR_EN_LA_CALLE);
    const input = cobroCalleSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await cobrarDeuda(ctx, input));
  } catch (error) {
    return handleError(error);
  }
}
