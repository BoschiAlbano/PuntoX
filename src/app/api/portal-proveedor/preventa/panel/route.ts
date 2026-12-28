/** Panel de preventa (SPEC-CALLE-001 D11): GET `?periodo=hoy|semana|mes&preventistaId=`. */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { panelPreventa } from "@/lib/preventa/panel";
import { panelPreventaSchema } from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const query = panelPreventaSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    return NextResponse.json(await panelPreventa({ tenantId: BigInt(tenantId), ...query }));
  } catch (error) {
    return handleError(error);
  }
}
