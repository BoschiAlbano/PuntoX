/** POST `{ papel }`: el link del remito de entrega o de la factura de un pedido entregado (SPEC-CALLE-002 D14, D15). */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle, VENDER_EN_LA_CALLE } from "@/lib/calle/contexto";
import { enlaceDeEntrega } from "@/lib/calle/entrega";
import { handleError } from "@/lib/errors/handler";
import { enlaceEntregaSchema, idCalleSchema } from "@/lib/validations/calle.schema";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, VENDER_EN_LA_CALLE);
    const id = idCalleSchema.parse((await params).id);
    const { papel } = enlaceEntregaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await enlaceDeEntrega(ctx, id, papel));
  } catch (error) {
    return handleError(error);
  }
}
