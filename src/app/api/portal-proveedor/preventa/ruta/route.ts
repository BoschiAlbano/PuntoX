/**
 * Ruta del día de un preventista (SPEC-CALLE-001 D8).
 *
 * - GET `?preventistaId=&fecha=` (sin fecha, hoy en hora Argentina).
 * - PATCH `{ preventistaId, fecha, ids }`: la ruta completa en el orden nuevo; 409 si cambió.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { handleError } from "@/lib/errors/handler";
import { guardarOrden, leerRuta } from "@/lib/preventa/cartera";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { reordenarRutaSchema, verRutaSchema } from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const query = verRutaSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    return NextResponse.json(
      await leerRuta(BigInt(tenantId), query.preventistaId, query.fecha ?? hoyArgentina()),
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const input = reordenarRutaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await guardarOrden(BigInt(tenantId), input));
  } catch (error) {
    return handleError(error);
  }
}
