import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { recuperarAutorizacion } from "@/lib/facturacion/recuperacion";
import {
  cargarComprobanteConAcceso,
  parsearComprobanteId,
  serializarSinSecretos,
} from "../../accesoComprobante";

/**
 * POST /api/facturacion/electronica/[id]/recuperar (`comprobantes:set`)
 *
 * Recupera la autorización de una solicitud incierta (`[id]` es el id del comprobante):
 * con el lease de la serie consulta ARCA y consolida solo si coincide por completo. Nunca
 * pide un número nuevo. Si otro proceso tiene la serie responde 409 (reintentable).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPROBANTES,
    });
    await assertDentroDelLimite(LIMITES_API.arcaComercio, String(tenantId), "Demasiados pedidos a ARCA");

    const { id } = await params;
    const comprobanteId = parsearComprobanteId(id);

    // Comprobante del comercio + capacidad sobre SU sucursal (403 sin adquirir el lease)
    await cargarComprobanteConAcceso(
      { tenantId, usuarioId, isAdministrador, isSuperAdmin },
      comprobanteId,
      "gestionarComprobantes",
      "No tenés permiso para recuperar comprobantes de esta sucursal",
    );

    const resultado = await recuperarAutorizacion(
      comprobanteId,
      BigInt(tenantId),
      BigInt(usuarioId),
    );
    return NextResponse.json(serializarSinSecretos(resultado), { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
