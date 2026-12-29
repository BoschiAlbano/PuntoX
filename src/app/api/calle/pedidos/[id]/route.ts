/**
 * GET: un pedido que tomó o de un cliente de su cartera. PATCH `{ accion: "AGREGAR" }`: suma
 * artículos a uno sin facturar; con `?validar=true`, sin guardar (SPEC-CALLE-002 D12).
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { agregarAPedidoCalle, leerPedidoCalle, validarAgregadoCalle } from "@/lib/calle/pedido";
import { handleError } from "@/lib/errors/handler";
import {
  agregarAPedidoSchema,
  idCalleSchema,
  validarQuerySchema,
} from "@/lib/validations/calle.schema";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:get");
    return NextResponse.json(await leerPedidoCalle(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_preventa:set");
    const id = idCalleSchema.parse((await params).id);
    const { validar } = validarQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const input = agregarAPedidoSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      validar ? await validarAgregadoCalle(ctx, id, input) : await agregarAPedidoCalle(ctx, id, input),
    );
  } catch (error) {
    return handleError(error);
  }
}
