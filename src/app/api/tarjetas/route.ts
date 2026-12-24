import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse, parsePaginationParams } from "@/lib/pagination";
import { crearTarjetaSchema, editarTarjetaSchema } from "@/lib/validations/catalogoPago.schema";

/**
 * Etiquetas de tarjeta del comercio (SPEC-PAGO-001 P07): texto libre, no
 * necesariamente una marca. Son opcionales: un pago con tarjeta no las necesita.
 */

async function assertNombreLibre(TenantId: bigint, nombre: string, exceptoId?: bigint) {
  const repetida = await prisma.tarjeta.findFirst({
    where: {
      TenantId,
      EstaEliminado: false,
      Descripcion: { equals: nombre, mode: "insensitive" },
      ...(exceptoId ? { NOT: { Id: exceptoId } } : {}),
    },
    select: { Id: true },
  });
  if (repetida) throw createError.conflict(`Ya existe una tarjeta activa con el nombre "${nombre}"`);
}

async function buscarPropia(Id: bigint, TenantId: bigint) {
  const tarjeta = await prisma.tarjeta.findFirst({ where: { Id, TenantId } });
  if (!tarjeta) throw createError.notFound("Tarjeta no encontrada");
  return tarjeta;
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
      ...(q ? { Descripcion: { contains: q, mode: "insensitive" as const } } : {}),
    };
    const [total, tarjetas] = await Promise.all([
      prisma.tarjeta.count({ where }),
      prisma.tarjeta.findMany({
        where,
        orderBy: [{ EstaEliminado: "asc" }, { Descripcion: "asc" }, { Id: "asc" }],
        skip,
        take: limit,
        select: { Id: true, Descripcion: true, EstaEliminado: true },
      }),
    ]);
    const data = tarjetas.map((t) => ({ ...t, Id: Number(t.Id) }));
    return NextResponse.json(createPaginationResponse(data, total, { page, limit }));
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const datos = crearTarjetaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    await assertNombreLibre(TenantId, datos.Descripcion);
    const creada = await prisma.tarjeta.create({
      data: { TenantId, Descripcion: datos.Descripcion, EstaEliminado: false },
      select: { Id: true, Descripcion: true, EstaEliminado: true },
    });
    return NextResponse.json({ ...creada, Id: Number(creada.Id) }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({ req, permission: SET_PERMISSIONS.CONFIGURACION });
    const datos = editarTarjetaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    const Id = BigInt(datos.Id);
    const actual = await buscarPropia(Id, TenantId);
    if (!actual.EstaEliminado) await assertNombreLibre(TenantId, datos.Descripcion, Id);
    const editada = await prisma.tarjeta.update({
      where: { Id, TenantId },
      data: { Descripcion: datos.Descripcion },
      select: { Id: true, Descripcion: true, EstaEliminado: true },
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
    if (!/^[1-9]\d{0,17}$/.test(idParam)) throw createError.validation("Id de tarjeta inválido");
    const TenantId = BigInt(tenantId);
    const Id = BigInt(idParam);
    const actual = await buscarPropia(Id, TenantId);

    if (params.get("permanente") === "true") {
      if (!actual.EstaEliminado) {
        throw createError.validation("Primero tenés que desactivar la tarjeta antes de eliminarla");
      }
      await ejecutarBorradoFisico(
        () => prisma.tarjeta.delete({ where: { Id, TenantId } }),
        "No se puede eliminar: la tarjeta tiene pagos registrados.",
      );
    } else {
      if (actual.EstaEliminado) await assertNombreLibre(TenantId, actual.Descripcion, Id);
      await prisma.tarjeta.update({
        where: { Id, TenantId },
        data: { EstaEliminado: !actual.EstaEliminado },
      });
    }
    return NextResponse.json({ success: true, Id: Number(Id) });
  } catch (error) {
    return handleError(error);
  }
}
