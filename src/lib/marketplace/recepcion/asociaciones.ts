/**
 * Artículos asociados (SPEC-PROV-009, PD13, D13, R5): para cada artículo del proveedor, el artículo
 * de la tienda y el factor de conversión que se guardaron al contar o confirmar una recepción.
 *
 * Todo filtra por el comercio de la sesión (`TenantId` de la tienda). Cambiar o borrar una
 * asociación solo vale para las próximas recepciones: no toca las compras ni los conteos ya
 * confirmados, que no leen esta tabla.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { milesimas, redondearCantidad } from "@/lib/stock/cantidad";

/** Cliente de Prisma (o de una transacción) con lo que usan las asociaciones. */
export type DbAsociaciones = Pick<
  Prisma.TransactionClient,
  "asociacionArticuloProveedor" | "articulo" | "detallePedidoB2B" | "proveedor"
>;

/** Factor máximo: evita desbordar el `Decimal(18, 3)` con un error de tipeo. */
export const FACTOR_MAXIMO = 1_000_000;

const LIMITE_MAXIMO = 100;

// ---------------------------------------------------------------------------
// Listar
// ---------------------------------------------------------------------------

export const ORDENES_ASOCIACION = ["articulo", "factor", "fecha"] as const;
export type OrdenAsociacion = (typeof ORDENES_ASOCIACION)[number];

export interface ListarAsociacionesParams {
  /** Comercio de la tienda, de la sesión. */
  tenantId: bigint | number;
  /** Solo las de ese proveedor (D13: "por proveedor"). */
  proveedorTenantId?: bigint | number;
  /** Busca en la descripción o el código del artículo de la tienda y del proveedor. */
  q?: string;
  page?: number;
  limit?: number;
  /** `articulo` (descripción del de la tienda), `factor` o `fecha` (última actualización, por defecto). */
  sortBy?: string;
  sortOrder?: string;
}

export interface AsociacionListada {
  id: number;
  proveedorTenantId: number;
  /** Razón social del proveedor local de la tienda; `null` si no se encontró. */
  proveedor: string | null;
  articuloProveedorId: number;
  /** Foto del último renglón de pedido de ese artículo; `null` si ya no hay pedidos que lo tengan. */
  codigoProveedor: number | null;
  descripcionProveedor: string | null;
  articulo: {
    id: number;
    codigo: number;
    descripcion: string;
    codigoBarra: string;
    estaEliminado: boolean;
  };
  factor: number;
  fechaActualizacion: Date;
}

