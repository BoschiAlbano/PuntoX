/**
 * /api/portal-proveedor/seguidores — tiendas que siguen al proveedor (SPEC-PROV-012, D14).
 *
 * - GET `?q=&page=&limit=`: `{ data, pagination, resumen: { total, clientes } }`, sin datos de contacto.
 * - POST `{ seguimientoId }`: "Invitar a ser cliente", una cada 30 días por seguidor.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { invitarASerCliente, listarSeguidores } from "@/lib/comunicados/seguidores";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { listarProveedoresDirectorioQuerySchema } from "@/lib/validations/directorio.schema";
import { idVinculosSchema } from "@/lib/validations/vinculos.schema";

const querySchema = z.object({
  q: z.string().trim().max(100, { message: "La búsqueda no puede exceder los 100 caracteres" }).optional(),
  page: listarProveedoresDirectorioQuerySchema.shape.page,
  limit: listarProveedoresDirectorioQuerySchema.shape.limit,
});

const invitarSchema = z.strictObject({ seguimientoId: idVinculosSchema });

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const { q, page, limit } = querySchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { data, total, resumen } = await listarSeguidores(prisma, {
      proveedorTenantId: tenantId,
      q,
      page,
      limit,
    });
    return NextResponse.json({ ...createPaginationResponse(data, total, { page, limit }), resumen });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const { seguimientoId } = invitarSchema.parse(await req.json());
    const resultado = await invitarASerCliente(prisma, {
      proveedorTenantId: tenantId,
      seguimientoId: BigInt(seguimientoId),
    });
    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
