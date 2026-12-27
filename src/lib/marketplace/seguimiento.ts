/**
 * Tiendas que siguen a un proveedor (SPEC-PROV-012: D1, D2, D12, PD3).
 *
 * Seguir no hace cliente. La visibilidad sale siempre de `directorio.ts`: acá no se escribe otra
 * regla. Todas las funciones reciben el comercio de la tienda de la sesión, nunca del body.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import { whereProveedoresDelDirectorio } from "@/lib/marketplace/directorio";
import type { PreferenciasSeguimientoInput } from "@/lib/validations/comunicados.schema";

type Id = bigint | number;
type Db = Pick<Prisma.TransactionClient, "seguimientoProveedor" | "tenant" | "vinculoComercial">;
type DbSeguimiento = Pick<Db, "seguimientoProveedor">;

/** El par proveedor y tienda. */
export interface ParSeguimiento {
  proveedorTenantId: Id;
  tiendaTenantId: Id;
}

/** Lo que la tienda ve de su seguimiento; `null` en las respuestas si no lo sigue. */
export interface Seguimiento {
  silenciado: boolean;
  tiposSilenciados: string[];
}

export interface ProveedorSeguido extends Seguimiento {
  proveedor: {
    id: number;
    nombre: string;
    logo: string | null;
    localidad: string | null;
    verificado: boolean;
  };
  fechaSeguimiento: Date;
  esCliente: boolean;
  /** La tienda puede abrir su página: está en el directorio o es su cliente. */
  disponible: boolean;
}

export const MENSAJE_PROVEEDOR_NO_ENCONTRADO = "No encontramos a este proveedor";
export const MENSAJE_NO_LO_SIGUE = "No seguís a este proveedor";

/** Vínculos con los que la tienda es cliente. */
const ESTADOS_CLIENTE = ["APROBADO", "SUSPENDIDO"] as const;

const SELECT_SEGUIMIENTO = { Silenciado: true, TiposSilenciados: true } as const;

const texto = (v: string | null | undefined) => v?.trim() || null;

const wherePar = (par: ParSeguimiento) => ({
  ProveedorTenantId: BigInt(par.proveedorTenantId),
  TiendaTenantId: BigInt(par.tiendaTenantId),
});

const comoSeguimiento = (fila: { Silenciado: boolean; TiposSilenciados: string[] }): Seguimiento => ({
  silenciado: fila.Silenciado,
  tiposSilenciados: fila.TiposSilenciados,
});

/** El `[id]` de la ruta como comercio; si no es un id válido, 404 como uno inexistente. */
export function leerProveedorDeRuta(id: string): number {
  const proveedorTenantId = /^\d+$/.test(id) ? Number(id) : 0;
  if (!Number.isSafeInteger(proveedorTenantId) || proveedorTenantId < 1) {
    throw createError.notFound(MENSAJE_PROVEEDOR_NO_ENCONTRADO);
  }
  return proveedorTenantId;
}

/** Crea el seguimiento si no existía; si ya seguía, no pisa sus preferencias (PD3). */
export async function asegurarSeguimiento(tx: DbSeguimiento, par: ParSeguimiento): Promise<void> {
  await tx.seguimientoProveedor.createMany({ data: [wherePar(par)], skipDuplicates: true });
}

/** D1: el proveedor es visible para la tienda, o la tienda es su cliente. */
export async function puedeSeguir(db: Omit<Db, "seguimientoProveedor">, par: ParSeguimiento): Promise<boolean> {
  const { ProveedorTenantId, TiendaTenantId } = wherePar(par);
  const [visible, vinculo] = await Promise.all([
    db.tenant.findFirst({
      where: {
        AND: [{ Id: ProveedorTenantId }, whereProveedoresDelDirectorio({ tiendaTenantId: TiendaTenantId })],
      },
      select: { Id: true },
    }),
    db.vinculoComercial.findFirst({
      where: { ProveedorTenantId, TiendaTenantId, Estado: { in: [...ESTADOS_CLIENTE] } },
      select: { Id: true },
    }),
  ]);
  return visible !== null || vinculo !== null;
}

/** Sigue al proveedor. Repetirlo no falla ni cambia las preferencias. */
export async function seguir(db: Db, par: ParSeguimiento): Promise<Seguimiento> {
  if (!(await puedeSeguir(db, par))) throw createError.notFound(MENSAJE_PROVEEDOR_NO_ENCONTRADO);
  await asegurarSeguimiento(db, par);
  const fila = await db.seguimientoProveedor.findUnique({
    where: { ProveedorTenantId_TiendaTenantId: wherePar(par) },
    select: SELECT_SEGUIMIENTO,
  });
  return fila ? comoSeguimiento(fila) : { silenciado: false, tiposSilenciados: [] };
}

/** Deja de seguir, aunque el proveedor ya no sea visible. Repetirlo no falla. */
export async function dejarDeSeguir(db: DbSeguimiento, par: ParSeguimiento): Promise<void> {
  await db.seguimientoProveedor.deleteMany({ where: wherePar(par) });
}

