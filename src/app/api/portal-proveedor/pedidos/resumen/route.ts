/**
 * Resumen de pedidos del proveedor para el menú (SPEC-PROV-005, PD8).
 *
 * GET → `{ enRevision }`: cuántos pedidos `EN_REVISION` tiene el proveedor de la
 * sesión. El comercio sale siempre de la sesión (R4).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PEDIDOS_B2B,
      tipoComercio: "PROVEEDOR",
    });

    const enRevision = await prisma.pedidoB2B.count({
      where: { ProveedorTenantId: BigInt(tenantId), Estado: "EN_REVISION" },
    });
    return NextResponse.json({ enRevision });
  } catch (error) {
    return handleError(error);
  }
}
