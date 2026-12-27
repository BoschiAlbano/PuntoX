/**
 * POST: promociones que se superponen con la que se está armando (SPEC-PROV-013 D5). Solo avisa,
 * no impide guardar. No escribe nada: alcanza con el permiso de lectura.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { buscarSuperposiciones } from "@/lib/promociones/promociones";
import { superposicionesSchema } from "@/lib/validations/promociones.schema";

/** `{ superposiciones: [{ articuloId, articulo, promocionId, nombre, fechaDesde, fechaHasta }] }`. */
export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = superposicionesSchema.parse(await req.json().catch(() => null));
    const superposiciones = await buscarSuperposiciones({
      proveedorTenantId: BigInt(tenantId),
      datos,
    });
    return NextResponse.json({ superposiciones });
  } catch (error) {
    return handleError(error);
  }
}