/** Silencia todo o algunos tipos (D2). 404 si la tienda no lo sigue. */
export async function cambiarPreferencias(
  db: DbSeguimiento,
  par: ParSeguimiento,
  { silenciado, tiposSilenciados }: PreferenciasSeguimientoInput,
): Promise<Seguimiento> {
  const [fila] = await db.seguimientoProveedor.updateManyAndReturn({
    where: wherePar(par),
    data: {
      ...(silenciado !== undefined ? { Silenciado: silenciado } : {}),
      ...(tiposSilenciados !== undefined ? { TiposSilenciados: { set: tiposSilenciados } } : {}),
    },
    select: SELECT_SEGUIMIENTO,
  });
  if (!fila) throw createError.notFound(MENSAJE_NO_LO_SIGUE);
  return comoSeguimiento(fila);
}

/** Seguimientos de la tienda con esos proveedores, por id de proveedor, en una sola consulta. */
export async function seguimientosDe(
  db: DbSeguimiento,
  tiendaTenantId: Id,
  proveedorIds: Id[],
): Promise<Map<number, Seguimiento>> {
  if (proveedorIds.length === 0) return new Map();
  const filas = await db.seguimientoProveedor.findMany({
    where: {
      TiendaTenantId: BigInt(tiendaTenantId),
      ProveedorTenantId: { in: proveedorIds.map((id) => BigInt(id)) },
    },
    select: { ProveedorTenantId: true, ...SELECT_SEGUIMIENTO },
  });
  return new Map(filas.map((f) => [Number(f.ProveedorTenantId), comoSeguimiento(f)]));
}

/**
 * Proveedores que sigue la tienda, del más reciente al más viejo (D12). Uno que dejó de ser visible
 * se lista igual, con `disponible: false`, para poder dejar de seguirlo.
 */
export async function listarSeguidos(
  db: Db,
  params: { tiendaTenantId: Id; q?: string; page: number; limit: number },
): Promise<{ data: ProveedorSeguido[]; total: number }> {
  const { q, page, limit } = params;
  const TiendaTenantId = BigInt(params.tiendaTenantId);
  const contiene = { contains: q, mode: "insensitive" } as const;
  const where: Prisma.SeguimientoProveedorWhereInput = {
    TiendaTenantId,
    ...(q
      ? {
          ProveedorTenant: {
            is: {
              OR: [
                { Nombre: contiene },
                {
                  Configuraciones: {
                    some: { EstaEliminado: false, OR: [{ RazonSocial: contiene }, { NombreFantasia: contiene }] },
                  },
                },
              ],
            },
          },
        }
      : {}),
  };

  const [total, filas] = await Promise.all([
    db.seguimientoProveedor.count({ where }),
    db.seguimientoProveedor.findMany({
      where,
      orderBy: [{ FechaSeguimiento: "desc" }, { Id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        ProveedorTenantId: true,
        FechaSeguimiento: true,
        ...SELECT_SEGUIMIENTO,
        ProveedorTenant: {
          select: {
            Nombre: true,
            Configuraciones: {
              where: { EstaEliminado: false },
              orderBy: { Id: "desc" },
              take: 1,
              select: {
                RazonSocial: true,
                NombreFantasia: true,
                Foto: true,
                Localidad: { select: { Descripcion: true } },
              },
            },
            PerfilProveedor: { select: { EstadoVerificacion: true } },
          },
        },
      },
    }),
  ]);
  if (filas.length === 0) return { data: [], total };

  const ids = filas.map((f) => f.ProveedorTenantId);
  const [visibles, vinculos] = await Promise.all([
    db.tenant.findMany({
      where: { AND: [{ Id: { in: ids } }, whereProveedoresDelDirectorio({ tiendaTenantId: TiendaTenantId })] },
      select: { Id: true },
    }),
    db.vinculoComercial.findMany({
      where: { TiendaTenantId, ProveedorTenantId: { in: ids }, Estado: { in: [...ESTADOS_CLIENTE] } },
      select: { ProveedorTenantId: true },
    }),
  ]);
  const esVisible = new Set(visibles.map((t) => String(t.Id)));
  const clienteDe = new Set(vinculos.map((v) => String(v.ProveedorTenantId)));

  const data = filas.map((f) => {
    const id = String(f.ProveedorTenantId);
    const config = f.ProveedorTenant.Configuraciones[0];
    const esCliente = clienteDe.has(id);
    return {
      proveedor: {
        id: Number(id),
        nombre: texto(config?.NombreFantasia) ?? texto(config?.RazonSocial) ?? f.ProveedorTenant.Nombre,
        logo: texto(config?.Foto),
        localidad: config?.Localidad?.Descripcion ?? null,
        verificado: f.ProveedorTenant.PerfilProveedor?.EstadoVerificacion === "VERIFICADO",
      },
      ...comoSeguimiento(f),
      fechaSeguimiento: f.FechaSeguimiento,
      esCliente,
      disponible: esCliente || esVisible.has(id),
    };
  });
  return { data, total };
}
