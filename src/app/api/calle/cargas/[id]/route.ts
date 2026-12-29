/** GET: la hoja de una carga suya. PATCH `{ accion: "SALIR" }`: salió (SPEC-CALLE-003 D5). */
import { NextRequest, NextResponse } from "next/server";
import { miCarga, salirConMiCarga } from "@/lib/calle/cargas";
import { contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";
import { idCalleSchema, salirSchema } from "@/lib/validations/calle.schema";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_reparto:get");
    return NextResponse.json(await miCarga(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_reparto:set");
    salirSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await salirConMiCarga(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}
