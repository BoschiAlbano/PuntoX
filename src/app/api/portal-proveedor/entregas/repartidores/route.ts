/** GET: los repartidores, para elegir el chofer de una carga (SPEC-CALLE-003 PQ6). */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { listarRepartidores } from "@/lib/preventa/preventistas";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    return NextResponse.json({ data: await listarRepartidores(prisma, BigInt(tenantId)) });
  } catch (error) {
    return handleError(error);
  }
}
