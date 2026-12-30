/**
 * Quién es preventista y su acceso al depósito de pedidos (SPEC-CALLE-001 D4, D13, R3, R7).
 *
 * `filtroPreventista()` es la única definición: usuario sin baja ni bloqueo, con
 * `calle_preventa:get` por un perfil de empleado. El administrador tiene todos los permisos por
 * su tipo, y por eso aparece solo si además le ponen un perfil con ese permiso (Q10).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

type Db = Prisma.TransactionClient;

export const MENSAJE_PREVENTISTA_INVALIDO =
  "El preventista elegido no es un usuario activo con permiso de preventa";

export interface Preventista {
  id: number;
  nombre: string;
}

/** Un preventista ya asignado: `vigente` en falso es "Ya no es preventista" (C4). */
export interface PreventistaAsignado extends Preventista {
  vigente: boolean;
}

const filtroConPermiso = (tenantId: bigint, permiso: string) =>
  ({
    TenantId: tenantId,
    EstaEliminado: false,
    EstaBloqueado: false,
    PerfilUsuario: {
      some: {
        Perfiles: {
          Tipo: "EMPLEADO",
          EstaEliminado: false,
          PerfilPermiso: {
            some: { Permiso: { Clave: permiso, EstaEliminado: false } },
          },
        },
      },
    },
  }) satisfies Prisma.UsuarioWhereInput;

export const filtroPreventista = (tenantId: bigint) => filtroConPermiso(tenantId, "calle_preventa:get");
/** Repartidor: el mismo criterio, con `calle_reparto:get` (SPEC-CALLE-003 PQ6). */
export const filtroRepartidor = (tenantId: bigint) => filtroConPermiso(tenantId, "calle_reparto:get");

export const SELECT_NOMBRE_USUARIO = {
  Id: true,
  Nombre: true,
  Persona_Empleado: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
} satisfies Prisma.UsuarioSelect;

/** "Juan Pérez"; sin datos de la persona, el nombre de usuario. */
export function nombreDeUsuario(u: {
  Nombre: string;
  Persona_Empleado: { Persona: { Nombre: string; Apellido: string } };
}): string {
  const p = u.Persona_Empleado.Persona;
  return `${p.Nombre} ${p.Apellido}`.trim() || u.Nombre;
}

/** Los preventistas del comercio, por nombre. Único lector (PD6). */
export async function preventistasDelComercio(db: Db, tenantId: bigint): Promise<Preventista[]> {
  const usuarios = await db.usuario.findMany({
    where: filtroPreventista(tenantId),
    select: SELECT_NOMBRE_USUARIO,
  });
  return usuarios
    .map((u) => ({ id: Number(u.Id), nombre: nombreDeUsuario(u) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** 400 si no es un preventista del comercio (R3). */
export async function assertPreventista(db: Db, tenantId: bigint, id: number): Promise<void> {
  const cantidad = await db.usuario.count({
    where: { ...filtroPreventista(tenantId), Id: BigInt(id) },
  });
  if (cantidad !== 1) throw createError.validation(MENSAJE_PREVENTISTA_INVALIDO);
}

/** El depósito de pedidos del proveedor, que es donde trabaja la calle (D13). */
async function depositoDePedidos(db: Db, tenantId: bigint) {
  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId: tenantId },
    select: { DepositoPedidosId: true, DepositoPedidos: { select: { Nombre: true } } },
  });
  if (!perfil) throw createError.validation("Falta completar el perfil comercial");
  return { id: perfil.DepositoPedidosId, nombre: perfil.DepositoPedidos.Nombre };
}

/** Preventistas con sus clientes y si tienen acceso al depósito de pedidos actual. */
export async function listarPreventistas(db: Db, tenantId: bigint) {
  const deposito = await depositoDePedidos(db, tenantId);
  const [preventistas, accesos, clientes] = await Promise.all([
    preventistasDelComercio(db, tenantId),
    db.usuarioSucursal.findMany({
      where: { TenantId: tenantId, SucursalId: deposito.id },
      select: { UsuarioId: true },
    }),
    db.carteraCliente.groupBy({
      by: ["PreventistaUsuarioId"],
      where: { TenantId: tenantId, PersonaCliente: { Persona: { EstaEliminado: false } } },
      _count: { _all: true },
    }),
  ]);
  const conAcceso = new Set(accesos.map((a) => Number(a.UsuarioId)));
  const cantidad = new Map(clientes.map((c) => [Number(c.PreventistaUsuarioId), c._count._all]));
  return {
    deposito: { id: Number(deposito.id), nombre: deposito.nombre },
    data: preventistas.map((p) => ({
      ...p,
      clientes: cantidad.get(p.id) ?? 0,
      tieneAccesoDeposito: conAcceso.has(p.id),
    })),
  };
}

/**
 * Suma el depósito a las sucursales del preventista. No cambia su sucursal por defecto, salvo
 * que no tenga ninguna. Repetirlo no hace nada. Va dentro de una transacción.
 */
export async function darAccesoDeposito(tx: Db, tenantId: bigint, usuarioId: number) {
  await assertPreventista(tx, tenantId, usuarioId);
  const deposito = await depositoDePedidos(tx, tenantId);
  const UsuarioId = BigInt(usuarioId);
  const porDefecto = await tx.usuarioSucursal.count({
    where: { UsuarioId, TenantId: tenantId, EsDefault: true },
  });
  const { count } = await tx.usuarioSucursal.createMany({
    data: [
      { UsuarioId, SucursalId: deposito.id, TenantId: tenantId, EsDefault: porDefecto === 0 },
    ],
    skipDuplicates: true,
  });
  return { agregado: count > 0, deposito: { id: Number(deposito.id), nombre: deposito.nombre } };
}

/**
 * Los repartidores, para elegir el chofer de una carga (SPEC-CALLE-003 PQ6). Vacía con el módulo
 * apagado: no podrían verla en el teléfono.
 */
export async function listarRepartidores(db: Db, tenantId: bigint) {
  const perfil = await db.perfilProveedor.findUnique({
    where: { TenantId: tenantId },
    select: { ModuloPreventaActivo: true, DepositoPedidosId: true },
  });
  if (!perfil?.ModuloPreventaActivo) return [];
  const usuarios = await db.usuario.findMany({
    where: filtroRepartidor(tenantId),
    select: {
      ...SELECT_NOMBRE_USUARIO,
      EmpleadoId: true,
      Sucursales: { where: { SucursalId: perfil.DepositoPedidosId }, select: { SucursalId: true } },
    },
  });
  return usuarios
    .map((u) => ({
      empleadoId: Number(u.EmpleadoId),
      nombre: nombreDeUsuario(u),
      tieneAccesoDeposito: u.Sucursales.length > 0,
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
