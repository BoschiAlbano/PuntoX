/** PATCH `{ accion: "ANULAR", motivo }`: anula un cobro de la calle sin recibir (SPEC-CALLE-003 D16). */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { anularCobroARendir } from "@/lib/calle/recibir";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { idCalleSchema } from "@/lib/validations/calle.schema";
import { anularCobroSchema } from "@/lib/validations/rendicion.schema";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    const id = idCalleSchema.parse((await params).id);
    const { motivo } = anularCobroSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      await anularCobroARendir(
        { tenantId: BigInt(tenantId), usuarioId: BigInt(usuarioId) },
        id,
        motivo,
      ),
    );
  } catch (error) {
    return handleError(error);
  }
}
