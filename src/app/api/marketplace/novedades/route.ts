/**
 * /api/marketplace/novedades — comunicados que recibió la tienda (SPEC-PROV-012, D11).
 *
 * - `GET ?proveedorId=&tipo=&sinLeer=&page=&limit=`: listado, con `sinLeer` y `filtros.proveedores`.
 * - `GET ?soloContador=true`: solo `{ sinLeer }`, para el menú.
 * - `GET ?Id=&page=&limit=`: el detalle con sus artículos. No escribe. Si avisa un cambio de precio
 *   (SPEC-PREC-001 D10), `cambioPrecio` trae la fecha, el estado y la tabla paginada con `page` y `limit`.
 * - `PATCH { comunicadoId, accion: "LEER" | "CLIC" }`: con `marketplace:get`, alcanza con poder verlas.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import {
  contarSinLeer,
  detalleNovedad,
  listarNovedades,
  registrarAccionNovedad,
} from "@/lib/marketplace/novedades";
import { createPaginationResponse } from "@/lib/pagination";
import { accionNovedadSchema, listarNovedadesQuerySchema } from "@/lib/validations/novedades.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { Id, soloContador, page, limit, ...filtros } = listarNovedadesQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );

    if (soloContador) return NextResponse.json({ sinLeer: await contarSinLeer(prisma, tenantId) });
    if (Id !== undefined) {
      return NextResponse.json(
        await detalleNovedad(prisma, { tiendaTenantId: tenantId, comunicadoId: Id, page, limit }),
      );
    }

    const { data, total, ...resto } = await listarNovedades(prisma, {
      tiendaTenantId: tenantId,
      ...filtros,
      page,
      limit,
    });
    return NextResponse.json({ ...createPaginationResponse(data, total, { page, limit }), ...resto });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const datos = accionNovedadSchema.parse(await req.json().catch(() => null));
    await registrarAccionNovedad(prisma, { tiendaTenantId: tenantId, ...datos });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
