/**
 * Clientes nuevos de la calle (SPEC-CALLE-004 D5). GET `?page=&limit=`: los que falta revisar.
 * PATCH `{ clienteId, accion: "REVISADA" }`.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createPaginationResponse } from "@/lib/pagination";
import { listarAltas, marcarRevisada } from "@/lib/preventa/altas";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { listarAltasSchema, revisarAltaSchema } from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const filtros = listarAltasSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { total, filas } = await listarAltas(BigInt(tenantId), filtros);
    return NextResponse.json(createPaginationResponse(filas, total, filtros));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const { clienteId } = revisarAltaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await marcarRevisada(BigInt(tenantId), clienteId));
  } catch (error) {
    return handleError(error);
  }
}
