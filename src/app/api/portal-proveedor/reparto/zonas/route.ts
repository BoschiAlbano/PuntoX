/**
 * Zonas de reparto del proveedor (SPEC-PROV-007, D1, D9, §5.1, §5.2, R4, R7).
 *
 * - GET: listado paginado (`?q=&page=&limit=&incluirInactivos=`), una zona (`?Id=`) o las
 *   localidades ya usadas (`?localidades=ocupadas[&excluirZonaId=]`, para el modal de D9).
 * - POST `{ nombre, diasReparto, localidadIds }`; PATCH `{ id, ... }` reemplaza las localidades.
 * - DELETE `?Id=`: alterna la baja lógica (al desactivar libera las localidades);
 *   `&permanente=true` borra de verdad una zona ya desactivada y sin pedidos.
 *
 * El comercio sale siempre de la sesión: todo filtra por `TenantId` y un id ajeno es
 * "no existe". Una localidad está en una sola zona del comercio (R4): se controla antes
 * de escribir y el índice único `[TenantId, LocalidadId]` es la garantía final.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../../../prisma/generated/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { createError } from "@/lib/errors/types";
import { createPaginationResponse } from "@/lib/pagination";
import {
  crearZonaSchema,
  editarZonaSchema,
  listarZonasQuerySchema,
} from "@/lib/validations/reparto.schema";

const MENSAJE_NOMBRE_REPETIDO = "Ya hay una zona con ese nombre";
const MENSAJE_ZONA_CAMBIO =
  "La zona cambió mientras la modificabas; recargá y probá de nuevo";
/** Cuántas localidades en conflicto se nombran en el mensaje del 409. */
const MAX_LOCALIDADES_NOMBRADAS = 3;

/** Cliente de Prisma o transacción: las lecturas y escrituras de abajo sirven con los dos. */
type Db = Prisma.TransactionClient;

