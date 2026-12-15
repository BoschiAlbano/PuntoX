/**
 * GET /api/marketplace/proveedores/[id] — página de un proveedor para la tienda
 * (SPEC-PROV-004, §5.2, D7, D17, R1, R2).
 *
 * `[id]` es el comercio del proveedor. Solo se ve si la tienda tiene con él un
 * vínculo `APROBADO` o `SUSPENDIDO`; si no, responde 404 (igual que uno inexistente).
 * No expone el depósito de pedidos ni la lista de precios: eso es interno del catálogo.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { proveedoresVisibles } from "@/lib/marketplace/catalogo";

type Params = { params: Promise<{ id: string }> };

const MENSAJE_NO_ENCONTRADO = "No encontramos a este proveedor";

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { id } = await params;
    if (!/^\d+$/.test(id)) throw createError.notFound(MENSAJE_NO_ENCONTRADO);
    const proveedorTenantId = Number(id);
    if (!Number.isSafeInteger(proveedorTenantId) || proveedorTenantId < 1) {
      throw createError.notFound(MENSAJE_NO_ENCONTRADO);
    }

    // R2: solo proveedores con vínculo visible para esta tienda
    const visibles = await proveedoresVisibles(prisma, tenantId);
    const proveedor = visibles.find((p) => p.proveedorTenantId === proveedorTenantId);
    if (!proveedor) throw createError.notFound(MENSAJE_NO_ENCONTRADO);

    return NextResponse.json({
      id: proveedor.proveedorTenantId,
      nombre: proveedor.nombre,
      perfil: proveedor.perfil
        ? {
            logo: proveedor.perfil.logo,
            razonSocial: proveedor.perfil.razonSocial,
            nombreFantasia: proveedor.perfil.nombreFantasia,
            localidad: proveedor.perfil.localidad,
            descripcion: proveedor.perfil.descripcion,
          }
        : null,
      estadoVinculo: proveedor.estadoVinculo,
      motivoEstado: proveedor.motivoEstado,
      disponible: proveedor.disponible,
    });
  } catch (error) {
    return handleError(error);
  }
}
