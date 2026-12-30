/** GET: las cargas del repartidor (SPEC-CALLE-003 D5, R5). */
import { NextRequest, NextResponse } from "next/server";
import { misCargas } from "@/lib/calle/cargas";
import { contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_reparto:get");
    return NextResponse.json({ data: await misCargas(ctx) });
  } catch (error) {
    return handleError(error);
  }
}
