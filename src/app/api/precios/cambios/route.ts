/**
 * Historial de los cambios masivos de precio (SPEC-PREC-001 D4, D9).
 *
 * - GET: listado paginado (`?q=&estado=&sortBy=&sortOrder=`). Con `?Id=`, el cambio y su detalle
 *   paginado, con filtro `?resultado=`.
 * - PATCH `{ id, accion }`: CANCELAR o APLICAR_AHORA uno programado.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import {
  adelantarCambio,
  cancelarCambio,
  detalleCambio,
  listarCambios,
} from "@/lib/precios/cambios";
import {
  accionCambioPrecioSchema,
  filtrosCambiosPrecioSchema,
  resultadoCambioPrecioSchema,
} from "@/lib/validations/actualizar-precios.schema";
import { idVinculosSchema } from "@/lib/validations/vinculos.schema";

/** "Aplicar ahora" trabaja por lotes hasta 45 s. */
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: GET_PERMISSIONS.PRODUCTOS });
    const query = req.nextUrl.searchParams;
    const params = parsePaginationParams(req);
    const { skip, limit } = params;

    const id = query.get("Id");
    if (id !== null) {
      const { cambio, data, total } = await detalleCambio({
        tenantId,
        cambioId: BigInt(idVinculosSchema.parse(id)),
        resultado: resultadoCambioPrecioSchema.parse(query.get("resultado") || undefined),
        skip,
        limit,
      });
      return NextResponse.json({ cambio, ...createPaginationResponse(data, total, params) });
    }

    const filtros = filtrosCambiosPrecioSchema.parse({
      estado: query.get("estado") || undefined,
      sortBy: query.get("sortBy") || undefined,
      sortOrder: query.get("sortOrder") || undefined,
    });
    const { data, total } = await listarCambios({
      tenantId,
      q: query.get("q")?.trim(),
      ...filtros,
      skip,
      limit,
    });
    return NextResponse.json(createPaginationResponse(data, total, params));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.PRODUCTOS });
    const { id, accion } = accionCambioPrecioSchema.parse(await req.json().catch(() => null));
    const resultado =
      accion === "CANCELAR"
        ? await cancelarCambio(tenantId, BigInt(id))
        : await adelantarCambio(tenantId, BigInt(id));
    return NextResponse.json({ success: true, ...resultado });
  } catch (error) {
    return handleError(error);
  }
}
