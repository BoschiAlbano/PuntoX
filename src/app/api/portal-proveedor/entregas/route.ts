/**
 * Pedidos para entregar del proveedor (SPEC-PROV-008, D1, D18, §5.2).
 *
 * - GET: los pedidos `FACTURADO` y `NO_ENTREGADO` que no están en una carga abierta, paginados
 *   (`?fecha=&zonaId=&localidadId=&clienteId=&formaEntrega=&page=&limit=`). Por defecto, los de
 *   reparto ("Para entregar"); `?formaEntrega=RETIRO` trae "Para retirar".
 *
 * El comercio sale siempre de la sesión: todo filtra por `ProveedorTenantId` (R8). La lectura
 * vive en `listarParaEntregar()`; acá solo se valida y se responde.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { listarParaEntregar } from "@/lib/entregas/carga";
import { handleError } from "@/lib/errors/handler";
import { listarParaEntregarQuerySchema } from "@/lib/validations/entregas.schema";

/** Parámetros de la query sin los que vienen vacíos (`?zonaId=` no es un filtro). */
function paramsDeLaQuery(req: NextRequest): Record<string, string> {
  return Object.fromEntries(
    [...req.nextUrl.searchParams].filter(([, valor]) => valor.trim() !== ""),
  );
}

/**
 * Lista paginada de "Para entregar" o "Para retirar":
 * `{ data: [{ pedidoId, numero, numeroPedido, estado, formaEntrega, fechaEstimada, zona,
 * localidad, cliente, direccion, bultos, condicionPago, montoACobrar, comprobante }],
 * pagination }`.
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const query = listarParaEntregarQuerySchema.parse(paramsDeLaQuery(req));

    const resultado = await listarParaEntregar(prisma, {
      tenantId: BigInt(tenantId),
      filtros: {
        fecha: query.fecha,
        zonaId: query.zonaId,
        localidadId: query.localidadId,
        clienteId: query.clienteId,
        formaEntrega: query.formaEntrega,
      },
      page: query.page,
      limit: query.limit,
    });
    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
