/**
 * Zonas de venta (SPEC-CALLE-001 D5, D7).
 *
 * - GET: `?q=&page=&limit=&incluirInactivos=` (listado) o `?Id=` (una).
 * - POST y PATCH `{ [id], nombre, diasVisita, preventistaId, zonaRepartoId }`. El PATCH no toca a
 *   los clientes: devuelve `cambios` para preguntar si se les pasan.
 * - PATCH `{ id, accion: "REASIGNAR_CLIENTES", preventista, dias, diasAnteriores,
 *   incluirDiasPropios }` → `{ conPreventista, conDias }`.
 * - DELETE `?Id=`: alterna la baja; `&permanente=true` borra (409 si tiene clientes).
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import {
  alternarZona,
  borrarZona,
  crearZona,
  editarZona,
  listarZonas,
  obtenerZona,
  reasignarClientes,
} from "@/lib/preventa/zonas";
import {
  crearZonaVentaSchema,
  editarZonaVentaSchema,
  listarZonasVentaSchema,
  reasignarZonaSchema,
} from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const query = listarZonasVentaSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    if (query.Id !== undefined) {
      return NextResponse.json(await obtenerZona(BigInt(tenantId), query.Id));
    }
    const { total, filas } = await listarZonas(BigInt(tenantId), query);
    return NextResponse.json(createPaginationResponse(filas, total, query));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const input = crearZonaVentaSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(await crearZona(BigInt(tenantId), input), { status: 201 });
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
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && "accion" in body) {
      const input = reasignarZonaSchema.parse(body);
      return NextResponse.json(await reasignarClientes(BigInt(tenantId), input));
    }
    const { id, ...input } = editarZonaVentaSchema.parse(body);
    return NextResponse.json(await editarZona(BigInt(tenantId), id, input));
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const { Id } = listarZonasVentaSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
    if (Id === undefined) throw createError.validation("Id inválido");
    if (req.nextUrl.searchParams.get("permanente") === "true") {
      await borrarZona(BigInt(tenantId), Id);
      return NextResponse.json({ success: true, id: Id });
    }
    return NextResponse.json({ success: true, ...(await alternarZona(BigInt(tenantId), Id)) });
  } catch (error) {
    return handleError(error);
  }
}
