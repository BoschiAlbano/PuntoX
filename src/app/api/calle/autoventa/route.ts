/**
 * Vender desde el vehículo (SPEC-CALLE-004 D6). GET `?clienteId=&q=`: lo que lleva en la carga, con
 * el precio de ese cliente. POST: registra la venta; con `?validar=true` devuelve precios, total y
 * condiciones permitidas, sin guardar.
 */
import { NextRequest, NextResponse } from "next/server";
import { articulosDeAutoventa, registrarAutoventa, validarAutoventa } from "@/lib/calle/autoventa";
import { contextoCalle } from "@/lib/calle/contexto";
import { handleError } from "@/lib/errors/handler";
import {
  articulosAutoventaSchema,
  autoventaSchema,
  validarAutoventaSchema,
  validarQuerySchema,
} from "@/lib/validations/calle.schema";

export async function GET(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_autoventa:get");
    const { clienteId, q } = articulosAutoventaSchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    return NextResponse.json(await articulosDeAutoventa(ctx, clienteId, q ?? ""));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoCalle(req, "calle_autoventa:set");
    const { validar } = validarQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const cuerpo = await req.json().catch(() => null);
    if (validar) {
      return NextResponse.json(await validarAutoventa(ctx, validarAutoventaSchema.parse(cuerpo)));
    }
    const venta = await registrarAutoventa(ctx, autoventaSchema.parse(cuerpo));
    return NextResponse.json(venta, { status: venta.repetida ? 200 : 201 });
  } catch (error) {
    return handleError(error);
  }
}
