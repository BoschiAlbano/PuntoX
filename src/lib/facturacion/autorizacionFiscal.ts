import { PerfilTipo, type Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";
import {
  GET_PERMISSIONS,
  PAGE_PERMISSIONS,
  SET_PERMISSIONS,
} from "@/lib/constants/permissions";

/**
 * Autorización fiscal efectiva (SPEC-FISC-003 T02, matriz de §7).
 *
 * Es de solo lectura: no toma locks ni muta nada. Relee desde la base el usuario,
 * sus roles/permisos y su acceso a la sucursal DEL COMPROBANTE (no alcanza con el
 * header `x-sucursal-id`). El JWT y las cachés no son autoridad: las rutas que
 * mutan lo llaman antes de adquirir cualquier lease.
 *
 * ADMINISTRADOR y SUPERADMIN tienen todas las capacidades sin asignación de rol
 * (decisión de Albano, 10/12/2026). Un usuario bloqueado o eliminado no tiene nada.
 */

type Id = bigint | number;

export interface AutorizacionFiscalParams {
  tenantId: Id;
  usuarioId: Id;
  /** Sucursal del comprobante (`Comprobante.SucursalId`). */
  sucursalId: Id;
}

export type CapacidadFiscal =
  | "consultarComprobantes"
  | "verificarArca"
  | "gestionarComprobantes"
  | "elegirOportunidad"
  | "supervisarConsulta"
  | "resolverInconsistencias"
  | "configurar";

export interface AutorizacionFiscal {
  tenantId: bigint;
  usuarioId: bigint;
  sucursalId: bigint;
  /** Existe en el comercio, no está eliminado ni bloqueado. */
  usuarioActivo: boolean;
  esSuperAdmin: boolean;
  /** ADMINISTRADOR del propio comercio (un SUPERADMIN no se cuenta acá). */
  esAdministrador: boolean;
  /** Permisos efectivos de los roles vigentes (sin duplicados, formato `modulo:nivel`). */
  permisos: string[];
  /** La sucursal existe en el comercio y no está eliminada. */
  sucursalDelTenant: boolean;
  /** Tiene acceso a la sucursal: asignada, o ADMINISTRADOR/SUPERADMIN del comercio. */
  accesoSucursal: boolean;
  /** `comprobantes:get` + acceso a la sucursal (consulta, historial y detalle). */
  consultarComprobantes: boolean;
  /** `comprobantes:get` + acceso a la sucursal. Solo lectura: nunca emite ni persiste CAE. */
  verificarArca: boolean;
  /** `comprobantes:set` + acceso: reprocesar, autorizar pendientes, recuperar, lotes. */
  gestionarComprobantes: boolean;
  /** `facturacion:set` + acceso: elegir la oportunidad de autorización. No resuelve inconsistencias. */
  elegirOportunidad: boolean;
  /** `facturacion_supervision` page+get + acceso, o ADMINISTRADOR/SUPERADMIN. */
  supervisarConsulta: boolean;
  /** `facturacion_supervision` page+get+set + acceso, o ADMINISTRADOR/SUPERADMIN. */
  resolverInconsistencias: boolean;
  /** `configuracion:set` + acceso: políticas, CUIT, certificados y puntos de venta. */
  configurar: boolean;
}

/** Normaliza claves legacy con guión (`ventas-page` → `ventas:page`), igual que el JWT. */
const normalizarClave = (clave: string) => clave.replace(/-(page|get|set)$/, ":$1");

const SIN_CAPACIDADES = {
  consultarComprobantes: false,
  verificarArca: false,
  gestionarComprobantes: false,
  elegirOportunidad: false,
  supervisarConsulta: false,
  resolverInconsistencias: false,
  configurar: false,
} as const;

/**
 * Devuelve las capacidades fiscales efectivas del usuario sobre la sucursal del
 * comprobante. No lanza por falta de permisos: devuelve las capacidades en `false`
 * y cada ruta decide su error (`exigirCapacidadFiscal` da un 403 estándar).
 * Siempre filtra por `TenantId`.
 */
export async function resolverAutorizacionFiscal(
  db: Prisma.TransactionClient,
  params: AutorizacionFiscalParams,
): Promise<AutorizacionFiscal> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const sucursalId = BigInt(params.sucursalId);

  const usuario = await db.usuario.findFirst({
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

  const sucursal = await db.sucursal.findFirst({
    where: { Id: sucursalId, TenantId: tenantId, EstaEliminado: false },
    select: { Id: true },
  });
  const sucursalDelTenant = !!sucursal;

  const usuarioActivo = !!usuario && !usuario.EstaBloqueado;

  // Roles vigentes: no eliminados y del comercio (un SUPERADMIN puede ser global).
  const perfiles = (usuario?.PerfilUsuario ?? []).map((pu) => pu.Perfiles);
  const vigentes = usuarioActivo
    ? perfiles.filter(
        (p) =>
          !p.EstaEliminado &&
          (p.TenantId === tenantId || p.Tipo === PerfilTipo.SUPERADMIN),
      )
    : [];
  const esSuperAdmin = vigentes.some((p) => p.Tipo === PerfilTipo.SUPERADMIN);
  const esAdministrador =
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

  // Acceso a la sucursal del comprobante: ADMINISTRADOR/SUPERADMIN, todas las de su
  // comercio; el resto, solo las asignadas en UsuarioSucursal.
  let accesoSucursal = false;
  if (usuarioActivo && sucursalDelTenant) {
    accesoSucursal = total
      ? true
      : (await db.usuarioSucursal.count({
          where: { UsuarioId: usuarioId, SucursalId: sucursalId, TenantId: tenantId },
        })) > 0;
  }

  const base = {
    tenantId,
    usuarioId,
    sucursalId,
    usuarioActivo,
    esSuperAdmin,
    esAdministrador,
    permisos,
    sucursalDelTenant,
    accesoSucursal,
  };
  if (!accesoSucursal) return { ...base, ...SIN_CAPACIDADES };

  // Igual que getAuthContext: ADMINISTRADOR y SUPERADMIN no dependen de claves sueltas.
  const tiene = (permiso: string) => total || permisos.includes(permiso);

  const supervisarConsulta =
    tiene(PAGE_PERMISSIONS.FACTURACION_SUPERVISION) &&
    tiene(GET_PERMISSIONS.FACTURACION_SUPERVISION);

  return {
    ...base,
    consultarComprobantes: tiene(GET_PERMISSIONS.COMPROBANTES),
    verificarArca: tiene(GET_PERMISSIONS.COMPROBANTES),
    gestionarComprobantes: tiene(SET_PERMISSIONS.COMPROBANTES),
    elegirOportunidad: tiene(SET_PERMISSIONS.FACTURACION),
    supervisarConsulta,
    resolverInconsistencias:
      supervisarConsulta && tiene(SET_PERMISSIONS.FACTURACION_SUPERVISION),
    configurar: tiene(SET_PERMISSIONS.CONFIGURACION),
  };
}

/** Lanza un 403 si la capacidad no está concedida. */
export function exigirCapacidadFiscal(
  autorizacion: AutorizacionFiscal,
  capacidad: CapacidadFiscal,
  mensaje = "No tenés permiso para realizar esta operación fiscal",
): void {
  if (!autorizacion[capacidad]) throw createError.forbidden(mensaje);
}
