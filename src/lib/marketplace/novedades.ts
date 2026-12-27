/**
 * Novedades de la tienda: los comunicados que recibió (SPEC-PROV-012: D11, PD8, R7).
 *
 * Solo se ve lo que tiene un `ComunicadoDestinatario` de la tienda de la sesión y sigue `ENVIADO`.
 * Los artículos salen siempre de `catalogo.ts`: precio, stock y visibilidad son los del momento.
 */
import type { Prisma, PrismaClient, TipoComunicado } from "../../../prisma/generated/prisma";
import { ENTIDAD_COMUNICADO } from "@/lib/comunicados/envio";
import { urlImagenComunicado } from "@/lib/comunicados/imagen";
import { createError } from "@/lib/errors/types";
import { armarCatalogoGeneral, type DbGeneral, type ItemCatalogoGeneral } from "@/lib/marketplace/catalogo";
import type { AccionNovedad } from "@/lib/validations/novedades.schema";

type Id = bigint | number;
type DbNovedades = Pick<Prisma.TransactionClient, "comunicadoDestinatario" | "tenant">;

export interface Novedad {
  /** Id del comunicado. */
  id: number;
  proveedor: { id: number; nombre: string; logo: string | null };
  tipo: TipoComunicado;
  titulo: string;
  mensaje: string;
  imagenUrl: string | null;
  fecha: Date | null;
  leida: boolean;
  cantidadArticulos: number;
}

export interface DetalleNovedad extends Novedad {
  articulos: ItemCatalogoGeneral[];
  /** Enlazados que esta tienda no puede ver ahora. */
  articulosOcultos: number;
  /** Si no lo es, puede pedir ser cliente para ver el resto (D11). */
  esCliente: boolean;
  /** Aviso automático de productos nuevos: puede haber más que los enlazados. */
  verTodos: boolean;
}

export const MENSAJE_NOVEDAD_NO_ENCONTRADA = "No encontramos esta novedad";

/** Tope de artículos enlazados a un comunicado (D9). */
const MAX_ARTICULOS = 20;

const SELECT_PROVEEDOR = {
  Id: true,
  Nombre: true,
  Configuraciones: {
    where: { EstaEliminado: false },
    orderBy: { Id: "desc" },
    take: 1,
    select: { RazonSocial: true, NombreFantasia: true, Foto: true },
  },
} satisfies Prisma.TenantSelect;

const SELECT_NOVEDAD = {
  FechaLectura: true,
  Comunicado: {
    select: {
      Id: true,
      Tipo: true,
      Titulo: true,
      Mensaje: true,
      ImagenPath: true,
      ArticuloIds: true,
      FechaEnvio: true,
      Automatico: true,
      Tenant: { select: SELECT_PROVEEDOR },
    },
  },
} satisfies Prisma.ComunicadoDestinatarioSelect;

type FilaNovedad = Prisma.ComunicadoDestinatarioGetPayload<{ select: typeof SELECT_NOVEDAD }>;
type FilaProveedor = Prisma.TenantGetPayload<{ select: typeof SELECT_PROVEEDOR }>;

const texto = (v: string | null | undefined) => v?.trim() || null;

const nombreDe = (t: FilaProveedor) =>
  texto(t.Configuraciones[0]?.NombreFantasia) ?? texto(t.Configuraciones[0]?.RazonSocial) ?? t.Nombre;

/** Lo recibido por la tienda que no fue retirado. */
const whereRecibidos = (tiendaTenantId: Id) =>
  ({
    TiendaTenantId: BigInt(tiendaTenantId),
    Comunicado: { Estado: "ENVIADO" },
  }) satisfies Prisma.ComunicadoDestinatarioWhereInput;

/** Forma cerrada: sin audiencia, métricas ni datos de otras tiendas. */
function comoNovedad({ FechaLectura, Comunicado: c }: FilaNovedad): Novedad {
  return {
    id: Number(c.Id),
    proveedor: {
      id: Number(c.Tenant.Id),
      nombre: nombreDe(c.Tenant),
      logo: texto(c.Tenant.Configuraciones[0]?.Foto),
    },
    tipo: c.Tipo,
    titulo: c.Titulo,
    mensaje: c.Mensaje,
    imagenUrl: c.ImagenPath ? urlImagenComunicado(c.ImagenPath) : null,
    fecha: c.FechaEnvio,
    leida: FechaLectura !== null,
    cantidadArticulos: c.ArticuloIds.length,
  };
}

/** Cantidad sin leer de la tienda, para el menú. */
export function contarSinLeer(
  db: Pick<DbNovedades, "comunicadoDestinatario">,
  tiendaTenantId: Id,
): Promise<number> {
  return db.comunicadoDestinatario.count({
    where: { ...whereRecibidos(tiendaTenantId), FechaLectura: null },
  });
}

