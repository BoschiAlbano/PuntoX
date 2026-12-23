/**
 * POST /api/marketplace/pedidos/[id]/pago — "Registrar pago" (SPEC-PROV-009, §5.2, D16, D21, R11).
 *
 * Crea el pago al proveedor (tipo 9) por lo que el proveedor cobró y la tienda todavía no
 * registró, de la caja de la sucursal activa (`CAJA-3`). Body opcional `{ monto?, formasPago? }`:
 * sin body paga todo lo pendiente con el medio sugerido. Si ya no queda nada por registrar,
 * responde 409 "Ese pago ya está registrado".
 *
 * Pide `marketplace:set` y `compras:set`, solo tiendas. El comercio sale de la sesión; un pedido de
 * otra tienda es 404.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { registrarPagoPendiente } from "@/lib/marketplace/recepcion/pendientes";
import { actorDeLaSesion, exigirSucursal } from "@/lib/marketplace/recepcion/sesion";
import { idRecepcionSchema, registrarPagoSchema } from "@/lib/validations/recepcion.schema";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });
    await getAuthContext({ req, permission: SET_PERMISSIONS.COMPRAS, tipoComercio: "TIENDA" });
    const pedidoId = idRecepcionSchema.parse((await params).id);
    // El body es opcional: sin body (o vacío) se paga todo lo pendiente
    const texto = await req.text();
    let body: unknown = {};
    if (texto.trim()) {
      try {
        body = JSON.parse(texto);
      } catch {
        body = null;
      }
    }
    const datos = registrarPagoSchema.parse(body);

    const actor = await actorDeLaSesion(ctx, { exigirEmpleado: true });
    const resultado = await registrarPagoPendiente({
      tiendaTenantId: ctx.tenantId,
      usuarioId: BigInt(ctx.usuarioId),
      empleadoId: actor.empleadoId as bigint,
      sucursalId: exigirSucursal(actor.sucursalId),
      pedidoId,
      monto: datos.monto,
      formasPago: datos.formasPago,
    });

    return NextResponse.json(resultado, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
