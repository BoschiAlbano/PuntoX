import type { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  permisoDeDominio,
  resolverAutorizacionCaja,
  type AutorizacionCaja,
  type AutorizacionCajaParams,
} from "./autorizacionCaja";
import {
  modalidadDisponibleEtapa1,
  type ModalidadCaja,
} from "./configuracionModalidad";

/**
 * Sesión de caja efectiva (SPEC-CAJA-001 T06).
 *
 * Resultado pequeño y común para TURNO_UNICO y COMPARTIDA: la caja abierta de la
 * sucursal, su modalidad, el responsable y las capacidades del usuario. Sin
 * Strategy ni Factory: una sola función con la tabla de permisos del plan
 * ("Permisos efectivos"). POR_USUARIO (SPEC-CAJA-002) se agrega acá mismo,
 * reutilizando `UsuarioAperturaId` como dueño.
 *
 * Orden de locks de `resolverSesionCaja` (plan, "Locks, transacciones y
 * conflictos"): (2) `auth-usuario`, (3) `auth-rol` por rol efectivo (dentro de
 * `resolverAutorizacionCaja`, en modo compartido) y (4) `caja:{tenant}:{sucursal}`
 * exclusivo. El que llama toma ANTES `caja-config` si lee o cambia la modalidad
 * (la apertura) y DESPUÉS los de contador/filas. La caja se lee recién con los
 * locks tomados.
 */

type Id = bigint | number;

/** Clave del lock exclusivo de la sesión de caja de una sucursal. */
export const claveCajaSucursal = (tenantId: Id, sucursalId: Id) =>
  `caja:${tenantId}:${sucursalId}`;

/** Clave del lock de configuración de modalidad del comercio. */
export const claveCajaConfig = (tenantId: Id) => `caja-config:${tenantId}`;

/** Datos del responsable (quien abrió) que necesitan las pantallas y los mensajes. */
const incluirResponsable = {
  Usuario_Caja_UsuarioAperturaIdToUsuario: {
    select: {
      Id: true,
      Nombre: true,
      Persona_Empleado: {
        select: { Persona: { select: { Nombre: true, Apellido: true } } },
      },
    },
  },
} satisfies Prisma.CajaInclude;

/** Caja abierta con los datos del responsable. */
export type CajaAbierta = Prisma.CajaGetPayload<{
  include: typeof incluirResponsable;
}>;

export interface CapacidadesSesionCaja {
  /** Ver la sesión (caja:get o supervisión de consulta, con acceso a la sucursal). */
  consultar: boolean;
  /** Escribir movimientos financieros en la caja (ventas, gastos, cobros...). */
  operar: boolean;
  /** Cierre ordinario: solo el responsable con `caja:set` vigente. */
  cerrarOrdinariamente: boolean;
  /** Cierre excepcional de supervisión (`caja_supervision:set`, ADMINISTRADOR, SUPERADMIN). */
  cerrarExcepcionalmente: boolean;
}

export interface SesionCaja {
  /** Caja abierta de la sucursal, o null si no hay. */
  caja: CajaAbierta | null;
  /** `Caja.ModalidadCaja` de la sesión (copia efectiva al abrir). Null sin caja. */
  modalidad: ModalidadCaja | null;
  /** false si la caja guarda una modalidad que la etapa 1 no habilita (POR_USUARIO). */
  modalidadDisponible: boolean;
  /** `UsuarioAperturaId` de la caja. Null sin caja. */
  responsableId: bigint | null;
  /** El usuario que consulta es el responsable. */
  esResponsable: boolean;
  /**
   * COMPARTIDA con el responsable bloqueado, sin `caja:set` o sin acceso a la
   * sucursal: nadie opera ni cierra ordinariamente; solo queda el cierre excepcional.
   */
  suspendida: boolean;
  autorizacion: AutorizacionCaja;
  capacidades: CapacidadesSesionCaja;
}

/** Sesión con caja abierta (la que devuelve `exigirCajaParaEscritura`). */
export type SesionCajaAbierta = SesionCaja & {
  caja: CajaAbierta;
  modalidad: ModalidadCaja;
  responsableId: bigint;
};

/** Nombre para mostrar de quien abrió la caja. */
export function nombreResponsable(caja: CajaAbierta | null): string | null {
  const u = caja?.Usuario_Caja_UsuarioAperturaIdToUsuario;
  if (!u) return null;
  // Persona_Empleado es una relación 1 a 1 (objeto); se acepta también un arreglo
  // porque así la leía el código viejo de /api/caja.
  const empleado = u.Persona_Empleado as unknown;
  const persona = (Array.isArray(empleado) ? empleado[0] : empleado) as
    | { Persona?: { Nombre: string; Apellido: string } }
    | null
    | undefined;
  if (persona?.Persona) {
    return `${persona.Persona.Nombre} ${persona.Persona.Apellido}`.trim();
  }
  return u.Nombre ?? null;
}

