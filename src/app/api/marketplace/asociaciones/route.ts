/**
 * /api/marketplace/asociaciones — Artículos asociados de la tienda (SPEC-PROV-009, §5.2, D13, R5).
 *
 * - GET (`marketplace:get`): lista paginada `{ data, pagination }` con `?q=&page=&limit=&sortBy=
 *   &sortOrder=&proveedorTenantId=`.
 * - PATCH (`marketplace:set`): `{ Id, articuloId?, factor? }` cambia el artículo de la tienda o el
 *   factor; el artículo tiene que ser de la tienda, activo y no combo (R5).
 * - DELETE (`marketplace:set`): `?Id=` borra la asociación (borrado real).
 *
 * Los cambios valen para las próximas recepciones. Solo para tiendas; el comercio sale de la
 * sesión y una asociación de otra tienda es 404.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import {
  actualizarAsociacion,
  borrarAsociacion,
  listarAsociaciones,
} from "@/lib/marketplace/recepcion/asociaciones";
import {
  actualizarAsociacionSchema,
  borrarAsociacionQuerySchema,
  listarAsociacionesQuerySchema,
} from "@/lib/validations/recepcion.schema";

/** Parámetros de la URL sin los que no vinieron (Zod distingue "ausente" de `null`). */
function queryComoObjeto(req: NextRequest): Record<string, string> {
  const objeto: Record<string, string> = {};
  for (const [clave, valor] of req.nextUrl.searchParams) if (valor !== "") objeto[clave] = valor;
  return objeto;
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const query = listarAsociacionesQuerySchema.parse(queryComoObjeto(req));

    return NextResponse.json(
      await listarAsociaciones(prisma, {
        tenantId,
        q: query.q,
        page: query.page,
        limit: query.limit,
        sortBy: query.sortBy,
        sortOrder: query.sortOrder,
        proveedorTenantId: query.proveedorTenantId,
      }),
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const body = await req.json().catch(() => null);
    const datos = actualizarAsociacionSchema.parse(body);

    const asociacion = await actualizarAsociacion({
      tenantId,
      id: datos.Id,
      articuloId: datos.articuloId,
      factor: datos.factor,
    });
    return NextResponse.json(asociacion);
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { Id } = borrarAsociacionQuerySchema.parse(queryComoObjeto(req));

    await borrarAsociacion({ tenantId, id: Id });
    return NextResponse.json({ success: true, Id });
  } catch (error) {
    return handleError(error);
  }
}
