/**
 * /api/marketplace/proveedores/[id]/seguir — seguir y dejar de seguir (SPEC-PROV-012, D1, PD3).
 *
 * - POST: sigue al proveedor. 404 si no es visible para la tienda y no es su cliente.
 * - DELETE: deja de seguirlo, aunque ya no sea visible.
 *
 * Repetir cualquiera de las dos no falla. Responden `{ seguimiento }`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { dejarDeSeguir, leerProveedorDeRuta, seguir } from "@/lib/marketplace/seguimiento";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const proveedorTenantId = leerProveedorDeRuta((await params).id);
    const seguimiento = await seguir(prisma, { proveedorTenantId, tiendaTenantId: tenantId });
    return NextResponse.json({ seguimiento });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const proveedorTenantId = leerProveedorDeRuta((await params).id);
    await dejarDeSeguir(prisma, { proveedorTenantId, tiendaTenantId: tenantId });
    return NextResponse.json({ seguimiento: null });
  } catch (error) {
    return handleError(error);
  }
}
