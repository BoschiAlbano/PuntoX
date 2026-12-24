import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { crearPlataformaSchema, editarPlataformaSchema } from "@/lib/validations/catalogoPago.schema";

/**
 * Plataformas de pago del comercio (SPEC-PAGO-001 P04): anotación manual, sin
 * integración. Renombrar no cambia los pagos anteriores: guardan su propio nombre.
 */

/** El índice único parcial lo garantiza; esto da un mensaje claro. */
async function assertNombreLibre(TenantId: bigint, nombre: string, exceptoId?: bigint) {
  const repetida = await prisma.plataformaPago.findFirst({
    where: {
      TenantId,
      EstaEliminado: false,
      Nombre: { equals: nombre, mode: "insensitive" },
      ...(exceptoId ? { NOT: { Id: exceptoId } } : {}),
    },
    select: { Id: true },
  });
  if (repetida) throw createError.conflict(`Ya existe una plataforma activa con el nombre "${nombre}"`);
}

async function buscarPropia(Id: bigint, TenantId: bigint) {
  const plataforma = await prisma.plataformaPago.findFirst({ where: { Id, TenantId } });
  if (!plataforma) throw createError.notFound("Plataforma no encontrada");
  return plataforma;
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: GET_PERMISSIONS.CONFIGURACION });
    const params = req.nextUrl.searchParams;
    const q = params.get("q")?.trim();
    const { page, limit, skip } = parsePaginationParams(req);
    const where = {
      TenantId: BigInt(tenantId),
      ...(params.get("incluirInactivos") === "true" ? {} : { EstaEliminado: false }),
      ...(q ? { Nombre: { contains: q, mode: "insensitive" as const } } : {}),
    };
    const [total, plataformas] = await Promise.all([
      prisma.plataformaPago.count({ where }),
      prisma.plataformaPago.findMany({
        where,
        orderBy: [{ EstaEliminado: "asc" }, { Nombre: "asc" }, { Id: "asc" }],
        skip,
        take: limit,
        select: { Id: true, Nombre: true, Descripcion: true, EstaEliminado: true },
      }),
    ]);
    const data = plataformas.map((p) => ({ ...p, Id: Number(p.Id) }));
    return NextResponse.json(createPaginationResponse(data, total, { page, limit }));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const datos = crearPlataformaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    await assertNombreLibre(TenantId, datos.Nombre);
    const creada = await prisma.plataformaPago.create({
      data: { TenantId, Nombre: datos.Nombre, Descripcion: datos.Descripcion ?? null },
      select: { Id: true, Nombre: true, Descripcion: true, EstaEliminado: true },
    });
    return NextResponse.json({ ...creada, Id: Number(creada.Id) }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const datos = editarPlataformaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    const Id = BigInt(datos.Id);
    const actual = await buscarPropia(Id, TenantId);
    if (!actual.EstaEliminado) await assertNombreLibre(TenantId, datos.Nombre, Id);
    const editada = await prisma.plataformaPago.update({
      where: { Id, TenantId },
      data: { Nombre: datos.Nombre, Descripcion: datos.Descripcion },
      select: { Id: true, Nombre: true, Descripcion: true, EstaEliminado: true },
    });
    return NextResponse.json({ ...editada, Id: Number(editada.Id) });
  } catch (error) {
    return handleError(error);
  }
}

/** Activa o desactiva. Con `permanente=true` borra, si está desactivada y sin pagos. */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const params = req.nextUrl.searchParams;
    const idParam = params.get("Id") ?? "";
    if (!/^[1-9]\d{0,17}$/.test(idParam)) throw createError.validation("Id de plataforma inválido");
    const TenantId = BigInt(tenantId);
    const Id = BigInt(idParam);
    const actual = await buscarPropia(Id, TenantId);

    if (params.get("permanente") === "true") {
      if (!actual.EstaEliminado) {
        throw createError.validation("Primero tenés que desactivar la plataforma antes de eliminarla");
      }
      await ejecutarBorradoFisico(
        () => prisma.plataformaPago.delete({ where: { Id, TenantId } }),
        "No se puede eliminar: la plataforma tiene pagos registrados.",
      );
    } else {
      if (actual.EstaEliminado) await assertNombreLibre(TenantId, actual.Nombre, Id);
      await prisma.plataformaPago.update({
        where: { Id, TenantId },
        data: { EstaEliminado: !actual.EstaEliminado },
      });
    }
    return NextResponse.json({ success: true, Id: Number(Id) });
  } catch (error) {
    return handleError(error);
  }
}
