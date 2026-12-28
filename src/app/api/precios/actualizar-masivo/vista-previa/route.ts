import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { puedeAvisar } from "@/lib/precios/aviso";
import { vistaPreviaCambio } from "@/lib/precios/cambios";
import { actualizarPreciosMasivoSchema } from "@/lib/validations/actualizar-precios.schema";

/**
 * POST /api/precios/actualizar-masivo/vista-previa (SPEC-PREC-001 PD7)
 *
 * Mismo body que el PATCH. Responde cuántos artículos y precios cambian, cuántos se
 * omiten y cuáles ya tienen un cambio programado. No guarda nada.
 *
 * `aviso` dice a cuántas tiendas les llegaría el comunicado; `null` para quien no puede avisar
 * (una tienda, o un proveedor sin `comunicados:set`).
 */
export async function POST(req: NextRequest) {
  try {
    const sesion = await getAuthContext({ req, permission: GET_PERMISSIONS.PRODUCTOS });
    const input = actualizarPreciosMasivoSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      await vistaPreviaCambio(sesion.tenantId, input, { conAviso: puedeAvisar(sesion) }),
    );
  } catch (error) {
    return handleError(error);
  }
}
