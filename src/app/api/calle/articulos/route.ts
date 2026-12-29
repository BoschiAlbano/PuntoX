/**
 * GET `?clienteId=&q=`: artículos con el precio de ese cliente y el disponible, sin el costo; con
 * `&repetir=true`, los de su último pedido facturado (SPEC-CALLE-002 D7, D8).
 */
import { NextRequest, NextResponse } from "next/server";
import { buscarArticulos } from "@/lib/calle/articulos";
import { contextoCalle } from "@/lib/calle/contexto";
import { repetirUltimoPedido } from "@/lib/calle/repetir";
import { handleError } from "@/lib/errors/handler";
import { articulosCalleSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:get");
    const { clienteId, q, repetir } = articulosCalleSchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    return NextResponse.json(
      repetir
        ? await repetirUltimoPedido(ctx, clienteId)
        : await buscarArticulos(ctx, clienteId, q ?? ""),
    );
  } catch (error) {
    return handleError(error);
  }
}
