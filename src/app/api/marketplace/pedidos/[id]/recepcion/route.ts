/**
 * /api/marketplace/pedidos/[id]/recepcion — Recepción de la tienda (SPEC-PROV-009, §5.2, D2, D7 a
 * D10, D15, D19, R1, R3, R7, R10).
 *
 * - GET (`marketplace:get`): la pantalla de recepción (`armarPantallaRecepcion`, con la sucursal
 *   activa de la sesión) y, si la recepción ya está confirmada, lo que el proveedor registró y la
 *   tienda todavía no (`calcularPendientes`: pago, NC por registrar y saldo según el proveedor).
 *   Devuelve `{ pantalla, pendientes }`; `pendientes` es `null` si todavía no se confirmó.
 * - POST (`marketplace:set` + `compras:set`): `{ accion, renglones, formasPago }`.
 *   - `CONTAR`: `guardarConteo`, sin caja y sin tocar stock, compra ni cuenta corriente (D15, R10).
 *   - `CONFIRMAR`: `confirmarRecepcion` con la caja de la sucursal de entrega (que tiene que ser la
 *     activa, R7); una segunda confirmación responde 409 (R3).
 *   - `MARCAR_RECIBIDO`: `confirmarRecepcion` con `soloMarcarRecibido` (D19): sin compra ni caja.
 *   Después de confirmar o marcar, se avisa al proveedor (D23); un aviso que falla no rompe la respuesta.
 *
 * Solo para tiendas. El comercio sale de la sesión, nunca del body; un pedido de otra tienda es 404.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { armarPantallaRecepcion } from "@/lib/marketplace/recepcion/pantalla";
import { guardarConteo } from "@/lib/marketplace/recepcion/contar";
import { confirmarRecepcion } from "@/lib/marketplace/recepcion/confirmar";
import { calcularPendientes } from "@/lib/marketplace/recepcion/pendientes";
import { avisarRecepcionConfirmada } from "@/lib/marketplace/recepcion/avisos";
import {
  actorDeLaSesion,
  exigirSucursal,
} from "@/lib/marketplace/recepcion/sesion";
import { idRecepcionSchema, recepcionPedidoSchema } from "@/lib/validations/recepcion.schema";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  try {
    const ctx = await getAuthContext({ req, permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });
    const pedidoId = idRecepcionSchema.parse((await params).id);
    const actor = await actorDeLaSesion(ctx);

    // R4: toda lectura filtra por la tienda de la sesión; uno ajeno es 404
    const pantalla = await armarPantallaRecepcion(prisma, {
      tiendaTenantId: ctx.tenantId,
      usuarioId: ctx.usuarioId,
      sucursalId: actor.sucursalId ?? 0,
      pedidoId,
    });
    const pendientes = pantalla.pedido.recepcionConfirmada
      ? await calcularPendientes(prisma, { tiendaTenantId: ctx.tenantId, pedidoId })
      : null;

    return NextResponse.json({ pantalla, pendientes });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" });
    await getAuthContext({ req, permission: SET_PERMISSIONS.COMPRAS, tipoComercio: "TIENDA" });
    const pedidoId = idRecepcionSchema.parse((await params).id);
    const body = await req.json().catch(() => null);
    const datos = recepcionPedidoSchema.parse(body);

    // Contar no crea comprobantes: no hace falta empleado ni sucursal
    if (datos.accion === "CONTAR") {
      const resultado = await prisma.$transaction(
        async (tx) => {
          await configurarTimeoutLocks(tx);
          return guardarConteo(tx, {
            tiendaTenantId: ctx.tenantId,
            usuarioId: ctx.usuarioId,
            pedidoId,
            renglones: datos.renglones ?? [],
          });
        },
        { timeout: 30000 },
      );
      return NextResponse.json({ accion: datos.accion, ...resultado });
    }

    const actor = await actorDeLaSesion(ctx, { exigirEmpleado: true });
    const resultado = await confirmarRecepcion({
      tiendaTenantId: ctx.tenantId,
      usuarioId: ctx.usuarioId,
      empleadoId: actor.empleadoId as bigint,
      sucursalId: exigirSucursal(actor.sucursalId),
      pedidoId,
      renglones: datos.renglones ?? [],
      formasPago: datos.formasPago ?? [],
      soloMarcarRecibido: datos.accion === "MARCAR_RECIBIDO",
    });

    // D23: un único punto después de la transacción; un aviso que falla no rompe la respuesta
    try {
      await avisarRecepcionConfirmada(resultado);
    } catch (error) {
      console.error("No se pudo avisar la recepción del pedido", pedidoId, error);
    }

    return NextResponse.json({ accion: datos.accion, ...resultado });
  } catch (error) {
    return handleError(error);
  }
}
