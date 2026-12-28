/**
 * Cartera de la preventa (SPEC-CALLE-001 D6, D7, D10).
 *
 * - GET `?q=&page=&limit=&zonaId=&preventistaId=&localidadId=&dia=&sinAsignar=`: todos los
 *   clientes activos, tengan o no cartera. `?Id=` uno; `&soloIds=true` → `{ ids }` (hasta 2.000);
 *   `?opciones=localidades` → las localidades para el filtro.
 * - PATCH de un cliente `{ id, zonaVentaId, preventistaId, diasVisita, ... }`.
 * - PATCH masivo `{ ids, accion: "ASIGNAR" | "QUITAR", ... }`, todo o nada.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { hoyArgentina } from "@/lib/cuentaCorriente";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import {
  asignarCartera,
  editarCartera,
  idsDeCartera,
  listarCartera,
  localidadesDeCartera,
  quitarDeCartera,
} from "@/lib/preventa/cartera";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import {
  asignarCarteraSchema,
  editarCarteraSchema,
  listarCarteraSchema,
  quitarCarteraSchema,
} from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const filtros = listarCarteraSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    if (filtros.opciones === "localidades") {
      return NextResponse.json({ data: await localidadesDeCartera(BigInt(tenantId)) });
    }
    if (filtros.soloIds) {
      return NextResponse.json({ ids: await idsDeCartera(BigInt(tenantId), filtros) });
    }
    const { total, filas } = await listarCartera(BigInt(tenantId), filtros);
    if (filtros.Id !== undefined) {
      if (!filas[0]) throw createError.notFound("Cliente no encontrado");
      return NextResponse.json(filas[0]);
    }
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
    const TenantId = BigInt(tenantId);
    const body = await req.json().catch(() => null);
    const accion = body && typeof body === "object" ? body.accion : undefined;
    if (accion === "QUITAR") {
      const { ids } = quitarCarteraSchema.parse(body);
      return NextResponse.json(await quitarDeCartera(TenantId, ids));
    }
    if (accion !== undefined) {
      const input = asignarCarteraSchema.parse(body);
      return NextResponse.json(await asignarCartera(TenantId, input, hoyArgentina()));
    }
    await editarCartera(TenantId, editarCarteraSchema.parse(body), hoyArgentina());
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleError(error);
  }
}
