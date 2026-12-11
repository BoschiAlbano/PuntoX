import { PerfilTipo, type Prisma } from "../../../prisma/generated/prisma";
import { bloquearClaveCompartida } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  GET_PERMISSIONS,
  PAGE_PERMISSIONS,
  SET_PERMISSIONS,
} from "@/lib/constants/permissions";

/**
 * Autorización efectiva de caja (SPEC-CAJA-001 T04).
 *
 * Helper acotado al núcleo de Caja: dentro de la transacción del writer toma los
 * locks de autorización en modo COMPARTIDO y relee desde la base el usuario, sus
 * roles/permisos, el acceso a la sucursal y el estado de la sucursal. El JWT, las
 * cachés y `app_metadata` NO son autoridad. No toma el lock de sucursal (T06).
 *
 * Orden de adquisición: `auth-usuario` y después `auth-rol` por cada rol efectivo,
 * en orden ascendente de ID. Las revocaciones (bloqueo de usuario, cambio de roles
 * o de permisos de un rol) toman las mismas claves en modo exclusivo.
 */

type Id = bigint | number;

/** Clave del lock de autorización de un usuario. */
export const claveAuthUsuario = (tenantId: Id, usuarioId: Id) =>
  `auth-usuario:${tenantId}:${usuarioId}`;

/** Clave del lock de autorización de un rol (perfil). */
export const claveAuthRol = (tenantId: Id, rolId: Id) =>
  `auth-rol:${tenantId}:${rolId}`;

export interface AutorizacionCajaParams {
  tenantId: Id;
  usuarioId: Id;
  sucursalId: Id;
}

export type CapacidadCaja =
  | "consultarCaja"
  | "operarCaja"
  | "supervisarConsulta"
  | "cierreExcepcional";

export interface AutorizacionCaja {
  tenantId: bigint;
  usuarioId: bigint;
  sucursalId: bigint;
  /** Existe en el comercio, no está eliminado ni bloqueado. */
  usuarioActivo: boolean;
  esSuperAdmin: boolean;
  /** ADMINISTRADOR del propio comercio (un SUPERADMIN no se cuenta acá). */
  esAdministrador: boolean;
  /** IDs de los roles asignados, ascendentes (son los que se bloquearon). */
  rolesIds: bigint[];
  /** Permisos efectivos de los roles vigentes (sin duplicados, formato `modulo:nivel`). */
  permisos: string[];
  /** La sucursal existe en el comercio y no está eliminada. */
  sucursalDelTenant: boolean;
  /** La sucursal está activa (además de existir en el comercio). */
  sucursalActiva: boolean;
  /** Tiene acceso a la sucursal: asignada, o ADMINISTRADOR/SUPERADMIN del comercio. */
  accesoSucursal: boolean;
  /** `caja:get` + acceso a la sucursal. */
  consultarCaja: boolean;
  /** `caja:set` + usuario activo + acceso vigente a una sucursal activa. */
  operarCaja: boolean;
  /** Consulta de supervisión: `caja_supervision` page+get, o ADMINISTRADOR/SUPERADMIN. */
  supervisarConsulta: boolean;
  /** Cierre excepcional: `caja_supervision` page+get+set, o ADMINISTRADOR/SUPERADMIN. */
  cierreExcepcional: boolean;
}

const ordenAscendente = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** Normaliza claves legacy con guión (`ventas-page` → `ventas:page`), igual que el JWT. */
const normalizarClave = (clave: string) => clave.replace(/-(page|get|set)$/, ":$1");

/**
 * Toma los locks de autorización (compartidos) y devuelve las capacidades efectivas
 * del usuario sobre la sucursal. Debe llamarse DENTRO de la transacción del writer.
 *
 * No lanza por falta de permisos: devuelve las capacidades en `false` y cada ruta
 * decide su error (usar `exigirCapacidad` para un 403 estándar).
 */
