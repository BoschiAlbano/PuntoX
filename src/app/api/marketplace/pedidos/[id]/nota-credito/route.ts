/**
 * POST /api/marketplace/pedidos/[id]/nota-credito — "Registrar nota de crédito" (SPEC-PROV-009,
 * §5.2, D9, D11, D16, D24, R11).
 *
 * Crea en la tienda la NC de proveedor (tipo 13) de una NC o devolución que el proveedor emitió
 * sobre ese pedido: `{ ncId }`, el id de `pendientes.notasCredito`. No mueve stock ni plata, así
 * que no pide caja (D24). Una NC ya registrada responde 409 (R11).
 *
 * Pide `marketplace:set` y `compras:set`, solo tiendas. El comercio sale de la sesión; un pedido de
 * otra tienda es 404.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { registrarNcPendiente } from "@/lib/marketplace/recepcion/pendientes";
import { actorDeLaSesion, exigirSucursal } from "@/lib/marketplace/recepcion/sesion";
import { idRecepcionSchema, registrarNotaCreditoSchema } from "@/lib/validations/recepcion.schema";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });
    await getAuthContext({ req, permission: SET_PERMISSIONS.COMPRAS, tipoComercio: "TIENDA" });
    const pedidoId = idRecepcionSchema.parse((await params).id);
    const body = await req.json().catch(() => null);
    const datos = registrarNotaCreditoSchema.parse(body);

    const actor = await actorDeLaSesion(ctx, { exigirEmpleado: true });
    const resultado = await registrarNcPendiente({
      tiendaTenantId: ctx.tenantId,
      usuarioId: BigInt(ctx.usuarioId),
      empleadoId: actor.empleadoId as bigint,
      sucursalId: exigirSucursal(actor.sucursalId),
      pedidoId,
      ncId: datos.ncId,
    });

    return NextResponse.json(resultado, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
