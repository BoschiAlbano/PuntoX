/**
 * GET /api/marketplace/proveedores/buscar?cuit= — la tienda busca un proveedor
 * de PuntoX por CUIT exacto (SPEC-PROV-003, D6, D14).
 *
 * Solo para tiendas, con límite por usuario. Devuelve únicamente el perfil
 * público (D10): `{ proveedor: null }` si no hay un proveedor activo con ese
 * CUIT (o el CUIT no es válido, o es el de la propia tienda); si lo hay,
 * `{ proveedor, vinculo: { id, estado, motivoEstado } | null,
 * proveedoresLocalesSugeridos }`.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { buscarProveedorQuerySchema } from "@/lib/validations/marketplace.schema";
import {
  buscarProveedorPorCuit,
  perfilPublicoProveedor,
} from "@/lib/vinculos/perfiles";
import { sugerirProveedoresLocales } from "@/lib/vinculos/proveedorLocal";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { cuit } = buscarProveedorQuerySchema.parse({
      cuit: req.nextUrl.searchParams.get("cuit") ?? "",
    });
    await assertDentroDelLimite(
      LIMITES_API.busquedaCuit,
      String(usuarioId),
      "Demasiadas búsquedas de proveedores",
    );

    const proveedorTenantId = await buscarProveedorPorCuit(prisma, cuit);
    // La propia tienda nunca es un resultado (aunque comparta CUIT)
    if (proveedorTenantId === null || proveedorTenantId === tenantId) {
      return NextResponse.json({ proveedor: null });
    }

    const proveedor = await perfilPublicoProveedor(prisma, proveedorTenantId);
    if (!proveedor) return NextResponse.json({ proveedor: null });

    const [vinculo, proveedoresLocalesSugeridos] = await Promise.all([
      prisma.vinculoComercial.findUnique({
        where: {
          ProveedorTenantId_TiendaTenantId: {
            ProveedorTenantId: BigInt(proveedorTenantId),
            TiendaTenantId: BigInt(tenantId),
          },
        },
        select: { Id: true, Estado: true, MotivoEstado: true },
      }),
      sugerirProveedoresLocales(prisma, tenantId, cuit, proveedorTenantId),
    ]);

    return NextResponse.json({
      proveedor,
      vinculo: vinculo
        ? {
            id: Number(vinculo.Id),
            estado: vinculo.Estado,
            motivoEstado: vinculo.MotivoEstado,
          }
        : null,
      proveedoresLocalesSugeridos,
    });
  } catch (error) {
    return handleError(error);
  }
}
