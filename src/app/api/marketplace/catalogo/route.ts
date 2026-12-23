/**
 * GET /api/marketplace/catalogo — catálogo de la tienda con los artículos
 * publicados por sus proveedores (SPEC-PROV-004, §5.2, D7, D8, D17, R1, R2).
 *
 * `?q=&proveedorId=&marcaId=&rubroId=&orden=az|nuevos&page=&limit=`.
 *
 * Solo para tiendas. El comercio sale de la sesión; esta ruta no lee artículos,
 * precios ni stock: todo lo resuelve `armarCatalogo`, que arma una salida cerrada.
 * Un `proveedorId` sin vínculo visible no da error: el catálogo sale vacío.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { armarCatalogo } from "@/lib/marketplace/catalogo";
import { catalogoQuerySchema } from "@/lib/validations/publicacion.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { q, proveedorId, marcaId, rubroId, orden, page, limit } =
      catalogoQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));

    const resultado = await armarCatalogo(prisma, {
      tiendaTenantId: tenantId,
      filtros: { q, proveedorId, marcaId, rubroId, orden },
      page,
      limit,
    });

    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