/**
 * Devuelve un cliente igual al recibido pero cuyos locks advisory no hacen nada.
 *
 * Sirve para leer la autorización de OTRO usuario (el responsable) o para las
 * lecturas de pantalla reutilizando exactamente la lógica de
 * `resolverAutorizacionCaja`, sin duplicar las reglas de permisos. Tomar los
 * locks de otro usuario después de `caja:{t}:{s}` rompería el orden único
 * (usuario → roles → sucursal), y una lectura de pantalla no debe frenar ni
 * esperar a una revocación.
 */
function sinLocks(db: Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "$executeRaw") return async () => 0;
      return Reflect.get(target, prop);
    },
  });
}

/**
 * ¿El responsable de una caja COMPARTIDA todavía puede operar?
 *
 * Se lee desde la base SIN tomar sus locks (ver `sinLocks`). Es seguro: una
 * revocación del responsable que confirma antes de esta lectura se ve (READ
 * COMMITTED), y una que confirma después queda serializada como "operación ya
 * iniciada" (plan: un write ya serializado puede terminar antes de que retorne la
 * revocación; lo iniciado después de que confirme se deniega). Solo el estado del
 * usuario que opera necesita locks para decidir con datos protegidos.
 */
async function responsableHabilitado(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  responsableId: bigint,
): Promise<boolean> {
  const autorizacion = await resolverAutorizacionCaja(sinLocks(tx), {
    tenantId: params.tenantId,
    usuarioId: responsableId,
    sucursalId: params.sucursalId,
  });
  return autorizacion.operarCaja;
}

interface EntradaCapacidades {
  autorizacion: AutorizacionCaja;
  caja: CajaAbierta | null;
  /** Estado del responsable; solo hace falta en COMPARTIDA si no es el propio usuario. */
  responsableHabilitado: boolean;
}

/**
 * Tabla de capacidades del plan ("Permisos efectivos"). Pura: no toca la base.
 *
 * - TURNO_UNICO: opera y cierra ordinariamente solo el responsable con `caja:set`.
 * - COMPARTIDA: opera cualquier usuario con `caja:set` y acceso a la sucursal,
 *   siempre que el responsable siga habilitado; el cierre ordinario es solo del responsable.
 * - POR_USUARIO guardado: no disponible en etapa 1, solo se puede consultar.
 */
export function calcularCapacidades({
  autorizacion,
  caja,
  responsableHabilitado,
}: EntradaCapacidades): CapacidadesSesionCaja {
  const consultar = autorizacion.consultarCaja || autorizacion.supervisarConsulta;
  const sinAcciones = {
    consultar,
    operar: false,
    cerrarOrdinariamente: false,
    cerrarExcepcionalmente: false,
  };
  if (!caja) return sinAcciones;

  const modalidad = caja.ModalidadCaja as ModalidadCaja;
  if (!modalidadDisponibleEtapa1(modalidad)) return sinAcciones;

  const esResponsable = caja.UsuarioAperturaId === autorizacion.usuarioId;
  const puedeComoResponsable = esResponsable && autorizacion.operarCaja;
  const cerrarExcepcionalmente = autorizacion.cierreExcepcional;

  if (modalidad === "COMPARTIDA") {
    return {
      consultar,
      operar: autorizacion.operarCaja && responsableHabilitado,
      cerrarOrdinariamente: puedeComoResponsable,
      cerrarExcepcionalmente,
    };
  }

  // TURNO_UNICO
  return {
    consultar,
    operar: puedeComoResponsable,
    cerrarOrdinariamente: puedeComoResponsable,
    cerrarExcepcionalmente,
  };
}

