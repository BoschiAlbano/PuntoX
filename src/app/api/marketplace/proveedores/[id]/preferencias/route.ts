/**
 * PATCH /api/marketplace/proveedores/[id]/preferencias — silenciar a un proveedor que la tienda
 * sigue, entero o por tipo de comunicado (SPEC-PROV-012, D2). 404 si no lo sigue.
 *
 * Body `{ silenciado?, tiposSilenciados? }`; responde `{ seguimiento }`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { cambiarPreferencias, leerProveedorDeRuta } from "@/lib/marketplace/seguimiento";
import { preferenciasSeguimientoSchema } from "@/lib/validations/comunicados.schema";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const proveedorTenantId = leerProveedorDeRuta((await params).id);
    const datos = preferenciasSeguimientoSchema.parse(await req.json().catch(() => null));
    const seguimiento = await cambiarPreferencias(
      prisma,
      { proveedorTenantId, tiendaTenantId: tenantId },
      datos,
    );
    return NextResponse.json({ seguimiento });
  } catch (error) {
    return handleError(error);
  }
}
