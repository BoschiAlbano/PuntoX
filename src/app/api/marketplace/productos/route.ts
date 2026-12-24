/**
 * GET /api/marketplace/productos — catálogo general del Marketplace (SPEC-PROV-011: D12, R3, R6, A4).
 *
 * `?q=&categoriaId=&proveedorId=&marca=&soloMisProveedores=&entreganEnMiZona=&orden=&page=&limit=`.
 * Solo para tiendas (un proveedor recibe 403). La tienda y la sucursal salen de la sesión. La ruta no
 * lee artículos: todo sale de `armarCatalogoGeneral` (R3, TIENDA-1). `/api/marketplace/catalogo` no cambia.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { leerZonaDeLaTienda } from "@/lib/marketplace/zonaTienda";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { listarProductosMarketplaceQuerySchema } from "@/lib/validations/directorio.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { page, limit, ...filtros } = listarProductosMarketplaceQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    // Después de validar y antes de leer; clave compartida con el directorio (A4)
    await assertDentroDelLimite(
      LIMITES_API.exploracionMarketplace,
      String(usuarioId),
      "Demasiadas consultas al Marketplace",
    );

    const zona = await leerZonaDeLaTienda(prisma, { tenantId, sucursalId });
    const resultado = await armarCatalogoGeneral(prisma, {
      tiendaTenantId: tenantId,
      localidadId: zona?.localidadId ?? null,
      filtros,
      page,
      limit,
    });
    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
