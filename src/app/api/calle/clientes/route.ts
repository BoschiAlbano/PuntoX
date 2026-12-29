/** GET `?q=&page=&limit=`: busca en toda la cartera del preventista (SPEC-CALLE-002 D2, D3). */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { buscarEnMiCartera } from "@/lib/calle/ruta";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { buscarClientesSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:get");
    const filtros = buscarClientesSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { total, filas } = await buscarEnMiCartera(ctx, filtros);
    return NextResponse.json(createPaginationResponse(filas, total, filtros));
  } catch (error) {
    return handleError(error);
  }
}