export async function resolverAutorizacionCaja(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
): Promise<AutorizacionCaja> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const sucursalId = BigInt(params.sucursalId);

  // 1) Lock del usuario (compartido): frena a una revocación exclusiva en curso.
  await bloquearClaveCompartida(tx, claveAuthUsuario(tenantId, usuarioId));

  // 2) Roles asignados (primera lectura, solo para saber qué bloquear), ascendentes.
  const asignados = await tx.perfilUsuario.findMany({
    where: { Usuario_Id: usuarioId, TenantId: tenantId },
    select: { Perfil_Id: true },
  });
  const rolesIds = Array.from(new Set(asignados.map((a) => a.Perfil_Id))).sort(
    ordenAscendente,
  );

  // 3) Lock de cada rol (compartido), en orden ascendente.
  for (const rolId of rolesIds) {
    await bloquearClaveCompartida(tx, claveAuthRol(tenantId, rolId));
  }

  // 4) Relectura de todo DESPUÉS de bloquear: lo leído antes no se usa para decidir.
  const usuario = await tx.usuario.findFirst({
    where: { Id: usuarioId, TenantId: tenantId, EstaEliminado: false },
    select: {
      Id: true,
      EstaBloqueado: true,
      PerfilUsuario: {
        where: { TenantId: tenantId },
        select: {
          Perfiles: {
            select: {
              Id: true,
              Tipo: true,
              TenantId: true,
              EstaEliminado: true,
              PerfilPermiso: {
                select: {
                  Permiso: { select: { Clave: true, EstaEliminado: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  const sucursal = await tx.sucursal.findFirst({
    where: { Id: sucursalId, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true, EstaActiva: true },
  });
  const sucursalDelTenant = !!sucursal;
  const sucursalActiva = !!sucursal?.EstaActiva;

  const usuarioActivo = !!usuario && !usuario.EstaBloqueado;

  // Si hay un rol que no se bloqueó (no debería pasar: el cambio de roles toma el
  // lock exclusivo del usuario), se corta antes de decidir con datos sin proteger.
  const bloqueados = new Set(rolesIds);
  const perfiles = (usuario?.PerfilUsuario ?? []).map((pu) => pu.Perfiles);
  if (perfiles.some((p) => !bloqueados.has(p.Id))) {
    throw createError.conflict(
      "Los roles del usuario cambiaron mientras se validaba la operación: reintentá",
    );
  }

  // Roles vigentes: no eliminados y del comercio (un SUPERADMIN puede ser global).
  const vigentes = perfiles.filter(
    (p) =>
      !p.EstaEliminado &&
      (p.TenantId === tenantId || p.Tipo === PerfilTipo.SUPERADMIN),
  );
  const esSuperAdmin =
    usuarioActivo && vigentes.some((p) => p.Tipo === PerfilTipo.SUPERADMIN);
  const esAdministrador =
    usuarioActivo &&
    !esSuperAdmin &&
    vigentes.some(
      (p) => p.Tipo === PerfilTipo.ADMINISTRADOR && p.TenantId === tenantId,
    );
  const total = esSuperAdmin || esAdministrador;

  const permisos = Array.from(
    new Set(
      vigentes.flatMap((p) =>
        p.PerfilPermiso.filter((pp) => pp.Permiso && !pp.Permiso.EstaEliminado)
          .map((pp) => normalizarClave(pp.Permiso!.Clave))
          .filter((c) => c),
      ),
    ),
  );

  // Acceso a la sucursal: ADMINISTRADOR/SUPERADMIN, todas las de su comercio; el
  // resto, solo las asignadas en UsuarioSucursal.
  let accesoSucursal = false;
  if (usuarioActivo && sucursalDelTenant) {
    accesoSucursal = total
      ? true
      : (await tx.usuarioSucursal.count({
          where: { UsuarioId: usuarioId, SucursalId: sucursalId, TenantId: tenantId },
        })) > 0;
  }

  // Igual que getAuthContext: ADMINISTRADOR y SUPERADMIN no dependen de claves sueltas.
  const tiene = (permiso: string) => total || permisos.includes(permiso);

  const consultarCaja =
    accesoSucursal && tiene(GET_PERMISSIONS.CAJA);
  const operarCaja =
    accesoSucursal && sucursalActiva && tiene(SET_PERMISSIONS.CAJA);
  const supervisarConsulta =
    accesoSucursal &&
    (total ||
      (tiene(PAGE_PERMISSIONS.CAJA_SUPERVISION) &&
        tiene(GET_PERMISSIONS.CAJA_SUPERVISION)));
  const cierreExcepcional =
    accesoSucursal &&
    (total ||
      (tiene(PAGE_PERMISSIONS.CAJA_SUPERVISION) &&
        tiene(GET_PERMISSIONS.CAJA_SUPERVISION) &&
        tiene(SET_PERMISSIONS.CAJA_SUPERVISION)));

  return {
    tenantId,
    usuarioId,
    sucursalId,
    usuarioActivo,
    esSuperAdmin,
    esAdministrador,
    rolesIds,
    permisos,
    sucursalDelTenant,
    sucursalActiva,
    accesoSucursal,
    consultarCaja,
    operarCaja,
    supervisarConsulta,
    cierreExcepcional,
  };
}

/**
 * El writer chequea acá su permiso funcional (ej. `ventas:set`, `gastos`...). Exige
 * `operarCaja` (caja:set + acceso vigente) Y el permiso de dominio. ADMINISTRADOR y
 * SUPERADMIN lo tienen siempre, como en `getAuthContext`. `caja_supervision:set` no
 * alcanza: nunca habilita operar.
 */
export function permisoDeDominio(
  autorizacion: AutorizacionCaja,
  permiso: string,
): boolean {
  if (!autorizacion.operarCaja) return false;
  if (autorizacion.esSuperAdmin || autorizacion.esAdministrador) return true;
  return autorizacion.permisos.includes(permiso);
}

/** Lanza un 403 si la capacidad no está concedida. */
export function exigirCapacidad(
  autorizacion: AutorizacionCaja,
  capacidad: CapacidadCaja,
  mensaje = "No tenés permiso para realizar esta operación de caja",
): void {
  if (!autorizacion[capacidad]) throw createError.forbidden(mensaje);
}
