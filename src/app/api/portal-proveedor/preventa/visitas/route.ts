/** "Visitas del día" (SPEC-CALLE-002 PQ4): GET `?fecha=&preventistaId=&page=&limit=`, hasta 30 días atrás. */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { visitasDelDia } from "@/lib/preventa/visitas";
import { visitasDelDiaSchema } from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const query = visitasDelDiaSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { total, filas } = await visitasDelDia(BigInt(tenantId), {
      ...query,
      fecha: query.fecha ?? hoyArgentina(),
    });
    return NextResponse.json(createPaginationResponse(filas, total, query));
  } catch (error) {
    return handleError(error);
  }
}
