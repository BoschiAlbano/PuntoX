/**
 * Control de acceso de `/api/calle/*` (SPEC-CALLE-002 D1, D3, R1, R7; SPEC-CALLE-003 R5).
 *
 * Toda ruta de calle empieza con `contextoCalle()`. La que recibe un cliente del preventista pasa
 * por `clienteDeMiCartera()`; la que recibe una carga o una parada, por `cargaMia()` o
 * `paradaMia()` (`cargas.ts`). Son los únicos controles de lo propio.
 */
import type { NextRequest } from "next/server";
import type { Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import { PermisoError } from "@/lib/requirePermiso";
import { clientesDeCartera } from "@/lib/preventa/cartera";
import { MENSAJE_PREVENTA_APAGADA } from "@/lib/preventa/modulo";

type Db = Prisma.TransactionClient;

/** Motivo en `details` del 403, para que la pantalla muestre el aviso que corresponde. */
export const MOTIVO_SIN_DEPOSITO = "SIN_ACCESO_DEPOSITO";
export const MOTIVO_MODULO_APAGADO = "MODULO_APAGADO";

export interface ContextoCalle {
  tenantId: bigint;
  usuarioId: bigint;
  /** El depósito de pedidos del perfil; nunca la sucursal que mande el teléfono */
  deposito: { id: bigint; nombre: string };
  isAdministrador: boolean;
  permissions: string[];
}

export type PermisoCalle = `calle_${"preventa" | "reparto"}:${"get" | "set"}`;

/** Lo que hacen los dos: cobrar, cargar gastos y rendir (SPEC-CALLE-003 D13). */
export const COBRAR_EN_LA_CALLE: PermisoCalle[] = ["calle_preventa:set", "calle_reparto:set"];

/** La sesión, si tiene alguno de los permisos. */
async function sesionCon(req: NextRequest, [permission, ...otros]: PermisoCalle[]) {
  try {
    return await getAuthContext({ req, permission, tipoComercio: "PROVEEDOR" });
  } catch (error) {
    if (otros.length === 0 || !(error instanceof PermisoError)) throw error;
    return sesionCon(req, otros);
  }
}

/**
 * Sesión, tipo de comercio, permiso (o alguno de varios), módulo prendido y acceso al depósito de
 * pedidos.
 */
export async function contextoCalle(
  req: NextRequest,
  permiso: PermisoCalle | PermisoCalle[],
): Promise<ContextoCalle> {
  const ctx = await sesionCon(req, [permiso].flat());
  const tenantId = BigInt(ctx.tenantId);
  const usuarioId = BigInt(ctx.usuarioId);
  const veTodo = ctx.isAdministrador || ctx.isSuperAdmin;

  const [perfil, sucursales] = await Promise.all([
    prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: {
        ModuloPreventaActivo: true,
        DepositoPedidosId: true,
        DepositoPedidos: { select: { Nombre: true } },
      },
    }),
    veTodo
      ? []
      : prisma.usuarioSucursal.findMany({
          where: { UsuarioId: usuarioId, TenantId: tenantId },
          select: { SucursalId: true },
        }),
  ]);
  if (!perfil?.ModuloPreventaActivo) {
    throw createError.forbidden(MENSAJE_PREVENTA_APAGADA, { motivo: MOTIVO_MODULO_APAGADO });
  }
  if (!veTodo && !sucursales.some((s) => s.SucursalId === perfil.DepositoPedidosId)) {
    throw createError.forbidden(
      `Pedile al administrador que te dé acceso a ${perfil.DepositoPedidos.Nombre}`,
      { motivo: MOTIVO_SIN_DEPOSITO },
    );
  }
  return {
    tenantId,
    usuarioId,
    deposito: { id: perfil.DepositoPedidosId, nombre: perfil.DepositoPedidos.Nombre },
    isAdministrador: veTodo,
    permissions: ctx.permissions,
  };
}

export const tienePermiso = (ctx: ContextoCalle, permiso: PermisoCalle) =>
  ctx.isAdministrador || ctx.permissions.includes("*") || ctx.permissions.includes(permiso);

/**
 * El cliente, si está en la cartera del usuario; si no, 404, también para el administrador (R1).
 * No distingue "no existe" de "es de otro": no se cuenta nada de clientes ajenos.
 */
export async function clienteDeMiCartera(
  db: Db,
  { tenantId, usuarioId }: Pick<ContextoCalle, "tenantId" | "usuarioId">,
  clienteId: number | bigint,
): Promise<bigint> {
  const fila = await db.carteraCliente.findFirst({
    where: {
      PersonaClienteId: BigInt(clienteId),
      TenantId: tenantId,
      PreventistaUsuarioId: usuarioId,
      PersonaCliente: { Persona: clientesDeCartera(tenantId) },
    },
    select: { PersonaClienteId: true },
  });
  if (!fila) throw createError.notFound("El cliente no está en tu cartera");
  return fila.PersonaClienteId;
}
