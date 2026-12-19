/**
 * Pendientes para la caja de las entregas (SPEC-PROV-008, D15, CAJA-3, CAJA-6, PD9).
 *
 * Cuando quien marca una parada o anula un pedido no puede usar la caja abierta del depósito, o la
 * factura todavía no tiene CAE, la NC o el cobro quedan como `PendienteCaja`. Solo proveedores.
 *
 * - GET `caja:get`: los pendientes de la sucursal activa (`x-sucursal-id`), del más viejo al más
 *   nuevo. `?estado=PENDIENTE|RESUELTO|DESCARTADO` (por defecto `PENDIENTE`), `?page=&limit=`.
 *   Sin sucursal activa, 400. Responde `{ data, pagination }`; una NC con la factura sin CAE
 *   trae `esperaArca: true` y se habilita sola cuando la factura se autoriza.
 * - PATCH `ventas:set`: `{ id, accion: "RESOLVER", datos? }` emite la NC o la devolución, o
 *   registra el cobro, con la caja abierta de la sucursal activa (`lib/entregas/pendientes`).
 *   `datos` (monto y medios) corrige el cobro. Sin esa caja, 400; ya resuelto, 409; de otra
 *   sucursal, 400. La NC se envía a ARCA después del commit, con el bloque `fiscal`.
 *
 * El comercio sale siempre de la sesión: un pendiente de otro comercio es "no existe" (404).
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { conResultadoFiscalNc } from "@/lib/entregas/fiscalNc";
import { listarPendientes, resolverPendiente } from "@/lib/entregas/pendientes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  listarPendientesQuerySchema,
  resolverPendienteSchema,
} from "@/lib/validations/entregas.schema";

/** Parámetros de la query sin los que vienen vacíos (`?estado=` no es un filtro). */
function paramsDeLaQuery(req: NextRequest): Record<string, string> {
  return Object.fromEntries(
    [...req.nextUrl.searchParams].filter(([, valor]) => valor.trim() !== ""),
  );
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });

    if (!sucursalId) {
      throw createError.validation("Elegí la sucursal para ver los pendientes de entregas");
    }

    const query = listarPendientesQuerySchema.parse(paramsDeLaQuery(req));

    return NextResponse.json(
      await listarPendientes({
        tenantId: BigInt(tenantId),
        sucursalId: BigInt(sucursalId),
        estado: query.estado,
        page: query.page,
        limit: query.limit,
      }),
    );
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PATCH `{ id, accion: "RESOLVER", datos? }`. Responde `{ pendienteId, tipo, pedidoId,
 * notaCredito (con `fiscal`) | null, cobro | null, bajas }`.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.VENTAS,
      tipoComercio: "PROVEEDOR",
    });

    if (!sucursalId) {
      throw createError.validation("Elegí la sucursal del depósito para resolver el pendiente");
    }

    const body = resolverPendienteSchema.parse(await req.json().catch(() => null));
    const TenantId = BigInt(tenantId);
    const UsuarioId = BigInt(usuarioId);
    const SucursalId = BigInt(sucursalId);

    const resultado = await resolverPendiente({
      tenantId: TenantId,
      usuarioId: UsuarioId,
      sucursalId: SucursalId,
      pendienteId: body.id,
      datos: body.datos,
    });

    // La NC salió por el depósito del pendiente, que es la sucursal activa (CAJA-3)
    return NextResponse.json(
      await conResultadoFiscalNc(resultado, {
        tenantId: TenantId,
        usuarioId: UsuarioId,
        sucursalId: SucursalId,
      }),
    );
  } catch (error) {
    return handleError(error);
  }
}
