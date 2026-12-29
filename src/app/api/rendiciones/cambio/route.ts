/** GET: a quién se le puede dar cambio. POST: se lo da (SPEC-CALLE-003 D10). */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { darCambio, personasDeLaCalle } from "@/lib/calle/recibir";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { darCambioSchema } from "@/lib/validations/rendicion.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    return NextResponse.json({ data: await personasDeLaCalle(BigInt(tenantId)) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    const input = darCambioSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      await darCambio({ tenantId: BigInt(tenantId), usuarioId: BigInt(usuarioId) }, input),
    );
  } catch (error) {
    return handleError(error);
  }
}
