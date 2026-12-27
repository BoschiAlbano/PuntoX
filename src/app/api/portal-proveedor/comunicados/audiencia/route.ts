/**
 * "Le llega a N tiendas" (SPEC-PROV-012 D4). Usa la misma función que el envío, así el número
 * que se muestra es el que sale (PD4). No escribe nada: por eso pide permiso de lectura.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { resolverAudiencia } from "@/lib/comunicados/audiencia";
import { validarRefsAudiencia } from "@/lib/comunicados/comunicados";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { vistaAudienciaSchema } from "@/lib/validations/comunicados.schema";

/**
 * `{ tiendas, clientes }`: solo cantidades, nunca qué tiendas son. Al aviso de una promoción le
 * corresponde `clientes`: es el mismo filtro que aplica el envío (SPEC-PROV-013 D11).
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const body = vistaAudienciaSchema.parse(await req.json().catch(() => null));
    const p = {
      proveedorTenantId: BigInt(tenantId),
      tipo: body.tipo,
      audiencia: body.audiencia,
      refIds: body.refIds.map(BigInt),
    };
    await validarRefsAudiencia(prisma, p);
    const tiendas = await resolverAudiencia(prisma, p);
    return NextResponse.json({
      tiendas: tiendas.length,
      clientes: tiendas.filter((t) => t.esCliente).length,
    });
  } catch (error) {
    return handleError(error);
  }
}
