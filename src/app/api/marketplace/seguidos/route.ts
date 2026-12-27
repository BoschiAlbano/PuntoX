/**
 * GET /api/marketplace/seguidos — "Proveedores que sigo" (SPEC-PROV-012, D12).
 *
 * `?q=&page=&limit=`. Solo los de la tienda de la sesión. Un proveedor que dejó de ser visible se
 * lista con `disponible: false`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { listarSeguidos } from "@/lib/marketplace/seguimiento";
import { createPaginationResponse } from "@/lib/pagination";
import { listarProveedoresDirectorioQuerySchema } from "@/lib/validations/directorio.schema";

const querySchema = z.object({
  q: z.string().trim().max(100, { message: "La búsqueda no puede exceder los 100 caracteres" }).optional(),
  page: listarProveedoresDirectorioQuerySchema.shape.page,
  limit: listarProveedoresDirectorioQuerySchema.shape.limit,
});

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { q, page, limit } = querySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { data, total } = await listarSeguidos(prisma, { tiendaTenantId: tenantId, q, page, limit });
    return NextResponse.json(createPaginationResponse(data, total, { page, limit }));
  } catch (error) {
    return handleError(error);
  }
}
