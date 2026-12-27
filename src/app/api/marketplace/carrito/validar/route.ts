/**
 * POST /api/marketplace/carrito/validar — valida el carrito de la tienda con un
 * proveedor (SPEC-PROV-005, §5.2, D3, D13, D17, D22, D23, R2, R4).
 *
 * Body `{ proveedorId, renglones: [{ articuloId, cantidad }], sucursalEntregaId?, formaEntrega? }`.
 * No guarda nada: solo lee y devuelve precios vigentes de la lista de la tienda, disponible,
 * errores por renglón, total, monto mínimo, lo que debe, las condiciones de pago y, con
 * SPEC-PROV-007 (D7), `entrega: { fecha, tipo, texto, zonaNombre }`: cuándo le llega (o cuándo
 * puede retirar) con la sucursal y la forma de entrega que está eligiendo. La fecha siempre la
 * calcula el servidor (R3): el esquema estricto rechaza una fecha en el body.
 *
 * SPEC-PROV-013 (D7): cada renglón suma `precioLista`, `tramos: [{ cantidad, precioUnitario, subtotal,
 * promocion (nombre o null), porcentaje }]`, `promocion: { nombre, hasta, topePorPedido } | null` y
 * `ahorro`; el resultado suma `ahorroTotal`. Con rebaja, `precioUnitario` es el del primer tramo. Una
 * promoción por cantidad llega con `promocion: null` y su `porcentaje`. Nunca se informa el tope
 * total, lo que queda ni a quién apunta la promoción.
 *
 * Solo para tiendas. El comercio sale de la sesión; el body no trae precios ni totales
 * (el esquema es estricto y los rechaza). Sin vínculo con el proveedor: 404; con un
 * vínculo que no deja pedir: 409 (lo resuelve `validarCarrito`).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { validarCarrito } from "@/lib/pedidos/carrito";
import { validarCarritoSchema } from "@/lib/validations/pedido.schema";

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const body = await req.json().catch(() => null);
    const { proveedorId, renglones, sucursalEntregaId, formaEntrega } = validarCarritoSchema.parse(body);

    const resultado = await validarCarrito(prisma, {
      tiendaTenantId: tenantId,
      proveedorId,
      renglones,
      sucursalEntregaId,
      formaEntrega,
    });

    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
