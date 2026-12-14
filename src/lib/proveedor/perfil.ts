import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { assertSucursalActivaDelTenant } from "@/lib/tenant/pertenencia";
import type { PerfilProveedorInput } from "@/lib/validations/perfilProveedor.schema";

/** Perfil comercial del proveedor tal como lo usa la pantalla. */
export interface PerfilProveedorDto {
  descripcion: string | null;
  /** `null` solo si el proveedor todavía no tiene perfil guardado. */
  depositoPedidosId: number | null;
  depositoPedidosNombre: string | null;
  fechaActualizacion: string | null;
}

/** Datos de `Configuracion` que la pantalla muestra de solo lectura (E7). */
export interface ComercioProveedorDto {
  razonSocial: string;
  nombreFantasia: string | null;
  cuit: string;
  /** Logo (`Configuracion.Foto`). */
  logo: string | null;
  direccion: string;
  telefono: string | null;
  celular: string | null;
  email: string | null;
}

export interface SucursalSelectorDto {
  id: number;
  nombre: string;
}

export interface PerfilProveedorCompletoDto {
  perfil: PerfilProveedorDto;
  /** `null` si el comercio todavía no cargó su configuración. */
  comercio: ComercioProveedorDto | null;
  /** Sucursales activas, para el selector de depósito. */
  sucursales: SucursalSelectorDto[];
}

const SELECT_PERFIL = {
  Descripcion: true,
  DepositoPedidosId: true,
  FechaActualizacion: true,
  DepositoPedidos: { select: { Nombre: true } },
} as const;

type FilaPerfil = {
  Descripcion: string | null;
  DepositoPedidosId: bigint;
  FechaActualizacion: Date;
  DepositoPedidos: { Nombre: string };
};

function aPerfilDto(fila: FilaPerfil | null): PerfilProveedorDto {
  if (!fila) {
    return {
      descripcion: null,
      depositoPedidosId: null,
      depositoPedidosNombre: null,
      fechaActualizacion: null,
    };
  }
  return {
    descripcion: fila.Descripcion,
    depositoPedidosId: Number(fila.DepositoPedidosId),
    depositoPedidosNombre: fila.DepositoPedidos.Nombre,
    fechaActualizacion: fila.FechaActualizacion.toISOString(),
  };
}

/**
 * Perfil del proveedor, datos de `Configuracion` y sucursales activas del
 * comercio. El comercio sale siempre de la sesión (R7).
 */
export async function leerPerfilProveedor(
  tenantId: number | bigint,
): Promise<PerfilProveedorCompletoDto> {
  const TenantId = BigInt(tenantId);

  const [perfil, configuracion, sucursales] = await Promise.all([
    prisma.perfilProveedor.findUnique({ where: { TenantId }, select: SELECT_PERFIL }),
    prisma.configuracion.findFirst({
      where: { TenantId, EstaEliminado: false },
      orderBy: { Id: "asc" },
      select: {
        RazonSocial: true,
        NombreFantasia: true,
        Cuit: true,
        Foto: true,
        Direccion: true,
        Telefono: true,
        Celular: true,
        Email: true,
      },
    }),
    prisma.sucursal.findMany({
      where: { TenantId, EstaEliminado: false, EstaActiva: true },
      orderBy: [{ EsPrincipal: "desc" }, { Nombre: "asc" }],
      select: { Id: true, Nombre: true },
    }),
  ]);

  return {
    perfil: aPerfilDto(perfil),
    comercio: configuracion
      ? {
          razonSocial: configuracion.RazonSocial,
          nombreFantasia: configuracion.NombreFantasia,
          cuit: configuracion.Cuit,
          logo: configuracion.Foto,
          direccion: configuracion.Direccion,
          telefono: configuracion.Telefono,
          celular: configuracion.Celular,
          email: configuracion.Email,
        }
      : null,
    sucursales: sucursales.map((s) => ({ id: Number(s.Id), nombre: s.Nombre })),
  };
}

/**
 * Guarda la descripción y/o el depósito de pedidos del proveedor.
 *
 * - R6: el depósito tiene que ser una sucursal activa del comercio; se valida
 *   antes de escribir y, si no cumple, el perfil no cambia (400).
 * - R7: se escribe siempre con el `tenantId` de la sesión.
 * - Un proveedor viejo sin perfil lo recibe acá: se crea con el depósito pedido
 *   o, si no vino, con Casa Central (la sucursal principal activa).
 */
export async function guardarPerfilProveedor(
  tenantId: number | bigint,
  datos: PerfilProveedorInput,
): Promise<PerfilProveedorDto> {
  const TenantId = BigInt(tenantId);

  const fila = await prisma.$transaction(async (tx) => {
    if (datos.depositoPedidosId !== undefined) {
      await assertSucursalActivaDelTenant(TenantId, datos.depositoPedidosId, tx);
    }

    const actual = await tx.perfilProveedor.findUnique({
      where: { TenantId },
      select: { TenantId: true },
    });

    if (actual) {
      return tx.perfilProveedor.update({
        where: { TenantId },
        data: {
          ...(datos.descripcion !== undefined ? { Descripcion: datos.descripcion } : {}),
          ...(datos.depositoPedidosId !== undefined
            ? { DepositoPedidosId: BigInt(datos.depositoPedidosId) }
            : {}),
        },
        select: SELECT_PERFIL,
      });
    }

    // Sin perfil: el depósito pedido o Casa Central / la sucursal principal
    let depositoId: bigint;
    if (datos.depositoPedidosId !== undefined) {
      depositoId = BigInt(datos.depositoPedidosId);
    } else {
      const principal = await tx.sucursal.findFirst({
        where: { TenantId, EstaEliminado: false, EstaActiva: true },
        orderBy: [{ EsPrincipal: "desc" }, { Id: "asc" }],
        select: { Id: true },
      });
      if (!principal) {
        throw createError.validation(
          "El comercio no tiene una sucursal activa para usar de depósito de pedidos",
        );
      }
      depositoId = principal.Id;
    }

    return tx.perfilProveedor.create({
      data: {
        TenantId,
        Descripcion: datos.descripcion ?? null,
        DepositoPedidosId: depositoId,
      },
      select: SELECT_PERFIL,
    });
  });

  return aPerfilDto(fila);
}