/** `select` de una zona con sus localidades (ordenadas por nombre). */
const SELECT_ZONA = {
  Id: true,
  Nombre: true,
  DiasReparto: true,
  EstaEliminado: true,
  Localidades: {
    orderBy: { Localidad: { Descripcion: "asc" } },
    select: {
      Localidad: {
        select: {
          Id: true,
          Descripcion: true,
          Departamento: {
            select: {
              Descripcion: true,
              Provincia: { select: { Descripcion: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ZonaRepartoSelect;

type ZonaLeida = Prisma.ZonaRepartoGetPayload<{ select: typeof SELECT_ZONA }>;

/**
 * Fila de una zona:
 * `{ id, nombre, diasReparto, localidades: [{ id, nombre, departamento, provincia }],
 * cantidadLocalidades, estaEliminado }`. `diasReparto`: 1 = lunes … 7 = domingo.
 */
function filaZona(z: ZonaLeida) {
  const localidades = z.Localidades.map((l) => ({
    id: Number(l.Localidad.Id),
    nombre: l.Localidad.Descripcion,
    departamento: l.Localidad.Departamento.Descripcion,
    provincia: l.Localidad.Departamento.Provincia.Descripcion,
  }));
  return {
    id: Number(z.Id),
    nombre: z.Nombre,
    diasReparto: [...z.DiasReparto].sort((a, b) => a - b),
    localidades,
    cantidadLocalidades: localidades.length,
    estaEliminado: z.EstaEliminado,
  };
}

/* ------------------------------ Controles ------------------------------ */

/** 400 si alguna de las localidades no existe en el catálogo global (o está dada de baja). */
async function assertLocalidadesExisten(db: Db, localidadIds: number[]) {
  if (localidadIds.length === 0) return;
  const existentes = await db.localidad.count({
    where: { Id: { in: localidadIds.map(BigInt) }, EstaEliminado: false },
  });
  if (existentes !== localidadIds.length) {
    throw createError.validation("Alguna de las localidades no existe");
  }
}

/** Localidades de `localidadIds` que ya están en otra zona del comercio (con el nombre de esa zona). */
async function localidadesEnOtraZona(
  db: Db,
  tenantId: bigint,
  localidadIds: number[],
  excluirZonaId?: bigint,
) {
  if (localidadIds.length === 0) return [];
  // Sin filtrar por baja: el índice único no la distingue, y una zona dada de baja no guarda localidades
  return db.zonaRepartoLocalidad.findMany({
    where: {
      TenantId: tenantId,
      LocalidadId: { in: localidadIds.map(BigInt) },
      ...(excluirZonaId !== undefined ? { ZonaId: { not: excluirZonaId } } : {}),
    },
    select: {
      Localidad: { select: { Descripcion: true } },
      Zona: { select: { Nombre: true } },
    },
  });
}

/** "Quilmes ya está en la zona Centro" (con varias, las primeras y cuántas más). */
function mensajeLocalidadesOcupadas(
  ocupadas: { Localidad: { Descripcion: string }; Zona: { Nombre: string } }[],
): string {
  const frases = ocupadas
    .slice(0, MAX_LOCALIDADES_NOMBRADAS)
    .map((o) => `${o.Localidad.Descripcion} ya está en la zona ${o.Zona.Nombre}`);
  const resto = ocupadas.length - frases.length;
  return resto > 0 ? `${frases.join("; ")}; y ${resto} más` : frases.join("; ");
}

/** 409 con los nombres reales si alguna localidad ya está en otra zona (R4). */
async function assertLocalidadesLibres(
  db: Db,
  tenantId: bigint,
  localidadIds: number[],
  excluirZonaId?: bigint,
) {
  const ocupadas = await localidadesEnOtraZona(db, tenantId, localidadIds, excluirZonaId);
  if (ocupadas.length > 0) throw createError.conflict(mensajeLocalidadesOcupadas(ocupadas));
}

/** 409 si ya hay otra zona activa con ese nombre (sin distinguir mayúsculas). */
async function assertNombreLibre(
  db: Db,
  tenantId: bigint,
  nombre: string,
  excluirZonaId?: bigint,
) {
  const repetida = await db.zonaReparto.findFirst({
    where: {
      TenantId: tenantId,
      EstaEliminado: false,
      Nombre: { equals: nombre, mode: "insensitive" },
      ...(excluirZonaId !== undefined ? { Id: { not: excluirZonaId } } : {}),
    },
    select: { Id: true },
  });
  if (repetida) throw createError.conflict(MENSAJE_NOMBRE_REPETIDO);
}

/** ¿Es la violación del índice único (P2002)? Otra operación ocupó la localidad entre medio. */
function esViolacionUnica(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Traduce el P2002 del índice `[TenantId, LocalidadId]` al mismo 409 del control previo:
 * vuelve a mirar quién ocupa las localidades pedidas, ya fuera de la transacción.
 */
async function traducirViolacionUnica(
  error: unknown,
  tenantId: bigint,
  localidadIds: number[],
  excluirZonaId?: bigint,
): Promise<unknown> {
  if (!esViolacionUnica(error)) return error;
  try {
    const ocupadas = await localidadesEnOtraZona(prisma, tenantId, localidadIds, excluirZonaId);
    if (ocupadas.length > 0) return createError.conflict(mensajeLocalidadesOcupadas(ocupadas));
  } catch {
    // Si la relectura falla, alcanza el mensaje genérico de abajo
  }
  return createError.conflict("Alguna de las localidades ya está en otra zona");
}

/* ------------------------------ GET ------------------------------ */

/**
 * GET:
 * - `?localidades=ocupadas[&excluirZonaId=]` → `{ data: [{ localidadId, zonaId, zonaNombre }] }`
 *   con las localidades ya usadas por las zonas del comercio (el modal las marca y no deja
 *   elegirlas); `excluirZonaId` deja afuera la zona que se está editando.
 * - `?Id=` → esa zona con sus localidades (404 si no es del comercio).
 * - Sin nada → `{ data, pagination }` con las zonas (`?q=` busca por nombre de zona o de
 *   localidad). Las desactivadas solo salen con `?incluirInactivos=true` (patrón de GenericCrud).
 */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const query = listarZonasQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams));

    if (query.localidades === "ocupadas") {
      const ocupadas = await prisma.zonaRepartoLocalidad.findMany({
        where: {
          TenantId,
          ...(query.excluirZonaId !== undefined
            ? { ZonaId: { not: BigInt(query.excluirZonaId) } }
            : {}),
        },
        select: { LocalidadId: true, ZonaId: true, Zona: { select: { Nombre: true } } },
        orderBy: { LocalidadId: "asc" },
      });
      return NextResponse.json({
        data: ocupadas.map((o) => ({
          localidadId: Number(o.LocalidadId),
          zonaId: Number(o.ZonaId),
          zonaNombre: o.Zona.Nombre,
        })),
      });
    }

    if (query.Id !== undefined) {
      const zona = await prisma.zonaReparto.findFirst({
        where: { Id: BigInt(query.Id), TenantId },
        select: SELECT_ZONA,
      });
      if (!zona) throw createError.notFound("Zona no encontrada");
      return NextResponse.json(filaZona(zona));
    }

    const where: Prisma.ZonaRepartoWhereInput = {
      TenantId,
      ...(query.incluirInactivos ? {} : { EstaEliminado: false }),
      ...(query.q
        ? {
            OR: [
              { Nombre: { contains: query.q, mode: "insensitive" } },
              {
                Localidades: {
                  some: {
                    Localidad: { Descripcion: { contains: query.q, mode: "insensitive" } },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const params = {
      page: query.page,
      limit: query.limit,
      skip: (query.page - 1) * query.limit,
    };
    const [total, zonas] = await Promise.all([
      prisma.zonaReparto.count({ where }),
      prisma.zonaReparto.findMany({
        where,
        orderBy: [{ Nombre: "asc" }, { Id: "asc" }],
        skip: params.skip,
        take: params.limit,
        select: SELECT_ZONA,
      }),
    ]);

    return NextResponse.json(createPaginationResponse(zonas.map(filaZona), total, params));
  } catch (error) {
    return handleError(error);
  }
}

/* ------------------------------ POST ------------------------------ */

/**
 * POST `{ nombre, diasReparto, localidadIds }` → 201 con la zona (forma de `filaZona`).
 * 400 si una localidad no existe; 409 si una localidad ya está en otra zona
 * ("Quilmes ya está en la zona Centro") o si hay otra zona activa con ese nombre.
 */
export async function POST(req: NextRequest) {
  let TenantId: bigint | undefined;
  let localidadIds: number[] = [];
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    TenantId = BigInt(tenantId);
    const tenant = TenantId;

    const input = crearZonaSchema.parse(await req.json().catch(() => null));
    localidadIds = input.localidadIds;

    const zona = await prisma.$transaction(async (tx) => {
      await assertNombreLibre(tx, tenant, input.nombre);
      await assertLocalidadesExisten(tx, input.localidadIds);
      await assertLocalidadesLibres(tx, tenant, input.localidadIds);

      return tx.zonaReparto.create({
        data: {
          TenantId: tenant,
          Nombre: input.nombre,
          DiasReparto: input.diasReparto,
          ...(input.localidadIds.length > 0
            ? {
                Localidades: {
                  createMany: {
                    data: input.localidadIds.map((id) => ({
                      TenantId: tenant,
                      LocalidadId: BigInt(id),
                    })),
                  },
                },
              }
            : {}),
        },
        select: SELECT_ZONA,
      });
    });

    return NextResponse.json(filaZona(zona), { status: 201 });
  } catch (error) {
    const traducido =
      TenantId !== undefined
        ? await traducirViolacionUnica(error, TenantId, localidadIds)
        : error;
    return handleError(traducido);
  }
}

/* ------------------------------ PATCH ------------------------------ */

/**
 * PATCH `{ id, nombre, diasReparto, localidadIds }` → 200 con la zona. Reemplaza las
 * localidades de la zona (borra y vuelve a crear) en una sola transacción. Una zona
 * desactivada no se edita: primero se reactiva (409). 404 si la zona no es del comercio.
 */
export async function PATCH(req: NextRequest) {
  let TenantId: bigint | undefined;
  let zonaId: bigint | undefined;
  let localidadIds: number[] = [];
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    TenantId = BigInt(tenantId);
    const tenant = TenantId;

    const input = editarZonaSchema.parse(await req.json().catch(() => null));
    zonaId = BigInt(input.id);
    const id = zonaId;
    localidadIds = input.localidadIds;

    const zona = await prisma.$transaction(async (tx) => {
      const actual = await tx.zonaReparto.findFirst({
        where: { Id: id, TenantId: tenant },
        select: { Id: true, EstaEliminado: true },
      });
      if (!actual) throw createError.notFound("Zona no encontrada");
      if (actual.EstaEliminado) {
        throw createError.conflict("La zona está desactivada: reactivala antes de editarla");
      }

      await assertNombreLibre(tx, tenant, input.nombre, id);
      await assertLocalidadesExisten(tx, input.localidadIds);
      await assertLocalidadesLibres(tx, tenant, input.localidadIds, id);

      await tx.zonaReparto.update({
        where: { Id: id },
        data: { Nombre: input.nombre, DiasReparto: input.diasReparto },
      });
      await tx.zonaRepartoLocalidad.deleteMany({ where: { ZonaId: id, TenantId: tenant } });
      if (input.localidadIds.length > 0) {
        await tx.zonaRepartoLocalidad.createMany({
          data: input.localidadIds.map((localidadId) => ({
            TenantId: tenant,
            ZonaId: id,
            LocalidadId: BigInt(localidadId),
          })),
        });
      }

      return tx.zonaReparto.findFirstOrThrow({
        where: { Id: id, TenantId: tenant },
        select: SELECT_ZONA,
      });
    });

    return NextResponse.json(filaZona(zona));
  } catch (error) {
    const traducido =
      TenantId !== undefined
        ? await traducirViolacionUnica(error, TenantId, localidadIds, zonaId)
        : error;
    return handleError(traducido);
  }
}

/* ------------------------------ DELETE ------------------------------ */

/**
 * DELETE `?Id=`: alterna la baja lógica.
 * - Desactivar → `{ success: true, id, estaEliminado: true, localidadesLiberadas }`: borra las
 *   localidades de la zona para que queden libres (§5.1).
 * - Reactivar → `{ success: true, id, estaEliminado: false, sinLocalidades: true }`: vuelve sin
 *   localidades (la UI avisa "Cargá sus localidades"). 409 si ya hay otra zona activa con su nombre.
 * - `&permanente=true` → `{ success: true, id }`: solo si ya estaba desactivada; 409 si hay
 *   pedidos que usan la zona (clave foránea `Restrict`).
 * Una zona ajena es un 404.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.REPARTO,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const { Id: idQuery } = listarZonasQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    if (idQuery === undefined) throw createError.validation("Id inválido");
    const id = BigInt(idQuery);
    const permanente = req.nextUrl.searchParams.get("permanente") === "true";

    const zona = await prisma.zonaReparto.findFirst({
      where: { Id: id, TenantId },
      select: { Id: true, Nombre: true, EstaEliminado: true },
    });
    if (!zona) throw createError.notFound("Zona no encontrada");

    if (permanente) {
      if (!zona.EstaEliminado) {
        throw createError.validation(
          "Primero tenés que desactivar la zona antes de eliminarla definitivamente",
        );
      }
      await ejecutarBorradoFisico(
        () => prisma.zonaReparto.deleteMany({ where: { Id: id, TenantId } }),
        "No se puede eliminar definitivamente: hay pedidos que usan esta zona.",
      );
      return NextResponse.json({ success: true, id: Number(id) });
    }

    // Reactivar no puede repetir el nombre de otra zona activa
    if (zona.EstaEliminado) await assertNombreLibre(prisma, TenantId, zona.Nombre, id);

    const desactivar = !zona.EstaEliminado;
    const liberadas = await prisma.$transaction(async (tx) => {
      // Condicional: si otra operación la cambió entre medio, no se pisa
      const { count } = await tx.zonaReparto.updateMany({
        where: { Id: id, TenantId, EstaEliminado: zona.EstaEliminado },
        data: { EstaEliminado: desactivar },
      });
      if (count === 0) throw createError.conflict(MENSAJE_ZONA_CAMBIO);
      if (!desactivar) return 0;
      const borradas = await tx.zonaRepartoLocalidad.deleteMany({
        where: { ZonaId: id, TenantId },
      });
      return borradas.count;
    });

    return NextResponse.json(
      desactivar
        ? { success: true, id: Number(id), estaEliminado: true, localidadesLiberadas: liberadas }
        : { success: true, id: Number(id), estaEliminado: false, sinLocalidades: true },
    );
  } catch (error) {
    return handleError(error);
  }
}
