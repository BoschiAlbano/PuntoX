import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import {
  createRubroSchema,
  updateRubroSchema,
} from "@/lib/validations/rubro.schema";

import {
  parsePaginationParams,
  createPaginationResponse,
} from "@/lib/pagination";
import { handleError } from "@/lib/errors/handler";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { assertDescripcionNoRepetida, assertEdicionNoRepetida } from "@/lib/catalogos/descripcionRepetida";
import { errorRubroConProductos, resumenActivosDelRubro } from "@/lib/proveedor/bajaRubro";
import { Prisma } from "../../../../prisma/generated/prisma";

/**
 * Un proveedor no puede dar de baja un rubro con productos activos por estos caminos:
 * 409 `RUBRO_CON_PRODUCTOS`. Se resuelve con `portal-proveedor/rubros/baja`. Una tienda no cambia.
 */
async function frenarBajaConProductos(
  tipoComercio: string | undefined,
  tenantId: number,
  rubroId: number | bigint,
): Promise<void> {
  if (tipoComercio !== "PROVEEDOR") return;
  const resumen = await resumenActivosDelRubro(prisma, tenantId, rubroId);
  if (resumen) throw errorRubroConProductos(resumen);
}

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PRODUCTOS, // Permiso de productos para rubros
    });

    const search = req.nextUrl.searchParams.get("q")?.trim() || "";
    const limitParam = req.nextUrl.searchParams.get("limit");
    const incluirInactivos =
      req.nextUrl.searchParams.get("incluirInactivos") === "true";

    const where: Prisma.RubroWhereInput = {
      TenantId: BigInt(tenantId),
      ...(incluirInactivos ? {} : { EstaEliminado: false }),
    };

    if (search) {
      where.Descripcion = { contains: search, mode: "insensitive" };
    }

    // 1. Obtener Total
    const total = await prisma.rubro.count({ where });

    // 2. Si no hay límite, devolver todo
    if (!limitParam) {
      const rubrosRaw = await prisma.rubro.findMany({
        where,
        select: {
          Id: true,
          Descripcion: true,
          EstaEliminado: true,
          _count: { select: { Articulo: true } },
          CategoriaMarketplace: {
            where: { TenantId: BigInt(tenantId) },
            select: { CategoriaMarketplaceId: true },
          },
        },
        orderBy: {
          Descripcion: "asc",
        },
      });

      const rubros = rubrosRaw.map((r) => ({
        Id: Number(r.Id),
        Descripcion: r.Descripcion,
        EstaEliminado: r.EstaEliminado,
        CantidadProductos: r._count.Articulo,
        CategoriaId: r.CategoriaMarketplace[0]
          ? Number(r.CategoriaMarketplace[0].CategoriaMarketplaceId)
          : null,
      }));

      return NextResponse.json(
        {
          data: rubros,
          pagination: {
            page: 1,
            limit: total > 0 ? total : 1,
            total,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
        { status: 200 },
      );
    }

    // 3. Paginación normal
    const pagination = parsePaginationParams(req);

    const rubrosRaw = await prisma.rubro.findMany({
      where,
      select: {
        Id: true,
        Descripcion: true,
        EstaEliminado: true,
        _count: { select: { Articulo: true } },
      },
      orderBy: {
        Descripcion: "asc",
      },
      skip: pagination.skip,
      take: pagination.limit,
    });

    const rubros = rubrosRaw.map((r) => ({
      Id: Number(r.Id),
      Descripcion: r.Descripcion,
      EstaEliminado: r.EstaEliminado,
      CantidadProductos: r._count.Articulo,
    }));

    // 4. Formatear Respuesta
    const response = createPaginationResponse(rubros, total, pagination);

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS,
    });

    const body = await req.json();

    // Validar el body con Zod
    const validatedData = createRubroSchema.parse(body);

    // Sin nombres repetidos (si hay uno desactivado, se sugiere reactivarlo)
    await assertDescripcionNoRepetida(
      "rubro",
      BigInt(tenantId),
      validatedData.Descripcion,
      { avisarInactivas: true },
    );

    // Crear el rubro con datos validados
    const rubro = await prisma.rubro.create({
      data: {
        Descripcion: validatedData.Descripcion,
        EstaEliminado: validatedData.EstaEliminado,
        TenantId: BigInt(tenantId),
      },
    });

    return NextResponse.json(
      {
        ...rubro,
        Id: Number(rubro.Id),
        TenantId: tenantId,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { tenantId, tipoComercio } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS,
    });

    const idParam =
      req.nextUrl.searchParams.get("Id") ?? req.nextUrl.searchParams.get("id");
    const rubroId = idParam ? Number(idParam) : NaN;
    const permanente = req.nextUrl.searchParams.get("permanente") === "true";

    if (!Number.isInteger(rubroId)) {
      return NextResponse.json(
        { error: "Id de rubro invalido" },
        { status: 400 },
      );
    }

    const tenantIdBigInt = BigInt(tenantId);

    const rubroActual = await prisma.rubro.findUnique({
      where: { Id: rubroId, TenantId: tenantIdBigInt },
      select: { EstaEliminado: true, Descripcion: true },
    });

    if (!rubroActual) {
      return NextResponse.json(
        { error: "Rubro no encontrado" },
        { status: 404 },
      );
    }

    if (permanente) {
      if (!rubroActual.EstaEliminado) {
        return NextResponse.json(
          {
            error:
              "Primero tenés que desactivar el rubro antes de eliminarlo definitivamente",
          },
          { status: 400 },
        );
      }

      await ejecutarBorradoFisico(
        () =>
          prisma.rubro.delete({
            where: { Id: rubroId, TenantId: tenantIdBigInt },
          }),
        "No se puede eliminar definitivamente: el rubro tiene productos asociados.",
      );

      return NextResponse.json(
        { success: true, Id: rubroId },
        { status: 200 },
      );
    }

    // Toggle: invertir el estado. Dar de baja frena si un proveedor tiene productos activos.
    if (!rubroActual.EstaEliminado) {
      await frenarBajaConProductos(tipoComercio, tenantId, rubroId);
    }
    // Reactivar no puede repetir uno activo.
    if (rubroActual.EstaEliminado) {
      await assertDescripcionNoRepetida(
        "rubro",
        tenantIdBigInt,
        rubroActual.Descripcion,
        { excluirId: BigInt(rubroId) },
      );
    }
    const rubroActualizado = await prisma.rubro.update({
      where: { Id: rubroId, TenantId: tenantIdBigInt },
      data: { EstaEliminado: !rubroActual.EstaEliminado },
      select: { Id: true },
    });

    return NextResponse.json(
      { success: true, Id: Number(rubroActualizado.Id) },
      { status: 200 },
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, tipoComercio } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PRODUCTOS,
    });

    const body = await req.json();

    // Validar el body con Zod
    const validatedData = updateRubroSchema.parse(body);

    const tenantIdBigInt = BigInt(tenantId);

    if (validatedData.EstaEliminado === true) {
      await frenarBajaConProductos(tipoComercio, tenantId, validatedData.Id);
    }

    // Sin nombres repetidos (renombrar o reactivar); 404 si no existe
    await assertEdicionNoRepetida(
      "rubro",
      tenantIdBigInt,
      BigInt(validatedData.Id),
      validatedData,
    );

    // Actualizar rubro
    const rubro = await prisma.rubro.update({
      where: {
        Id: BigInt(validatedData.Id),
        TenantId: tenantIdBigInt,
      },
      data: {
        Descripcion: validatedData.Descripcion,
        EstaEliminado: validatedData.EstaEliminado,
      },
    });

    return NextResponse.json(
      {
        ...rubro,
        Id: Number(rubro.Id),
        TenantId: tenantId,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
