/**
 * GET: una parada suya. PATCH: la marca (SPEC-CALLE-003 D5, D6), en JSON o multipart con `datos` y
 * `foto`; con `?validar=true` devuelve cuánto hay que cobrar, sin guardar nada.
 */
import { NextRequest, NextResponse } from "next/server";
import { contextoCalle } from "@/lib/calle/contexto";
import { leerCuerpo } from "@/lib/calle/cuerpo";
import { marcarMiParada, miParada, montoDeMiParada } from "@/lib/calle/parada";
import { handleError } from "@/lib/errors/handler";
import {
  idCalleSchema,
  marcarParadaCalleSchema,
  montoParadaSchema,
  validarQuerySchema,
} from "@/lib/validations/calle.schema";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_reparto:get");
    return NextResponse.json(await miParada(ctx, idCalleSchema.parse((await params).id)));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const ctx = await contextoCalle(req, "calle_reparto:set");
    const id = idCalleSchema.parse((await params).id);
    const { validar } = validarQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { datos, foto } = await leerCuerpo(req);
    if (validar) {
      return NextResponse.json(await montoDeMiParada(ctx, id, montoParadaSchema.parse(datos)));
    }
    return NextResponse.json(
      await marcarMiParada(ctx, id, marcarParadaCalleSchema.parse(datos), foto),
    );
  } catch (error) {
    return handleError(error);
  }
}
