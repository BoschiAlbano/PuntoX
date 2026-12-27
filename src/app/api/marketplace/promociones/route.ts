/**
 * GET /api/marketplace/promociones — promociones vigentes de los proveedores de la tienda
 * (SPEC-PROV-013: D12, R8).
 *
 * `?page=&limit=`. Solo para tiendas (un proveedor recibe 403); la tienda sale de la sesión. Todo
 * sale de `listarPromocionesTienda` (TIENDA-1). Primero la que termina antes.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { listarPromocionesTienda } from "@/lib/marketplace/catalogo";
import { createPaginationResponse } from "@/lib/pagination";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { listarPromocionesTiendaQuerySchema } from "@/lib/validations/directorio.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    const { page, limit } = listarPromocionesTiendaQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    // Clave compartida con el catálogo y el directorio
    await assertDentroDelLimite(
      LIMITES_API.exploracionMarketplace,
      String(usuarioId),
      "Demasiadas consultas al Marketplace",
    );

    const { data, total } = await listarPromocionesTienda(prisma, { tiendaTenantId: tenantId, page, limit });
    return NextResponse.json(createPaginationResponse(data, total, { page, limit }));
  } catch (error) {
    return handleError(error);
  }
}
