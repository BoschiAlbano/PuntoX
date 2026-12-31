/**
 * GET: los pedidos que tomó el preventista, con sus autoventas, en los últimos 30 días. POST: envía uno; con
 * `?validar=true` devuelve precios, disponible, mínimo y motivos sin guardar (SPEC-CALLE-002 D7).
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle, VER_LO_QUE_VENDO } from "@/lib/calle/contexto";
import { enviarPedidoCalle, misPedidos, validarPedidoCalle } from "@/lib/calle/pedido";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import {
  misPedidosSchema,
  pedidoCalleSchema,
  validarQuerySchema,
} from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, VER_LO_QUE_VENDO);
    const filtros = misPedidosSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { total, filas } = await misPedidos(ctx, filtros);
    return NextResponse.json(createPaginationResponse(filas, total, filtros));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    const { validar } = validarQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const input = pedidoCalleSchema.parse(await req.json().catch(() => null));
    if (validar) return NextResponse.json(await validarPedidoCalle(ctx, input));
    const pedido = await enviarPedidoCalle(ctx, input);
    return NextResponse.json(pedido, { status: pedido.repetida ? 200 : 201 });
  } catch (error) {
    return handleError(error);
  }
}
