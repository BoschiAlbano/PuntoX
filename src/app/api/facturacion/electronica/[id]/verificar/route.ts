import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { verificarEnArca } from "@/lib/facturacion/recuperacion";
import {
  cargarComprobanteConAcceso,
  parsearComprobanteId,
  serializarSinSecretos,
} from "../../accesoComprobante";

/**
 * POST /api/facturacion/electronica/[id]/verificar (`comprobantes:get`)
 *
 * Verifica en ARCA el comprobante (`[id]` es el id del comprobante). Solo lectura: no
 * cambia el estado ni pide un número; deja un evento de verificación en el historial.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    await assertDentroDelLimite(LIMITES_API.arcaComercio, String(tenantId), "Demasiados pedidos a ARCA");

    const { id } = await params;
    const comprobanteId = parsearComprobanteId(id);

    // Comprobante del comercio + acceso a SU sucursal (403 antes de consultar ARCA)
    await cargarComprobanteConAcceso(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      comprobanteId,
      "verificarArca",
      "No tenés permiso para verificar comprobantes de esta sucursal",
    );

    const resultado = await verificarEnArca(comprobanteId, BigInt(tenantId), BigInt(usuarioId));
    return NextResponse.json(serializarSinSecretos(resultado), { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