export interface AsociacionesPaginadas {
  data: AsociacionListada[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

/** Los ids de artículos del proveedor cuyo código o descripción en algún pedido de la tienda coincide con `q`. */
async function articulosProveedorQueCoinciden(
  tx: DbAsociaciones,
  tenantId: bigint,
  q: string,
): Promise<bigint[]> {
  const codigo = /^\d+$/.test(q) && q.length <= 9 ? Number(q) : null;
  const filas = await tx.detallePedidoB2B.findMany({
    where: {
      Pedido: { TiendaTenantId: tenantId },
      OR: [
        { DescripcionSnapshot: { contains: q, mode: "insensitive" } },
        ...(codigo !== null ? [{ CodigoSnapshot: codigo }] : []),
        { CodigoBarraSnapshot: { contains: q } },
      ],
    },
    distinct: ["ArticuloId"],
    select: { ArticuloId: true },
    take: 500,
  });
  return filas.map((f) => f.ArticuloId);
}

/**
 * Lista paginada de asociaciones de la tienda (D13), con la foto del último renglón de pedido del
 * artículo del proveedor (código y descripción) y el artículo de la tienda. Formato estándar
 * `{ data, pagination }`.
 */
export async function listarAsociaciones(
  tx: DbAsociaciones,
  params: ListarAsociacionesParams,
): Promise<AsociacionesPaginadas> {
  const tenantId = BigInt(params.tenantId);
  const page = Math.max(Math.floor(params.page ?? 1) || 1, 1);
  const limit = Math.min(Math.max(Math.floor(params.limit ?? 10) || 10, 1), LIMITE_MAXIMO);
  const q = params.q?.trim();

  const where: Prisma.AsociacionArticuloProveedorWhereInput = { TenantId: tenantId };
  if (params.proveedorTenantId !== undefined) where.ProveedorTenantId = BigInt(params.proveedorTenantId);
  if (q) {
    const delProveedor = await articulosProveedorQueCoinciden(tx, tenantId, q);
    const codigo = /^\d+$/.test(q) && q.length <= 9 ? Number(q) : null;
    where.OR = [
      { ArticuloProveedorId: { in: delProveedor } },
      {
        Articulo: {
          OR: [
            { Descripcion: { contains: q, mode: "insensitive" } },
            { CodigoBarra: { contains: q } },
            ...(codigo !== null ? [{ Codigo: codigo }] : []),
          ],
        },
      },
    ];
  }

  const sentido = params.sortOrder === "asc" ? "asc" : "desc";
  const orderBy: Prisma.AsociacionArticuloProveedorOrderByWithRelationInput[] =
    params.sortBy === "articulo"
      ? [{ Articulo: { Descripcion: params.sortOrder === "desc" ? "desc" : "asc" } }, { Id: "asc" }]
      : params.sortBy === "factor"
        ? [{ Factor: params.sortOrder === "desc" ? "desc" : "asc" }, { Id: "asc" }]
        : [{ FechaActualizacion: sentido }, { Id: "desc" }];

  const [total, filas] = await Promise.all([
    tx.asociacionArticuloProveedor.count({ where }),
    tx.asociacionArticuloProveedor.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: {
        Id: true,
        ProveedorTenantId: true,
        ArticuloProveedorId: true,
        Factor: true,
        FechaActualizacion: true,
        Articulo: {
          select: { Id: true, Codigo: true, Descripcion: true, CodigoBarra: true, EstaEliminado: true },
        },
      },
    }),
  ]);

  // La foto del último renglón de cada artículo del proveedor, y el nombre de cada proveedor
  const articulosProveedor = [...new Set(filas.map((f) => f.ArticuloProveedorId))];
  const proveedoresTenant = [...new Set(filas.map((f) => f.ProveedorTenantId))];
  const [fotos, proveedores] =
    filas.length === 0
      ? [[], []]
      : await Promise.all([
          tx.detallePedidoB2B.findMany({
            where: { ArticuloId: { in: articulosProveedor }, Pedido: { TiendaTenantId: tenantId } },
            orderBy: { Id: "desc" },
            distinct: ["ArticuloId"],
            select: { ArticuloId: true, CodigoSnapshot: true, DescripcionSnapshot: true },
          }),
          tx.proveedor.findMany({
            where: { TenantId: tenantId, ProveedorTenantId: { in: proveedoresTenant } },
            select: { ProveedorTenantId: true, RazonSocial: true },
          }),
        ]);

  const data = filas.map((f): AsociacionListada => {
    const foto = fotos.find((x) => x.ArticuloId === f.ArticuloProveedorId);
    const proveedor = proveedores.find((p) => p.ProveedorTenantId === f.ProveedorTenantId);
    return {
      id: Number(f.Id),
      proveedorTenantId: Number(f.ProveedorTenantId),
      proveedor: proveedor?.RazonSocial ?? null,
      articuloProveedorId: Number(f.ArticuloProveedorId),
      codigoProveedor: foto?.CodigoSnapshot ?? null,
      descripcionProveedor: foto?.DescripcionSnapshot ?? null,
      articulo: {
        id: Number(f.Articulo.Id),
        codigo: f.Articulo.Codigo,
        descripcion: f.Articulo.Descripcion,
        codigoBarra: f.Articulo.CodigoBarra,
        estaEliminado: f.Articulo.EstaEliminado,
      },
      factor: Number(f.Factor),
      fechaActualizacion: f.FechaActualizacion,
    };
  });

  return {
    data,
    pagination: { total, page, limit, totalPages: Math.max(Math.ceil(total / limit), 1) },
  };
}

// ---------------------------------------------------------------------------
// Cambiar y borrar
// ---------------------------------------------------------------------------

