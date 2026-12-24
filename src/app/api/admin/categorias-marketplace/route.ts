import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "../../../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { ejecutarBorradoFisico } from "@/lib/errors/hardDelete";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import {
  RUTA_CATEGORIAS,
  calcularAlcance,
  mensajeCategoriaNoDisponible,
  type RelacionConPublicas,
} from "@/lib/marketplace/categorias";
import { conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";

/**
 * Categorías del Marketplace: lista común, administrada solo por el superadmin
 * (SPEC-PROV-011, A1).
 *
 * - GET: lista (con relaciones), una categoría (`?Id=`) o su alcance (`?Id=&impacto=true`).
 * - POST: alta. PATCH: renombrar / reordenar, o `{ accion: "REASIGNAR" }`.
 * - DELETE: alterna deshabilitar / rehabilitar (`?reemplazoId=` reasigna al deshabilitar);
 *   con `&permanente=true`, borrado real solo si está deshabilitada y sin relaciones.
 *
 * Deshabilitar, rehabilitar, reasignar y borrar corren en una transacción con el lock
 * global G exclusivo. Los avisos y la auditoría van después del commit y nunca lanzan.
 */

const idSchema = z
  .string({ message: "Id inválido" })
  .regex(/^\d{1,15}$/, "Id inválido")
  .transform((v) => BigInt(v));

const idBodySchema = z
  .union([z.number().int().positive(), z.string().regex(/^\d{1,15}$/)], { message: "Id inválido" })
  .transform((v) => BigInt(v));

const nombreSchema = z
  .string({ message: "El nombre es obligatorio" })
  .trim()
  .min(1, "El nombre es obligatorio")
  .max(80, "El nombre no puede superar los 80 caracteres");

const ordenSchema = z.number().int("El orden debe ser entero").min(0).max(10_000);

const crearSchema = z.object({ Nombre: nombreSchema, Orden: ordenSchema.optional() });

const editarSchema = z.object({
  Id: idBodySchema,
  Nombre: nombreSchema.optional(),
  Orden: ordenSchema.optional(),
});

const reasignarSchema = z.object({
  Id: idBodySchema,
  accion: z.literal("REASIGNAR"),
  reemplazoId: idBodySchema,
});

const NO_AUTORIZADO = () => NextResponse.json({ error: "No autorizado" }, { status: 403 });

/** Cliente de lectura: la transacción o Prisma. */
type Db = Prisma.TransactionClient;

/**
 * Relaciones rubro → categoría de una categoría, con sus publicaciones públicas
 * (`PUBLICA`, no quitadas, de un artículo no dado de baja).
 */
async function leerRelaciones(db: Db, categoriaId: bigint) {
  const relaciones = await db.rubroCategoriaMarketplace.findMany({
    where: { CategoriaMarketplaceId: categoriaId },
    select: { TenantId: true, RubroId: true },
  });
  const rubroIds = relaciones.map((r) => r.RubroId);
  const porRubro = new Map<string, number>();
  if (rubroIds.length > 0) {
    const grupos = await db.articulo.groupBy({
      by: ["RubroId"],
      where: {
        RubroId: { in: rubroIds },
        EstaEliminado: false,
        Publicacion: { is: { Visibilidad: "PUBLICA", EstaEliminado: false } },
      },
      _count: { _all: true },
    });
    for (const g of grupos) porRubro.set(String(g.RubroId), g._count._all);
  }
  const conPublicas: RelacionConPublicas[] = relaciones.map((r) => ({
    tenantId: r.TenantId,
    rubroId: r.RubroId,
    publicacionesPublicas: porRubro.get(String(r.RubroId)) ?? 0,
  }));
  return { relaciones, alcance: calcularAlcance(conPublicas) };
}

/** Lee la categoría de reemplazo dentro de la transacción: tiene que seguir habilitada. */
async function exigirReemplazoHabilitado(db: Db, reemplazoId: bigint) {
  const reemplazo = await db.categoriaMarketplace.findFirst({
    where: { Id: reemplazoId, EstaEliminado: false },
    select: { Id: true, Nombre: true },
  });
  if (!reemplazo) throw createError.validation(mensajeCategoriaNoDisponible());
  return reemplazo;
}

/** Reasigna todas las relaciones con UNA `updateMany`; si el conteo no coincide, revierte todo. */
async function reasignarRelaciones(
  db: Db,
  desdeId: bigint,
  haciaId: bigint,
  esperadas: number,
) {
  if (esperadas === 0) return;
  const { count } = await db.rubroCategoriaMarketplace.updateMany({
    where: { CategoriaMarketplaceId: desdeId },
    data: { CategoriaMarketplaceId: haciaId },
  });
  if (count !== esperadas) {
    throw createError.conflict(
      "Las relaciones cambiaron mientras se reasignaban. No se aplicó nada; volvé a intentar.",
      { motivo: "CONCURRENCIA" },
    );
  }
}

/**
 * Aviso a los administradores de cada comercio afectado (mejor esfuerzo, deduplicado por
 * destinatario). Cada comercio cae en un solo conjunto:
 * - nuevo: se generó al menos un aviso nuevo;
 * - pendiente: no hubo avisos nuevos y ya tenía un aviso pendiente sin leer (no es "leído");
 * - fallo: hubo un error al generarlo, o no había a quién avisar.
 */
async function avisarComercios(tenantIds: bigint[], categoria: { Id: bigint; Nombre: string }) {
  const nuevos: bigint[] = [];
  const pendientes: bigint[] = [];
  const fallidos: bigint[] = [];
  for (const tenantId of tenantIds) {
    try {
      const res = await notificarAdministradores(
        tenantId,
        {
          tipo: "WARNING",
          titulo: "Categoría del Marketplace deshabilitada",
          mensaje: `La categoría «${categoria.Nombre}» fue deshabilitada. Elegí otra para tus rubros en Portal → Categorías para que tus productos públicos sigan apareciendo.`,
          accionUrl: RUTA_CATEGORIAS,
          entidadTipo: "CATEGORIA_MKT",
          entidadId: String(categoria.Id),
        },
        { deduplicar: true },
      );
      if (res.creadas > 0) nuevos.push(tenantId);
      else if (res.omitidas > 0 && res.fallidas === 0) pendientes.push(tenantId);
      else fallidos.push(tenantId);
    } catch {
      fallidos.push(tenantId);
    }
  }
  return { nuevos, pendientes, fallidos };
}

const numeros = (ids: bigint[]) => ids.map(Number);

/** Forma de respuesta de una categoría (el Id sale como número). */
const dto = (c: { Id: bigint; Nombre: string; Orden: number; EstaEliminado: boolean }) => ({
  Id: Number(c.Id),
  Nombre: c.Nombre,
  Orden: c.Orden,
  EstaEliminado: c.EstaEliminado,
});

/** GET: lista, una categoría o el alcance (`impacto=true`). */
export async function GET(req: NextRequest) {
  try {
    const { isSuperAdmin } = await getAuthContext({ req });
    if (!isSuperAdmin) return NO_AUTORIZADO();

    const sp = req.nextUrl.searchParams;
    const idParam = sp.get("Id");
    const impacto = sp.get("impacto") === "true";

    if (impacto && !idParam) throw createError.validation("Falta el Id de la categoría");

    if (!idParam) {
      const categorias = await prisma.categoriaMarketplace.findMany({
        orderBy: [{ Orden: "asc" }, { Nombre: "asc" }],
        select: {
          Id: true,
          Nombre: true,
          Orden: true,
          EstaEliminado: true,
          _count: { select: { Rubros: true } },
        },
      });
      return NextResponse.json({
        data: categorias.map((c) => ({
          ...dto(c),
          relaciones: c._count.Rubros,
        })),
      });
    }

    const id = idSchema.parse(idParam);
    const categoria = await prisma.categoriaMarketplace.findUnique({
      where: { Id: id },
      select: { Id: true, Nombre: true, Orden: true, EstaEliminado: true },
    });
    if (!categoria) throw createError.notFound("Categoría no encontrada");
    if (!impacto) return NextResponse.json(dto(categoria));

    // Habilitada: lo que se afectaría. Deshabilitada: lo pendiente (rubros que siguen apuntando).
    const { alcance } = await leerRelaciones(prisma as unknown as Db, id);
    return NextResponse.json({
      deshabilitada: categoria.EstaEliminado,
      rubros: alcance.rubros,
      comercios: alcance.comercios,
      publicacionesPublicas: alcance.publicacionesPublicas,
    });
  } catch (error) {
    return handleError(error);
  }
}

/** POST: alta de una categoría (el orden por defecto la deja al final). */
export async function POST(req: NextRequest) {
  try {
    const { isSuperAdmin } = await getAuthContext({ req });
    if (!isSuperAdmin) return NO_AUTORIZADO();

    const body = crearSchema.parse(await req.json().catch(() => ({})));
    const repetida = await prisma.categoriaMarketplace.findFirst({
      where: { Nombre: { equals: body.Nombre, mode: "insensitive" } },
      select: { Id: true },
    });
    if (repetida) throw createError.conflict("Ya existe una categoría con ese nombre");

    let orden = body.Orden;
    if (orden === undefined) {
      const max = await prisma.categoriaMarketplace.aggregate({ _max: { Orden: true } });
      orden = (max._max.Orden ?? 0) + 1;
    }
    const creada = await prisma.categoriaMarketplace.create({
      data: { Nombre: body.Nombre, Orden: orden },
    });
    return NextResponse.json(dto(creada), { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

/** PATCH: renombrar / reordenar, o `REASIGNAR` lo pendiente de una categoría deshabilitada. */
export async function PATCH(req: NextRequest) {
  try {
    const { isSuperAdmin, usuarioId, tenantId } = await getAuthContext({ req });
    if (!isSuperAdmin) return NO_AUTORIZADO();

    const raw = await req.json().catch(() => ({}));

    if (raw && typeof raw === "object" && (raw as { accion?: unknown }).accion !== undefined) {
      const body = reasignarSchema.parse(raw);
      if (body.reemplazoId === body.Id) {
        throw createError.validation("La categoría de reemplazo no puede ser la misma.");
      }

      const resultado = await conLocksDeCategorias({ global: "exclusivo" }, async (tx) => {
        const categoria = await tx.categoriaMarketplace.findUnique({
          where: { Id: body.Id },
          select: { Id: true, Nombre: true, EstaEliminado: true },
        });
        if (!categoria) throw createError.notFound("Categoría no encontrada");
        if (!categoria.EstaEliminado) {
          throw createError.conflict("Solo se reasigna lo pendiente de una categoría deshabilitada.");
        }
        const reemplazo = await exigirReemplazoHabilitado(tx, body.reemplazoId);
        const { relaciones, alcance } = await leerRelaciones(tx, body.Id);
        await reasignarRelaciones(tx, body.Id, body.reemplazoId, relaciones.length);
        return { categoria, reemplazo, alcance };
      });

      const { categoria, reemplazo, alcance } = resultado;
      await registrarAuditoria({
        tenantId,
        usuarioId,
        accion: "REASIGNAR_CATEGORIA_MKT",
        detalle: `Reasignó lo pendiente de «${categoria.Nombre}» a «${reemplazo.Nombre}»`,
        valorAnterior: { categoriaId: Number(categoria.Id) },
        valorNuevo: {
          reemplazoId: Number(reemplazo.Id),
          rubrosAfectados: alcance.rubros,
          comerciosAfectados: alcance.comercios,
          publicacionesPublicas: alcance.publicacionesPublicas,
        },
        req,
      });
      return NextResponse.json({
        ok: true,
        accion: "REASIGNAR",
        rubrosAfectados: alcance.rubros,
        comerciosAfectados: alcance.comercios,
        publicacionesPublicas: alcance.publicacionesPublicas,
      });
    }

    const body = editarSchema.parse(raw);
    if (body.Nombre === undefined && body.Orden === undefined) {
      throw createError.validation("No hay nada para actualizar");
    }
    const actual = await prisma.categoriaMarketplace.findUnique({
      where: { Id: body.Id },
      select: { Id: true },
    });
    if (!actual) throw createError.notFound("Categoría no encontrada");
    if (body.Nombre !== undefined) {
      const repetida = await prisma.categoriaMarketplace.findFirst({
        where: { Nombre: { equals: body.Nombre, mode: "insensitive" }, NOT: { Id: body.Id } },
        select: { Id: true },
      });
      if (repetida) throw createError.conflict("Ya existe una categoría con ese nombre");
    }
    const actualizada = await prisma.categoriaMarketplace.update({
      where: { Id: body.Id },
      data: {
        ...(body.Nombre !== undefined ? { Nombre: body.Nombre } : {}),
        ...(body.Orden !== undefined ? { Orden: body.Orden } : {}),
      },
    });
    return NextResponse.json(dto(actualizada));
  } catch (error) {
    return handleError(error);
  }
}

/**
 * DELETE: alterna deshabilitar / rehabilitar. Con `reemplazoId` (solo al deshabilitar) reasigna
 * los rubros a la categoría de reemplazo; sin él, los rubros quedan apuntando a la deshabilitada
 * y se avisa a los proveedores. Rehabilitar no toca relaciones.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { isSuperAdmin, usuarioId, tenantId } = await getAuthContext({ req });
    if (!isSuperAdmin) return NO_AUTORIZADO();

    const sp = req.nextUrl.searchParams;
    const idParam = sp.get("Id");
    if (!idParam) throw createError.validation("Falta el Id de la categoría");
    const id = idSchema.parse(idParam);
    const permanente = sp.get("permanente") === "true";
    const reemplazoParam = sp.get("reemplazoId");
    const reemplazoId = reemplazoParam ? idSchema.parse(reemplazoParam) : null;

    if (reemplazoId !== null && reemplazoId === id) {
      throw createError.validation("La categoría de reemplazo no puede ser la misma.");
    }
    if (permanente && reemplazoId !== null) {
      throw createError.validation("El borrado permanente no admite una categoría de reemplazo.");
    }

    if (permanente) {
      await conLocksDeCategorias({ global: "exclusivo" }, async (tx) => {
        const categoria = await tx.categoriaMarketplace.findUnique({
          where: { Id: id },
          select: { EstaEliminado: true },
        });
        if (!categoria) throw createError.notFound("Categoría no encontrada");
        if (!categoria.EstaEliminado) {
          throw createError.conflict("Primero hay que deshabilitar la categoría.");
        }
        const usos = await tx.rubroCategoriaMarketplace.count({
          where: { CategoriaMarketplaceId: id },
        });
        if (usos > 0) {
          throw createError.conflict(
            `La categoría sigue en uso en ${usos} ${usos === 1 ? "rubro" : "rubros"}. Reasignalos antes de borrarla.`,
          );
        }
        await ejecutarBorradoFisico(
          () => tx.categoriaMarketplace.delete({ where: { Id: id } }),
          "No se puede borrar la categoría porque está en uso.",
        );
      });
      return NextResponse.json({ ok: true, accion: "BORRAR" });
    }

    const resultado = await conLocksDeCategorias({ global: "exclusivo" }, async (tx) => {
      const categoria = await tx.categoriaMarketplace.findUnique({
        where: { Id: id },
        select: { Id: true, Nombre: true, EstaEliminado: true },
      });
      if (!categoria) throw createError.notFound("Categoría no encontrada");

      // Rehabilitar: no toca ninguna relación (los productos reaparecen solos).
      if (categoria.EstaEliminado) {
        if (reemplazoId !== null) {
          throw createError.validation("Solo se indica un reemplazo al deshabilitar.");
        }
        const { count } = await tx.categoriaMarketplace.updateMany({
          where: { Id: id, EstaEliminado: true },
          data: { EstaEliminado: false },
        });
        if (count !== 1) throw createError.conflict("La categoría ya estaba habilitada.");
        return { tipo: "REHABILITAR" as const, categoria };
      }

      const { count } = await tx.categoriaMarketplace.updateMany({
        where: { Id: id, EstaEliminado: false },
        data: { EstaEliminado: true },
      });
      if (count !== 1) throw createError.conflict("La categoría ya estaba deshabilitada.");

      const reemplazo = reemplazoId !== null ? await exigirReemplazoHabilitado(tx, reemplazoId) : null;
      const { relaciones, alcance } = await leerRelaciones(tx, id);
      if (reemplazo) await reasignarRelaciones(tx, id, reemplazo.Id, relaciones.length);
      const tenantIds = [...new Set(relaciones.map((r) => String(r.TenantId)))].map(BigInt);
      return { tipo: "DESHABILITAR" as const, categoria, reemplazo, alcance, tenantIds };
    });

    if (resultado.tipo === "REHABILITAR") {
      await registrarAuditoria({
        tenantId,
        usuarioId,
        accion: "REHABILITAR_CATEGORIA_MKT",
        severidad: "INFO",
        detalle: `Rehabilitó la categoría «${resultado.categoria.Nombre}»`,
        valorAnterior: { categoriaId: Number(id), estaEliminado: true },
        valorNuevo: { categoriaId: Number(id), estaEliminado: false },
        req,
      });
      return NextResponse.json({ ok: true, accion: "REHABILITAR" });
    }

    // Después del commit: avisos (solo sin reemplazo) y auditoría. Nada de esto lanza.
    const { categoria, reemplazo, alcance, tenantIds } = resultado;
    let nuevos: bigint[] = [];
    let pendientes: bigint[] = [];
    let fallidos: bigint[] = [];
    if (!reemplazo) {
      ({ nuevos, pendientes, fallidos } = await avisarComercios(tenantIds, categoria));
    }

    await registrarAuditoria({
      tenantId,
      usuarioId,
      accion: "DESHABILITAR_CATEGORIA_MKT",
      detalle: reemplazo
        ? `Deshabilitó «${categoria.Nombre}» y reasignó sus rubros a «${reemplazo.Nombre}»`
        : `Deshabilitó «${categoria.Nombre}» sin reemplazo y avisó a los proveedores`,
      valorAnterior: { categoriaId: Number(id), estaEliminado: false },
      valorNuevo: {
        categoriaId: Number(id),
        estaEliminado: true,
        reemplazoId: reemplazo ? Number(reemplazo.Id) : null,
        rubrosAfectados: alcance.rubros,
        comerciosAfectados: alcance.comercios,
        publicacionesPublicas: alcance.publicacionesPublicas,
        comerciosConAvisoNuevo: numeros(nuevos),
        comerciosConAvisoPendiente: numeros(pendientes),
        comerciosConFalloDeAviso: numeros(fallidos),
      },
      req,
    });

    return NextResponse.json({
      ok: true,
      accion: "DESHABILITAR",
      rubrosAfectados: alcance.rubros,
      comerciosAfectados: alcance.comercios,
      publicacionesPublicas: alcance.publicacionesPublicas,
      comerciosConAvisoNuevo: nuevos.length,
      comerciosConAvisoPendiente: pendientes.length,
      comerciosConFalloDeAviso: fallidos.length,
      comerciosConAvisoNuevoIds: numeros(nuevos),
      comerciosConAvisoPendienteIds: numeros(pendientes),
      comerciosConFalloDeAvisoIds: numeros(fallidos),
      reasignadas: reemplazo !== null,
    });
  } catch (error) {
    return handleError(error);
  }
}
