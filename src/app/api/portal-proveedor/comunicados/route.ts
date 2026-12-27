/**
 * Comunicados del proveedor (SPEC-PROV-012: D5, D6, D8, D13).
 *
 * - GET: listado paginado (`?q=&estado=&tipo=`) o uno (`?Id=`), con métricas y el cupo de hoy.
 * - POST: crea un borrador.
 * - PATCH `{ id, accion }`: EDITAR, PROGRAMAR, ENVIAR, CANCELAR o RETIRAR.
 * - DELETE `?Id=`: borra un borrador (borrado real).
 *
 * El comercio sale siempre de la sesión (R7): un comunicado ajeno es un 404.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import {
  borrarBorrador,
  cancelarProgramado,
  crearBorrador,
  cupoDeHoy,
  editarComunicado,
  exigirManual,
  leerComunicado,
  listarComunicados,
  programarComunicado,
} from "@/lib/comunicados/comunicados";
import { enviarComunicado, retirarComunicado } from "@/lib/comunicados/envio";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import {
  borradorComunicadoSchema,
  filtrosComunicadosSchema,
  patchComunicadoSchema,
} from "@/lib/validations/comunicados.schema";
import { idVinculosSchema } from "@/lib/validations/vinculos.schema";

/** Enviar guarda los destinatarios y avisa por lotes dentro del pedido. */
export const maxDuration = 60;

/** Lee `?Id=`: `null` si no viene, 400 si no es un id. */
function idDeLaQuery(req: NextRequest): bigint | null {
  const crudo = req.nextUrl.searchParams.get("Id");
  if (!crudo) return null;
  const parsed = idVinculosSchema.safeParse(crudo);
  if (!parsed.success) throw createError.validation("Id inválido");
  return BigInt(parsed.data);
}

/** Con `?Id=`: `{ ...comunicado, cupo }`. Sin `Id`: `{ data, pagination, cupo }`. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const proveedorTenantId = BigInt(tenantId);

    const comunicadoId = idDeLaQuery(req);
    if (comunicadoId !== null) {
      const [comunicado, cupo] = await Promise.all([
        leerComunicado({ proveedorTenantId, comunicadoId }),
        cupoDeHoy(proveedorTenantId),
      ]);
      return NextResponse.json({ ...comunicado, cupo });
    }

    const query = req.nextUrl.searchParams;
    const filtros = filtrosComunicadosSchema.parse({
      estado: query.get("estado") || undefined,
      tipo: query.get("tipo") || undefined,
    });
    const params = parsePaginationParams(req);
    const [{ data, total }, cupo] = await Promise.all([
      listarComunicados({
        proveedorTenantId,
        q: query.get("q")?.trim(),
        ...filtros,
        skip: params.skip,
        limit: params.limit,
      }),
      cupoDeHoy(proveedorTenantId),
    ]);
    return NextResponse.json({ ...createPaginationResponse(data, total, params), cupo });
  } catch (error) {
    return handleError(error);
  }
}

/** Crea un borrador: 201 `{ id, estado }`. */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = borradorComunicadoSchema.parse(await req.json().catch(() => null));
    const creado = await crearBorrador({
      proveedorTenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
      datos,
    });
    return NextResponse.json(creado, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

/** `{ id, estado }`; al enviar suma `alcanzados` y `pendientes` (avisos que faltan crear). */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const body = patchComunicadoSchema.parse(await req.json().catch(() => null));
    const ids = { proveedorTenantId: BigInt(tenantId), comunicadoId: BigInt(body.id) };
    const id = Number(body.id);

    switch (body.accion) {
      case "EDITAR":
        return NextResponse.json({ id, estado: await editarComunicado(ids, body) });
      case "PROGRAMAR":
        await programarComunicado(ids, body.fecha);
        return NextResponse.json({ id, estado: "PROGRAMADO" });
      case "CANCELAR":
        await cancelarProgramado(ids);
        return NextResponse.json({ id, estado: "BORRADOR" });
      case "ENVIAR": {
        await exigirManual(ids);
        const resultado = await enviarComunicado(ids);
        return NextResponse.json({ id, estado: "ENVIADO", ...resultado });
      }
      case "RETIRAR":
        await retirarComunicado(ids);
        return NextResponse.json({ id, estado: "RETIRADO" });
    }
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMUNICADOS,
      tipoComercio: "PROVEEDOR",
    });
    const comunicadoId = idDeLaQuery(req);
    if (comunicadoId === null) throw createError.validation("Falta el Id del comunicado");
    await borrarBorrador({ proveedorTenantId: BigInt(tenantId), comunicadoId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