/** Lee la caja abierta de la sucursal y arma la sesión con las capacidades. */
async function armarSesion(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  autorizacion: AutorizacionCaja,
): Promise<SesionCaja> {
  // Hasta dos filas: más de una abierta rompe el invariante de la etapa 1 y se
  // aborta sin autocorregir (plan, "Datos y migración futura").
  const abiertas = await tx.caja.findMany({
    where: {
      TenantId: autorizacion.tenantId,
      SucursalId: autorizacion.sucursalId,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    },
    include: incluirResponsable,
    orderBy: { Id: "asc" },
    take: 2,
  });
  if (abiertas.length > 1) {
    throw createError.conflict(
      "Hay más de una caja abierta en esta sucursal; no se puede operar hasta que se revise",
    );
  }

  const caja = abiertas[0] ?? null;
  const modalidad = caja ? (caja.ModalidadCaja as ModalidadCaja) : null;
  const modalidadDisponible = modalidad ? modalidadDisponibleEtapa1(modalidad) : true;
  const responsableId = caja?.UsuarioAperturaId ?? null;
  const esResponsable = responsableId === autorizacion.usuarioId;

  // Solo COMPARTIDA depende del estado del responsable, y solo si lo mira otra
  // persona con ganas de operar: el propio responsable ya está resuelto con locks.
  let habilitado = true;
  if (
    caja &&
    modalidad === "COMPARTIDA" &&
    responsableId !== null &&
    autorizacion.operarCaja
  ) {
    habilitado = esResponsable
      ? autorizacion.operarCaja
      : await responsableHabilitado(tx, params, responsableId);
  }

  const capacidades = calcularCapacidades({
    autorizacion,
    caja,
    responsableHabilitado: habilitado,
  });

  return {
    caja,
    modalidad,
    modalidadDisponible,
    responsableId,
    esResponsable,
    suspendida:
      !!caja && modalidad === "COMPARTIDA" && autorizacion.operarCaja && !habilitado,
    autorizacion,
    capacidades,
  };
}

/**
 * Resuelve la sesión de caja de la sucursal para una ESCRITURA. Debe correr
 * dentro de la transacción del writer y después de `configurarTimeoutLocks`.
 *
 * 1) `resolverAutorizacionCaja`: locks compartidos de usuario y roles, y releída.
 * 2) `caja:{tenant}:{sucursal}` exclusivo: serializa aperturas, cierres y escrituras.
 * 3) Recién ahí lee la caja abierta de ESA sucursal.
 */
export async function resolverSesionCaja(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
): Promise<SesionCaja> {
  const autorizacion = await resolverAutorizacionCaja(tx, params);
  await bloquearClave(
    tx,
    claveCajaSucursal(autorizacion.tenantId, autorizacion.sucursalId),
  );
  return armarSesion(tx, params, autorizacion);
}

/**
 * Variante de SOLO LECTURA para pantallas (`GET /api/caja`): sin ningún lock.
 * Un GET que tomara `caja:` exclusivo frenaría a todas las ventas de la
 * sucursal, y uno con locks compartidos esperaría detrás de una revocación. Las
 * capacidades que devuelve son informativas: cada escritura vuelve a resolver
 * todo con `resolverSesionCaja` dentro de su transacción.
 */
export async function consultarSesionCaja(
  db: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
): Promise<SesionCaja> {
  const lectura = sinLocks(db);
  const autorizacion = await resolverAutorizacionCaja(lectura, params);
  return armarSesion(lectura, params, autorizacion);
}

export interface OpcionesExigirCaja {
  /** Permiso funcional del comando (ej. `ventas:set`); si se pasa, también se exige. */
  permisoDominio?: string;
}

/**
 * Para los writers financieros (T07–T11): resuelve la sesión con locks y exige
 * que se pueda escribir.
 *
 * - 403 si el usuario no puede operar caja en la sucursal (sin `caja:set`,
 *   bloqueado, sin acceso), no es el responsable en TURNO_UNICO, o falta el
 *   permiso de dominio. COMPARTIDA suspendida también es 403, con motivo.
 * - 409 si no hay caja abierta en la sucursal o su modalidad no está disponible.
 */
export async function exigirCajaParaEscritura(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  opciones: OpcionesExigirCaja = {},
): Promise<SesionCajaAbierta> {
  const sesion = await resolverSesionCaja(tx, params);

  // Primero el permiso: quien no puede operar la sucursal no se entera del estado de su caja.
  if (!sesion.autorizacion.operarCaja) {
    throw createError.forbidden("No tenés permiso para operar la caja de esta sucursal");
  }
  if (!sesion.caja || !sesion.modalidad || sesion.responsableId === null) {
    throw createError.conflict("No hay una caja abierta en esta sucursal");
  }
  if (!sesion.modalidadDisponible) {
    throw createError.conflict(
      "La modalidad de esta caja todavía no está disponible",
      { modalidad: sesion.modalidad },
    );
  }
  if (!sesion.capacidades.operar) {
    if (sesion.suspendida) {
      throw createError.forbidden(
        "La caja compartida está suspendida: el responsable ya no puede operarla. Pedí un cierre excepcional a supervisión",
        { motivo: "SESION_SUSPENDIDA" },
      );
    }
    throw createError.forbidden(
      `La caja está a cargo de ${nombreResponsable(sesion.caja) ?? "otro usuario"}: solo el responsable puede operarla`,
      { motivo: "NO_ES_RESPONSABLE" },
    );
  }
  if (
    opciones.permisoDominio &&
    !permisoDeDominio(sesion.autorizacion, opciones.permisoDominio)
  ) {
    throw createError.forbidden("No tenés permiso para realizar esta operación");
  }

  return sesion as SesionCajaAbierta;
}
