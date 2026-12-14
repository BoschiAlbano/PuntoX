import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { resolverInconsistencia } from "@/lib/facturacion/recuperacion";
import { resolverInconsistenciaSchema } from "@/lib/validations/resolverInconsistencia.schema";
import {
  cargarComprobanteConAcceso,
  parsearComprobanteId,
  serializarSinSecretos,
} from "../../accesoComprobante";

/**
 * POST /api/facturacion/electronica/[id]/resolver (`facturacion_supervision:set`)
 *
 * Resolución supervisada de un comprobante Inconsistente (`[id]` es el id del comprobante).
 * Body `{ motivo, accion }`: motivo de 10 a 500 caracteres y una acción permitida; cualquier
 * otro campo se rechaza. Nunca acepta un CAE manual ni libera la reserva.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.FACTURACION_SUPERVISION,
    });
    await assertDentroDelLimite(LIMITES_API.arcaComercio, String(tenantId), "Demasiados pedidos a ARCA");

    const { id } = await params;
    const comprobanteId = parsearComprobanteId(id);

    // Comprobante del comercio + capacidad de resolver sobre SU sucursal (403 sin tocar nada)
    await cargarComprobanteConAcceso(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      comprobanteId,
      "resolverInconsistencias",
      "No tenés permiso para resolver inconsistencias de comprobantes de esta sucursal",
    );

    const datos = resolverInconsistenciaSchema.parse(await req.json().catch(() => ({})));

    const resultado = await resolverInconsistencia(
      comprobanteId,
      BigInt(tenantId),
      BigInt(usuarioId),
      datos,
    );
    return NextResponse.json(serializarSinSecretos(resultado), { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
