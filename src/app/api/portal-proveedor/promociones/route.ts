/**
 * Promociones del proveedor (SPEC-PROV-013: D1, D10, D13).
 *
 * - GET: listado paginado (`?q=&estado=&sortBy=&sortOrder=`) o una (`?Id=`), con estado y resultados.
 *   Con `?Id=` suma `listaPrecio` y, por artículo, `precioLista`, `nombreUnidadVenta` y `publicado`.
 * - POST: crea una promoción.
 * - PATCH `{ Id, accion }`: EDITAR, PAUSAR, REANUDAR o TERMINAR (vale hasta hoy a las 23:59).
 * - DELETE `?Id=`: baja lógica; 409 si ya tiene pedidos.
 *
 * Con `avisarEl` se programa el aviso a los seguidores (D11); si es para hoy, sale después de
 * guardar y `aviso` dice cómo quedó. Sin cupo ese día, 429 y no se guarda nada.
 *
 * El comercio sale siempre de la sesión (R8): una promoción ajena es un 404.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { completarAviso } from "@/lib/promociones/aviso";
import {
  borrarPromocion,
  cambiarPromocion,
  crearPromocion,
  editarPromocion,
  enTransaccion,
  leerPromocion,
  listarPromociones,
} from "@/lib/promociones/promociones";
import {
  filtrosPromocionesSchema,
  patchPromocionSchema,
  promocionSchema,
} from "@/lib/validations/promociones.schema";
import { idVinculosSchema } from "@/lib/validations/vinculos.schema";

/** El aviso para hoy se manda dentro del pedido, como en Comunicados. */
export const maxDuration = 60;

/** Lee `?Id=`: `null` si no viene, 400 si no es un id. */
function idDeLaQuery(req: NextRequest): bigint | null {
  const crudo = req.nextUrl.searchParams.get("Id");
  if (!crudo) return null;
  const parsed = idVinculosSchema.safeParse(crudo);
  if (!parsed.success) throw createError.validation("Id inválido");
  return BigInt(parsed.data);
}

/** Con `?Id=`: la promoción. Sin `Id`: `{ data, pagination }`. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const proveedorTenantId = BigInt(tenantId);

    const promocionId = idDeLaQuery(req);
    if (promocionId !== null) {
      return NextResponse.json(await leerPromocion({ proveedorTenantId, promocionId }));
    }

    const query = req.nextUrl.searchParams;
    const filtros = filtrosPromocionesSchema.parse({
      estado: query.get("estado") || undefined,
      sortBy: query.get("sortBy") || undefined,
      sortOrder: query.get("sortOrder") || undefined,
    });
    const params = parsePaginationParams(req);
    const { data, total } = await listarPromociones({
      proveedorTenantId,
      q: query.get("q")?.trim(),
      ...filtros,
      skip: params.skip,
      limit: params.limit,
    });
    return NextResponse.json(createPaginationResponse(data, total, params));
  } catch (error) {
    return handleError(error);
  }
}

/** 201 `{ Id, estado, aviso }`; `aviso` es `null` si no hay. */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = promocionSchema.parse(await req.json().catch(() => null));
    const proveedorTenantId = BigInt(tenantId);
    const { id, estado, aviso } = await enTransaccion(proveedorTenantId, (tx) =>
      crearPromocion(tx, { proveedorTenantId, usuarioId: BigInt(usuarioId), datos }),
    );
    return NextResponse.json(
      { Id: Number(id), estado, aviso: await completarAviso(proveedorTenantId, aviso) },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

/** `{ Id, estado, aviso }`. */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const body = patchPromocionSchema.parse(await req.json().catch(() => null));
    const proveedorTenantId = BigInt(tenantId);
    const ids = { proveedorTenantId, promocionId: BigInt(body.Id) };
    const { id, estado, aviso } = await enTransaccion(proveedorTenantId, (tx) =>
      body.accion === "EDITAR"
        ? editarPromocion(tx, { ...ids, usuarioId: BigInt(usuarioId) }, body)
        : cambiarPromocion(tx, ids, body.accion),
    );
    return NextResponse.json({
      Id: Number(id),
      estado,
      aviso: await completarAviso(proveedorTenantId, aviso),
    });
  } catch (error) {
    return handleError(error);
  }
}

/** `{ success: true, Id }`. */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const promocionId = idDeLaQuery(req);
    if (promocionId === null) throw createError.validation("Falta el Id de la promoción");
    const proveedorTenantId = BigInt(tenantId);
    await enTransaccion(proveedorTenantId, (tx) =>
      borrarPromocion(tx, { proveedorTenantId, promocionId }),
    );
    return NextResponse.json({ success: true, Id: Number(promocionId) });
  } catch (error) {
    return handleError(error);
  }
}
