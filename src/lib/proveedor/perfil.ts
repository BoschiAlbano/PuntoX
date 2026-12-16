import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { assertSucursalActivaDelTenant } from "@/lib/tenant/pertenencia";
import { depositoEnUso } from "@/lib/proveedor/depositoEnUso";
import type { PerfilProveedorInput } from "@/lib/validations/perfilProveedor.schema";

/** Perfil comercial del proveedor tal como lo usa la pantalla. */
export interface PerfilProveedorDto {
  descripcion: string | null;
  /** `null` solo si el proveedor todavía no tiene perfil guardado. */
  depositoPedidosId: number | null;
  depositoPedidosNombre: string | null;
  fechaActualizacion: string | null;
  /** Monto mínimo del pedido, con IVA y sin percepciones; 0 = sin mínimo (SPEC-PROV-005 D5). */
  montoMinimoPedido: number;
  /** Acepta contra entrega (D6); por defecto sí. */
  aceptaContraEntrega: boolean;
  /** Acepta pago anticipado (D6); por defecto no. */
  aceptaAnticipado: boolean;
  /** Días de atraso que se toleran antes de revisar un pedido (D7). */
  diasToleranciaDeudaVencida: number;
  /** Todos los pedidos de las tiendas pasan por revisión (D7). */
  revisarTodosLosPedidos: boolean;
  /** Los clientes pueden retirar en el local (D17). */
  permiteRetiro: boolean;
  /** Días que dura la reserva de un pedido; 0 = no vence (SPEC-PROV-006 D11). */
  diasVigenciaReserva: number;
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
  MontoMinimoPedido: true,
  AceptaContraEntrega: true,
  AceptaAnticipado: true,
  DiasToleranciaDeudaVencida: true,
  RevisarTodosLosPedidos: true,
  PermiteRetiro: true,
  DiasVigenciaReserva: true,
  DepositoPedidos: { select: { Nombre: true } },
} as const;

type FilaPerfil = {
  Descripcion: string | null;
  DepositoPedidosId: bigint;
  FechaActualizacion: Date;
  MontoMinimoPedido: { toString(): string } | number | string;
  AceptaContraEntrega: boolean;
  AceptaAnticipado: boolean;
  DiasToleranciaDeudaVencida: number;
  RevisarTodosLosPedidos: boolean;
  PermiteRetiro: boolean;
  DiasVigenciaReserva: number;
  DepositoPedidos: { Nombre: string };
};

/** Valores de los campos de pedidos cuando todavía no hay perfil (los del esquema). */
const PEDIDOS_POR_DEFECTO = {
  montoMinimoPedido: 0,
  aceptaContraEntrega: true,
  aceptaAnticipado: false,
  diasToleranciaDeudaVencida: 0,
  revisarTodosLosPedidos: false,
  permiteRetiro: false,
  diasVigenciaReserva: 3,
} as const;

function aPerfilDto(fila: FilaPerfil | null): PerfilProveedorDto {
  if (!fila) {
    return {
      descripcion: null,
      depositoPedidosId: null,
      depositoPedidosNombre: null,
      fechaActualizacion: null,
      ...PEDIDOS_POR_DEFECTO,
    };
  }
  return {
    descripcion: fila.Descripcion,
    depositoPedidosId: Number(fila.DepositoPedidosId),
    depositoPedidosNombre: fila.DepositoPedidos.Nombre,
    fechaActualizacion: fila.FechaActualizacion.toISOString(),
    montoMinimoPedido: Number(fila.MontoMinimoPedido),
    aceptaContraEntrega: fila.AceptaContraEntrega,
    aceptaAnticipado: fila.AceptaAnticipado,
    diasToleranciaDeudaVencida: fila.DiasToleranciaDeudaVencida,
    revisarTodosLosPedidos: fila.RevisarTodosLosPedidos,
    permiteRetiro: fila.PermiteRetiro,
    diasVigenciaReserva: fila.DiasVigenciaReserva,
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

/** Campos de pedidos del perfil que llegan del body, listos para Prisma (solo lo que vino). */
function datosDePedidos(datos: PerfilProveedorInput) {
  return {
    ...(datos.montoMinimoPedido !== undefined
      ? { MontoMinimoPedido: datos.montoMinimoPedido }
      : {}),
    ...(datos.aceptaContraEntrega !== undefined
      ? { AceptaContraEntrega: datos.aceptaContraEntrega }
      : {}),
    ...(datos.aceptaAnticipado !== undefined
      ? { AceptaAnticipado: datos.aceptaAnticipado }
      : {}),
    ...(datos.diasToleranciaDeudaVencida !== undefined
      ? { DiasToleranciaDeudaVencida: datos.diasToleranciaDeudaVencida }
      : {}),
    ...(datos.revisarTodosLosPedidos !== undefined
      ? { RevisarTodosLosPedidos: datos.revisarTodosLosPedidos }
      : {}),
    ...(datos.permiteRetiro !== undefined ? { PermiteRetiro: datos.permiteRetiro } : {}),
    ...(datos.diasVigenciaReserva !== undefined
      ? { DiasVigenciaReserva: datos.diasVigenciaReserva }
      : {}),
  };
}

/**
 * Guarda la descripción, el depósito de pedidos y la configuración de pedidos
 * del proveedor (monto mínimo, condiciones, tolerancia, revisión, retiro y días de vigencia de la reserva).
 * `UltimoNumeroPedido` no se edita: lo mueve solo el envío de pedidos.
 *
 * - R6: el depósito tiene que ser una sucursal activa del comercio; se valida
 *   antes de escribir y, si no cumple, el perfil no cambia (400).
 * - D16 (PROV-005): el depósito no se cambia mientras tenga pedidos abiertos (400
 *   con el texto de `depositoEnUso`). Volver a guardar el mismo depósito no cuenta.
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
      select: { TenantId: true, DepositoPedidosId: true },
    });

    if (actual) {
      const cambiaDeposito =
        datos.depositoPedidosId !== undefined &&
        BigInt(datos.depositoPedidosId) !== actual.DepositoPedidosId;
      if (cambiaDeposito) {
        // Se toma la fila del perfil antes de contar: el envío de un pedido la
        // actualiza (número), así no se cuela un pedido entre el conteo y el cambio.
        await tx.$queryRaw`SELECT "TenantId" FROM "PerfilProveedor" WHERE "TenantId" = ${TenantId} FOR UPDATE`;
        const uso = await depositoEnUso(tx, TenantId, actual.DepositoPedidosId);
        if (uso.enUso) throw createError.validation(uso.mensaje!);
      }

      return tx.perfilProveedor.update({
        where: { TenantId },
        data: {
          ...(datos.descripcion !== undefined ? { Descripcion: datos.descripcion } : {}),
          ...(datos.depositoPedidosId !== undefined
            ? { DepositoPedidosId: BigInt(datos.depositoPedidosId) }
            : {}),
          ...datosDePedidos(datos),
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
        ...datosDePedidos(datos),
      },
      select: SELECT_PERFIL,
    });
  });

  return aPerfilDto(fila);
}