export interface ActualizarAsociacionParams {
  /** Comercio de la tienda, de la sesión. */
  tenantId: bigint | number;
  id: bigint | number;
  /** Artículo de la tienda al que se asocia. */
  articuloId?: bigint | number;
  /** Unidades de la tienda por cada unidad del proveedor: mayor que 0, hasta 3 decimales. */
  factor?: number;
  /** Para correr dentro de una transacción; por defecto, el cliente de Prisma. */
  tx?: DbAsociaciones;
}

/** D4: mayor que 0, con hasta 3 decimales y sin pasarse del máximo. */
export function validarFactor(factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw createError.validation("El factor tiene que ser un número mayor a cero");
  }
  if (Math.abs(factor * 1000 - milesimas(factor)) > 1e-6) {
    throw createError.validation("El factor admite hasta 3 decimales");
  }
  if (factor > FACTOR_MAXIMO) {
    throw createError.validation(`El factor no puede ser mayor a ${FACTOR_MAXIMO}`);
  }
  return redondearCantidad(factor);
}

/**
 * Cambia el artículo de la tienda o el factor de una asociación (D13). R5: el artículo es de la tienda
 * de la sesión, está activo y no es un combo (si no, 400). Otra tienda o una asociación inexistente,
 * 404. Solo vale para las próximas recepciones.
 */
export async function actualizarAsociacion(params: ActualizarAsociacionParams) {
  const db: DbAsociaciones = params.tx ?? prisma;
  const tenantId = BigInt(params.tenantId);
  const id = BigInt(params.id);

  if (params.articuloId === undefined && params.factor === undefined) {
    throw createError.validation("No hay nada para cambiar: enviá el artículo o el factor");
  }
  const factor = params.factor === undefined ? undefined : validarFactor(params.factor);

  const existente = await db.asociacionArticuloProveedor.findFirst({
    where: { Id: id, TenantId: tenantId },
    select: { Id: true },
  });
  if (!existente) throw createError.notFound("Asociación no encontrada");

  if (params.articuloId !== undefined) {
    // R5: del comercio de la sesión, activo y que no sea combo
    const articulo = await db.articulo.findFirst({
      where: { Id: BigInt(params.articuloId), TenantId: tenantId, EstaEliminado: false },
      select: { Id: true, EsCombo: true },
    });
    if (!articulo) throw createError.validation("El artículo no existe o está inactivo");
    if (articulo.EsCombo) throw createError.validation("Un combo no se puede asociar a un artículo del proveedor");
  }

  const { count } = await db.asociacionArticuloProveedor.updateMany({
    where: { Id: id, TenantId: tenantId },
    data: {
      ...(params.articuloId !== undefined ? { ArticuloId: BigInt(params.articuloId) } : {}),
      ...(factor !== undefined ? { Factor: factor } : {}),
    },
  });
  if (count === 0) throw createError.notFound("Asociación no encontrada");

  const actualizada = await db.asociacionArticuloProveedor.findFirst({
    where: { Id: id, TenantId: tenantId },
    select: { Id: true, ArticuloId: true, Factor: true, FechaActualizacion: true },
  });
  if (!actualizada) throw createError.notFound("Asociación no encontrada");
  return {
    id: Number(actualizada.Id),
    articuloId: Number(actualizada.ArticuloId),
    factor: Number(actualizada.Factor),
    fechaActualizacion: actualizada.FechaActualizacion,
  };
}

/**
 * Borra una asociación (D13): borrado real, no tiene baja lógica. Si no es de la tienda de la
 * sesión, 404. Las próximas recepciones vuelven a buscar por código de barras o piden asociar.
 */
export async function borrarAsociacion(params: {
  tenantId: bigint | number;
  id: bigint | number;
  tx?: DbAsociaciones;
}): Promise<{ id: number }> {
  const db: DbAsociaciones = params.tx ?? prisma;
  const { count } = await db.asociacionArticuloProveedor.deleteMany({
    where: { Id: BigInt(params.id), TenantId: BigInt(params.tenantId) },
  });
  if (count === 0) throw createError.notFound("Asociación no encontrada");
  return { id: Number(params.id) };
}
