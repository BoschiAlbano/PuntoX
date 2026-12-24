import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  detallesDeResolucion,
  estadoCategoriaDeRubro,
  mensajeCategoriaNoDisponible,
  mensajeQuitarCategoriaConPublicas,
} from "@/lib/marketplace/categorias";
import { conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";

/*
 * Categorías del Marketplace del proveedor (SPEC-PROV-011 D8, A2).
 * GET lista los rubros del comercio con su categoría y estado; PUT asigna todo o nada.
 * El comercio sale siempre de la sesión.
 */

const idSchema = z.number({ message: "Id inválido" }).int().positive();

const asignacionesSchema = z.object({
  asignaciones: z
    .array(z.object({ rubroId: idSchema, categoriaId: idSchema.nullable() }))
    .min(1, "Indicá al menos una asignación")
    .max(500, "Demasiadas asignaciones en un solo pedido"),
});

/** GET: rubros del comercio con categoría, estado y publicaciones públicas; más las categorías habilitadas. */
export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const TenantId = BigInt(tenantId);

    const [rubros, publicas, categorias] = await Promise.all([
      prisma.rubro.findMany({
        where: { TenantId, EstaEliminado: false },
        orderBy: { Descripcion: "asc" },
        select: {
          Id: true,
          Descripcion: true,
          EstaEliminado: true,
          CategoriaMarketplace: {
            where: { TenantId },
            select: { Categoria: { select: { Id: true, Nombre: true, EstaEliminado: true } } },
          },
        },
      }),
      prisma.articulo.groupBy({
        by: ["RubroId"],
        where: {
          TenantId,
          EstaEliminado: false,
          Publicacion: { is: { Visibilidad: "PUBLICA", EstaEliminado: false } },
        },
        _count: { _all: true },
      }),
      prisma.categoriaMarketplace.findMany({
        where: { EstaEliminado: false },
        orderBy: [{ Orden: "asc" }, { Nombre: "asc" }],
        select: { Id: true, Nombre: true },
      }),
    ]);

    const publicasPorRubro = new Map(publicas.map((p) => [String(p.RubroId), p._count._all]));

    return NextResponse.json({
      rubros: rubros.map((r) => {
        const categoria = r.CategoriaMarketplace[0]?.Categoria ?? null;
        return {
          rubroId: Number(r.Id),
          nombre: r.Descripcion,
          categoria: categoria ? { id: Number(categoria.Id), nombre: categoria.Nombre } : null,
          estado: estadoCategoriaDeRubro(
            categoria
              ? { categoriaEliminada: categoria.EstaEliminado, rubroEliminado: r.EstaEliminado }
              : null,
          ),
          publicacionesPublicas: publicasPorRubro.get(String(r.Id)) ?? 0,
        };
      }),
      categorias: categorias.map((c) => ({ id: Number(c.Id), nombre: c.Nombre })),
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * PUT { asignaciones: [{ rubroId, categoriaId | null }] }: todo o nada, con G compartido y
 * T exclusivo. Reemplazar por una habilitada se permite; quitar con publicaciones públicas, no.
 */
export async function PUT(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PUBLICACIONES,
      tipoComercio: "PROVEEDOR",
    });
    const body = await req.json().catch(() => null);
    const { asignaciones } = asignacionesSchema.parse(body);

    const rubroIds = asignaciones.map((a) => a.rubroId);
    if (new Set(rubroIds).size !== rubroIds.length) {
      throw createError.validation("Un rubro no puede repetirse en las asignaciones");
    }

    const TenantId = BigInt(tenantId);

    const resultado = await conLocksDeCategorias(
      { global: "compartido", tenant: "exclusivo", tenantId },
      async (tx) => {
        // Rubros del comercio, en una sola consulta: uno ajeno o dado de baja corta todo.
        const rubros = await tx.rubro.findMany({
          where: { Id: { in: rubroIds.map(BigInt) }, TenantId, EstaEliminado: false },
          select: { Id: true, Descripcion: true },
        });
        if (rubros.length !== rubroIds.length) {
          throw createError.validation("Rubro no válido para este comercio");
        }
        const nombreRubro = new Map(rubros.map((r) => [Number(r.Id), r.Descripcion]));

        // Categorías elegidas: deben existir y estar habilitadas (se leen bajo el lock G).
        const categoriaIds = [
          ...new Set(asignaciones.flatMap((a) => (a.categoriaId == null ? [] : [a.categoriaId]))),
        ];
        if (categoriaIds.length > 0) {
          const habilitadas = await tx.categoriaMarketplace.count({
            where: { Id: { in: categoriaIds.map(BigInt) }, EstaEliminado: false },
          });
          if (habilitadas !== categoriaIds.length) {
            throw createError.validation(mensajeCategoriaNoDisponible(), detallesDeResolucion());
          }
        }

        // Quitar: solo si el rubro tiene relación y no hay publicaciones públicas asociadas.
        const aQuitar = asignaciones.filter((a) => a.categoriaId == null).map((a) => BigInt(a.rubroId));
        if (aQuitar.length > 0) {
          const [relaciones, publicas] = await Promise.all([
            tx.rubroCategoriaMarketplace.findMany({
              where: { TenantId, RubroId: { in: aQuitar } },
              select: { RubroId: true },
            }),
            tx.articulo.groupBy({
              by: ["RubroId"],
              where: {
                TenantId,
                RubroId: { in: aQuitar },
                EstaEliminado: false,
                Publicacion: { is: { Visibilidad: "PUBLICA", EstaEliminado: false } },
              },
              _count: { _all: true },
            }),
          ]);
          const conRelacion = new Set(relaciones.map((r) => String(r.RubroId)));
          const bloqueados = publicas
            .filter((p) => conRelacion.has(String(p.RubroId)) && p._count._all > 0)
            .map((p) => ({
              rubroId: Number(p.RubroId),
              rubro: nombreRubro.get(Number(p.RubroId)) ?? "",
              publicacionesPublicas: p._count._all,
            }));
          if (bloqueados.length > 0) {
            throw createError.conflict(
              mensajeQuitarCategoriaConPublicas(bloqueados[0].rubro, bloqueados[0].publicacionesPublicas),
              detallesDeResolucion({ rubros: bloqueados }),
            );
          }
        }

        let asignados = 0;
        let quitados = 0;
        for (const a of asignaciones) {
          if (a.categoriaId == null) {
            const { count } = await tx.rubroCategoriaMarketplace.deleteMany({
              where: { TenantId, RubroId: BigInt(a.rubroId) },
            });
            quitados += count;
          } else {
            await tx.rubroCategoriaMarketplace.upsert({
              where: { TenantId_RubroId: { TenantId, RubroId: BigInt(a.rubroId) } },
              create: {
                TenantId,
                RubroId: BigInt(a.rubroId),
                CategoriaMarketplaceId: BigInt(a.categoriaId),
              },
              update: { CategoriaMarketplaceId: BigInt(a.categoriaId) },
            });
            asignados++;
          }
        }
        return { asignados, quitados };
      },
    );

    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
