/**
 * GET: un pedido que tomó o de un cliente de su cartera (SPEC-CALLE-002). PATCH, según `accion`:
 * - `AGREGAR`: suma artículos a uno sin facturar; con `?validar=true`, sin guardar (D12);
 * - `ENTREGAR`: "Entregado en el momento", con su remito y su cobro (D9, D14, D18);
 * - `PAPELES_ENTREGADOS` (D15).
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { entregarPedido, marcarPapelesEntregados } from "@/lib/calle/entrega";
import { agregarAPedidoCalle, leerPedidoCalle, validarAgregadoCalle } from "@/lib/calle/pedido";
import { handleError } from "@/lib/errors/handler";
import {
  cambiarPedidoCalleSchema,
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
    const input = cambiarPedidoCalleSchema.parse(await req.json().catch(() => null));
    if (input.accion === "ENTREGAR") return NextResponse.json(await entregarPedido(ctx, id, input));
    if (input.accion === "PAPELES_ENTREGADOS") {
      return NextResponse.json(await marcarPapelesEntregados(ctx, id));
    }
    return NextResponse.json(
      validar ? await validarAgregadoCalle(ctx, id, input) : await agregarAPedidoCalle(ctx, id, input),
    );
  } catch (error) {
    return handleError(error);
  }
}
