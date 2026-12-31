/**
 * Clientes para la autoventa (SPEC-CALLE-004 D4, D5). GET `?q=&page=&limit=`: todos los activos del
 * comercio, con su deuda y cómo se les puede vender. POST: alta rápida; 409 si ya existe.
 */
import { NextRequest, NextResponse } from "next/server";
import { buscarClientesAutoventa } from "@/lib/calle/autoventa";
import { contextoCalle } from "@/lib/calle/contexto";
import { altaRapida } from "@/lib/clientes/altaRapida";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { altaRapidaSchema, buscarClientesSchema } from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_autoventa:get");
    const filtros = buscarClientesSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { total, filas } = await buscarClientesAutoventa(ctx, filtros);
    return NextResponse.json(createPaginationResponse(filas, total, filtros));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_autoventa:set");
    const cliente = await altaRapida(ctx, altaRapidaSchema.parse(await req.json().catch(() => null)));
    return NextResponse.json(cliente, { status: cliente.repetida ? 200 : 201 });
  } catch (error) {
    return handleError(error);
  }
}