/** Novedades de la tienda, de la más nueva a la más vieja. */
export async function listarNovedades(
  db: DbNovedades,
  params: {
    tiendaTenantId: Id;
    proveedorId?: number;
    tipo?: TipoComunicado;
    sinLeer?: boolean;
    page: number;
    limit: number;
  },
): Promise<{
  data: Novedad[];
  total: number;
  sinLeer: number;
  filtros: { proveedores: { id: number; nombre: string }[] };
}> {
  const { tiendaTenantId, proveedorId, tipo, page, limit } = params;
  const recibidos = whereRecibidos(tiendaTenantId);
  const where: Prisma.ComunicadoDestinatarioWhereInput = {
    ...recibidos,
    Comunicado: {
      ...recibidos.Comunicado,
      ...(proveedorId !== undefined ? { TenantId: BigInt(proveedorId) } : {}),
      ...(tipo ? { Tipo: tipo } : {}),
    },
    ...(params.sinLeer ? { FechaLectura: null } : {}),
  };

  const [total, filas, sinLeer, proveedores] = await Promise.all([
    db.comunicadoDestinatario.count({ where }),
    db.comunicadoDestinatario.findMany({
      where,
      orderBy: [{ Comunicado: { FechaEnvio: "desc" } }, { ComunicadoId: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: SELECT_NOVEDAD,
    }),
    contarSinLeer(db, tiendaTenantId),
    db.tenant.findMany({
      where: {
        Comunicados: {
          some: { Estado: "ENVIADO", Destinatarios: { some: { TiendaTenantId: BigInt(tiendaTenantId) } } },
        },
      },
      select: SELECT_PROVEEDOR,
    }),
  ]);

  return {
    data: filas.map(comoNovedad),
    total,
    sinLeer,
    filtros: {
      proveedores: proveedores
        .map((t) => ({ id: Number(t.Id), nombre: nombreDe(t) }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    },
  };
}

/** Una novedad con sus artículos. No la marca leída. 404 si no la recibió o fue retirada. */
export async function detalleNovedad(
  db: DbNovedades & DbGeneral,
  params: { tiendaTenantId: Id; comunicadoId: Id },
): Promise<DetalleNovedad> {
  const { tiendaTenantId, comunicadoId } = params;
  const fila = await db.comunicadoDestinatario.findFirst({
    where: { ...whereRecibidos(tiendaTenantId), ComunicadoId: BigInt(comunicadoId) },
    select: SELECT_NOVEDAD,
  });
  if (!fila) throw createError.notFound(MENSAJE_NOVEDAD_NO_ENCONTRADA);

  const novedad = comoNovedad(fila);
  const { ArticuloIds, Tipo, Automatico } = fila.Comunicado;
  const [vinculos, articulos] = await Promise.all([
    db.vinculoComercial.count({
      where: {
        ProveedorTenantId: BigInt(novedad.proveedor.id),
        TiendaTenantId: BigInt(tiendaTenantId),
        // Un cliente suspendido sigue siendo cliente
        Estado: { in: ["APROBADO", "SUSPENDIDO"] },
      },
    }),
    ArticuloIds.length === 0
      ? []
      : armarCatalogoGeneral(db, {
          tiendaTenantId,
          filtros: { proveedorId: novedad.proveedor.id, articuloIds: ArticuloIds },
          limit: MAX_ARTICULOS,
        }).then((r) => r.data),
  ]);

  return {
    ...novedad,
    articulos,
    esCliente: vinculos > 0,
    articulosOcultos: Math.max(0, ArticuloIds.length - articulos.length),
    verTodos: Automatico && Tipo === "NUEVO_PRODUCTO",
  };
}

/**
 * `LEER` marca leída la novedad y su aviso de la campanita, para toda la tienda; repetirlo no cambia
 * la fecha. `CLIC` suma un clic y también la deja leída. 404 si no la recibió o fue retirada.
 */
export async function registrarAccionNovedad(
  db: Pick<PrismaClient, "$transaction">,
  params: { tiendaTenantId: Id; comunicadoId: Id; accion: AccionNovedad; ahora?: Date },
): Promise<void> {
  const TiendaTenantId = BigInt(params.tiendaTenantId);
  const ComunicadoId = BigInt(params.comunicadoId);
  const where = { ...whereRecibidos(TiendaTenantId), ComunicadoId };

  await db.$transaction(async (tx) => {
    const encontrados =
      params.accion === "CLIC"
        ? (await tx.comunicadoDestinatario.updateMany({ where, data: { Clics: { increment: 1 } } })).count
        : await tx.comunicadoDestinatario.count({ where });
    if (encontrados === 0) throw createError.notFound(MENSAJE_NOVEDAD_NO_ENCONTRADA);

    await tx.comunicadoDestinatario.updateMany({
      where: { ...where, FechaLectura: null },
      data: { FechaLectura: params.ahora ?? new Date() },
    });
    await tx.notificacion.updateMany({
      where: {
        TenantId: TiendaTenantId,
        EntidadTipo: ENTIDAD_COMUNICADO,
        EntidadId: String(ComunicadoId),
        Leida: false,
      },
      data: { Leida: true },
    });
  });
}
