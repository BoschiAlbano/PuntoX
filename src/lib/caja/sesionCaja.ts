import type { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave, bloquearClaveCompartida } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  permisoDeDominio,
  resolverAutorizacionCaja,
  type AutorizacionCaja,
  type AutorizacionCajaParams,
} from "./autorizacionCaja";
import {
  MODALIDAD_CAJA_POR_DEFECTO,
  resolverModalidadSucursal,
  type ModalidadCaja,
} from "./configuracionModalidad";

/**
 * Sesión de caja efectiva (SPEC-CAJA-001 T06, SPEC-CAJA-002 T04).
 *
 * Resultado pequeño y común para las tres modalidades: la caja abierta que le
 * corresponde al usuario, su modalidad, el responsable y las capacidades. Sin
 * Strategy ni Factory: una sola función con la tabla de permisos del plan
 * ("Permisos efectivos").
 *
 * - TURNO_UNICO y COMPARTIDA: una caja abierta por sucursal.
 * - POR_USUARIO: una caja por cajero. El resolver lee SOLO la que tiene
 *   `UsuarioAperturaId = usuarioId`; nunca devuelve la de otro. La supervisión mira
 *   cajas ajenas con `consultarCajaPorId` y nunca opera.
 *
 * Orden de locks de `resolverSesionCaja` (plan, "Locks, transacciones y
 * conflictos"): (2) `auth-usuario`, (3) `auth-rol` por rol efectivo (dentro de
 * `resolverAutorizacionCaja`, en modo compartido) y (4) `caja:{tenant}:{sucursal}`
 * en el modo que pida el que llama (ver `ModoSesionCaja`). El que llama toma ANTES `caja-config` si lee o cambia la modalidad
 * (la apertura) y DESPUÉS los de contador/filas. La caja se lee recién con los
 * locks tomados.
 */

type Id = bigint | number;

/** Clave del lock exclusivo de la sesión de caja de una sucursal. */
export const claveCajaSucursal = (tenantId: Id, sucursalId: Id) =>
  `caja:${tenantId}:${sucursalId}`;

/** Clave del lock de configuración de modalidad del comercio. */
export const claveCajaConfig = (tenantId: Id) => `caja-config:${tenantId}`;

/** Mensajes del catálogo de errores de la spec (§7.2). */
const MENSAJES = {
  sinCajaPropia: "No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.",
  sinCajaSucursal: "No hay una caja abierta en esta sucursal",
  cajaAjena: "No podés operar ni cerrar ordinariamente la caja de otro usuario.",
  sinPermiso: "Permiso insuficiente para ejecutar esta acción.",
  sinAccesoSucursal: "No tenés acceso habilitado a esta sucursal.",
  variasAbiertas:
    "Hay más de una caja abierta en esta sucursal; no se puede operar hasta que se revise",
  variasPropias:
    "Tenés más de una caja abierta en esta sucursal; no se puede operar hasta que se revise",
} as const;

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
  /**
   * Caja abierta que le corresponde al usuario (la de la sucursal; en POR_USUARIO,
   * la suya), o null si no hay.
   */
  caja: CajaAbierta | null;
  /** `Caja.ModalidadCaja` de la sesión (copia efectiva al abrir). Null sin caja. */
  modalidad: ModalidadCaja | null;
  /**
   * Modalidad de las cajas abiertas de la sucursal, aunque ninguna sea del usuario
   * (en POR_USUARIO sirve para decir "abrí tu caja"). Null si no hay ninguna abierta.
   */
  modalidadCajasAbiertas: ModalidadCaja | null;
  /** `UsuarioAperturaId` de la caja. Null sin caja. */
  responsableId: bigint | null;
  /** El usuario que consulta es el responsable. */
  esResponsable: boolean;
  /**
   * COMPARTIDA con el responsable bloqueado, sin `caja:set` o sin acceso a la
   * sucursal: nadie opera ni cierra ordinariamente; solo queda el cierre excepcional.
   * POR_USUARIO: el titular de esa caja perdió su habilitación (afecta solo a su caja).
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
 *
 * Exportado para el resto de `src/lib/caja/` (pendientes, monitor y consolidados),
 * que leen el estado de otros titulares con la misma técnica.
 */
export function sinLocks(db: Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "$executeRaw") return async () => 0;
      return Reflect.get(target, prop);
    },
  });
}

/**
 * ¿El responsable (o titular) de una caja todavía puede operar?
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

/** Clave de un titular en una sucursal, para los conjuntos de `titularesHabilitados`. */
export const claveTitular = (usuarioId: Id, sucursalId: Id) => `${sucursalId}:${usuarioId}`;

/**
 * Estado de varios titulares de golpe (monitor y consolidados, SPEC-CAJA-002 T08):
 * devuelve las claves (`claveTitular`) de los que siguen habilitados para operar la
 * caja de SU sucursal (`operarCaja`: caja:set + acceso vigente a una sucursal
 * activa). Los que no están en el conjunto son titulares suspendidos.
 *
 * Es informativo y sin locks (ver `responsableHabilitado`): cada escritura y cada
 * cierre vuelven a validar con locks. Lee cada par (titular, sucursal) una sola vez,
 * en paralelo.
 */
export async function titularesHabilitados(
  db: Prisma.TransactionClient,
  params: { tenantId: Id; titulares: { usuarioId: Id; sucursalId: Id }[] },
): Promise<Set<string>> {
  const lectura = sinLocks(db);
  const pares = new Map<string, { usuarioId: Id; sucursalId: Id }>();
  for (const t of params.titulares) {
    pares.set(claveTitular(t.usuarioId, t.sucursalId), t);
  }
  const habilitados = new Set<string>();
  await Promise.all(
    Array.from(pares.entries()).map(async ([clave, t]) => {
      const autorizacion = await resolverAutorizacionCaja(lectura, {
        tenantId: params.tenantId,
        usuarioId: t.usuarioId,
        sucursalId: t.sucursalId,
      });
      if (autorizacion.operarCaja) habilitados.add(clave);
    }),
  );
  return habilitados;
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
 * - POR_USUARIO: opera y cierra ordinariamente solo el titular con `caja:set`
 *   vigente (si lo perdió, su caja queda sin escrituras ni cierre ordinario, sin
 *   afectar a las demás). La supervisión consulta y cierra en forma excepcional,
 *   nunca opera (CAJA2-RN-04). Con `caja:get` sin supervisión solo se ve la caja propia.
 * - Una caja ya cerrada solo se puede consultar (CAJA2-RN-05).
 */
export function calcularCapacidades({
  autorizacion,
  caja,
  responsableHabilitado,
}: EntradaCapacidades): CapacidadesSesionCaja {
  const consultarGeneral = autorizacion.consultarCaja || autorizacion.supervisarConsulta;
  if (!caja) {
    return {
      consultar: consultarGeneral,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    };
  }

  const modalidad = caja.ModalidadCaja as ModalidadCaja;
  const esResponsable = caja.UsuarioAperturaId === autorizacion.usuarioId;
  const puedeComoResponsable = esResponsable && autorizacion.operarCaja;

  const consultar =
    modalidad === "POR_USUARIO"
      ? autorizacion.supervisarConsulta || (esResponsable && autorizacion.consultarCaja)
      : consultarGeneral;

  if (caja.FechaCierre != null || caja.UsuarioCierreId != null) {
    return {
      consultar,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    };
  }

  const cerrarExcepcionalmente = autorizacion.cierreExcepcional;

  if (modalidad === "COMPARTIDA") {
    return {
      consultar,
      operar: autorizacion.operarCaja && responsableHabilitado,
      cerrarOrdinariamente: puedeComoResponsable,
      cerrarExcepcionalmente,
    };
  }

  // TURNO_UNICO y POR_USUARIO: solo el responsable (titular) con caja:set vigente.
  return {
    consultar,
    operar: puedeComoResponsable,
    cerrarOrdinariamente: puedeComoResponsable,
    cerrarExcepcionalmente,
  };
}

/** Filtro de las cajas abiertas de una sucursal del comercio. */
const dondeAbiertas = (tenantId: bigint, sucursalId: bigint) => ({
  TenantId: tenantId,
  SucursalId: sucursalId,
  FechaCierre: null,
  UsuarioCierreId: null,
  EstaEliminado: false,
});

/** Caja abierta que le corresponde al usuario y modalidad de las abiertas de la sucursal. */
interface CajaDelUsuario {
  caja: CajaAbierta | null;
  modalidadCajasAbiertas: ModalidadCaja | null;
}

/**
 * Lee la caja abierta del usuario en la sucursal.
 *
 * Primero mira (hasta dos filas) las abiertas de la sucursal para saber la
 * modalidad: todas comparten modalidad porque no se puede cambiar con cajas
 * abiertas. Sin cajas abiertas no hay nada que leer, sea cual sea la modalidad.
 *
 * - TURNO_UNICO / COMPARTIDA: más de una abierta rompe el invariante y se aborta
 *   sin autocorregir (plan, "Datos y migración futura").
 * - POR_USUARIO: se vuelve a leer, pero SOLO la del usuario (`UsuarioAperturaId`);
 *   la de otro cajero no se toma nunca. Dos del mismo usuario → 409.
 */
async function leerCajaDelUsuario(
  tx: Prisma.TransactionClient,
  autorizacion: AutorizacionCaja,
): Promise<CajaDelUsuario> {
  const abiertas = await tx.caja.findMany({
    where: dondeAbiertas(autorizacion.tenantId, autorizacion.sucursalId),
    include: incluirResponsable,
    orderBy: { Id: "asc" },
    take: 2,
  });
  const modalidadCajasAbiertas = abiertas[0]
    ? (abiertas[0].ModalidadCaja as ModalidadCaja)
    : null;

  if (modalidadCajasAbiertas === "POR_USUARIO") {
    const propias = await tx.caja.findMany({
      where: {
        ...dondeAbiertas(autorizacion.tenantId, autorizacion.sucursalId),
        UsuarioAperturaId: autorizacion.usuarioId,
      },
      include: incluirResponsable,
      orderBy: { Id: "asc" },
      take: 2,
    });
    // Defensa extra: nunca se devuelve una caja con otro titular.
    const delUsuario = propias.filter(
      (c) => c.UsuarioAperturaId === autorizacion.usuarioId,
    );
    if (delUsuario.length > 1) {
      throw createError.conflict(MENSAJES.variasPropias);
    }
    return { caja: delUsuario[0] ?? null, modalidadCajasAbiertas };
  }

  if (abiertas.length > 1) {
    throw createError.conflict(MENSAJES.variasAbiertas);
  }
  return { caja: abiertas[0] ?? null, modalidadCajasAbiertas };
}

/**
 * Arma la sesión de una caja (o la ausencia de caja) con sus capacidades.
 * Compartida por el resolver con locks, la lectura de pantalla y la consulta por id.
 */
async function construirSesion(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  autorizacion: AutorizacionCaja,
  caja: CajaAbierta | null,
  modalidadCajasAbiertas: ModalidadCaja | null,
): Promise<SesionCaja> {
  const modalidad = caja ? (caja.ModalidadCaja as ModalidadCaja) : null;
  const responsableId = caja?.UsuarioAperturaId ?? null;
  const esResponsable = responsableId === autorizacion.usuarioId;
  const cerrada = !!caja && (caja.FechaCierre != null || caja.UsuarioCierreId != null);

  // Estado del responsable. COMPARTIDA: solo lo mira otra persona con ganas de
  // operar. POR_USUARIO: solo hace falta cuando se mira la caja de OTRO (supervisión),
  // y solo para informar si está suspendida. El propio titular ya está resuelto con
  // locks en `autorizacion`.
  let habilitado = true;
  if (caja && !cerrada && responsableId !== null) {
    if (modalidad === "COMPARTIDA" && autorizacion.operarCaja) {
      habilitado = esResponsable
        ? autorizacion.operarCaja
        : await responsableHabilitado(tx, params, responsableId);
    } else if (modalidad === "POR_USUARIO") {
      habilitado = esResponsable
        ? autorizacion.operarCaja
        : await responsableHabilitado(tx, params, responsableId);
    }
  }

  const capacidades = calcularCapacidades({
    autorizacion,
    caja,
    responsableHabilitado: habilitado,
  });

  const suspendida =
    !!caja &&
    !cerrada &&
    ((modalidad === "COMPARTIDA" && autorizacion.operarCaja && !habilitado) ||
      (modalidad === "POR_USUARIO" && !habilitado));

  return {
    caja,
    modalidad,
    modalidadCajasAbiertas,
    responsableId,
    esResponsable,
    suspendida,
    autorizacion,
    capacidades,
  };
}

/** Lee la caja abierta del usuario y arma la sesión con las capacidades. */
async function armarSesion(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  autorizacion: AutorizacionCaja,
): Promise<SesionCaja> {
  const { caja, modalidadCajasAbiertas } = await leerCajaDelUsuario(tx, autorizacion);
  return construirSesion(tx, params, autorizacion, caja, modalidadCajasAbiertas);
}

/**
 * Modo del lock `caja:{tenant}:{sucursal}` (SPEC-CAJA-002, D1):
 * - `"escritura"`: COMPARTIDO. Las escrituras financieras (ventas, gastos, cobros...)
 *   no se esperan entre sí, pero ninguna corre mientras haya una apertura, un cierre,
 *   un cambio de modalidad o una baja de sucursal (que lo toman exclusivo).
 * - `"exclusivo"` (por defecto): apertura, cierre y cualquier otro que cambie la
 *   sesión de la sucursal.
 */
export type ModoSesionCaja = "escritura" | "exclusivo";

/**
 * Resuelve la sesión de caja del usuario en la sucursal. Debe correr dentro de la
 * transacción del writer y después de `configurarTimeoutLocks`.
 *
 * 1) `resolverAutorizacionCaja`: locks compartidos de usuario y roles, y releída.
 * 2) `caja:{tenant}:{sucursal}`: compartido si `modo` es `"escritura"`, exclusivo
 *    (por defecto) para apertura y cierre.
 * 3) Recién ahí lee la caja abierta de ESA sucursal (en POR_USUARIO, la del usuario).
 */
export async function resolverSesionCaja(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  modo: ModoSesionCaja = "exclusivo",
): Promise<SesionCaja> {
  const autorizacion = await resolverAutorizacionCaja(tx, params);
  const clave = claveCajaSucursal(autorizacion.tenantId, autorizacion.sucursalId);
  if (modo === "escritura") {
    await bloquearClaveCompartida(tx, clave);
  } else {
    await bloquearClave(tx, clave);
  }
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

export interface ParamsCajaPorId {
  tenantId: Id;
  usuarioId: Id;
  cajaId: Id;
}

/** Sesión de una caja puntual: abierta o ya cerrada. */
export type SesionCajaPorId = SesionCaja & { estado: "ABIERTA" | "CERRADA" };

/**
 * Lectura de una caja puntual por id, sin locks (supervisión y cierre excepcional).
 *
 * Valida lo que un `cajaId` que llega de afuera nunca garantiza: que sea del
 * comercio (404 si no), que el usuario tenga acceso a SU sucursal (403) y que pueda
 * verla (403: con `caja:get` sin supervisión solo se ve la caja propia). Devuelve
 * el estado y las capacidades de ESA caja; un supervisor nunca tiene `operar`.
 * Informativa: cada cierre o escritura vuelve a validar con locks.
 */
export async function consultarCajaPorId(
  db: Prisma.TransactionClient,
  { tenantId, usuarioId, cajaId }: ParamsCajaPorId,
): Promise<SesionCajaPorId> {
  const lectura = sinLocks(db);
  const caja = await lectura.caja.findFirst({
    where: { Id: BigInt(cajaId), TenantId: BigInt(tenantId), EstaEliminado: false },
    include: incluirResponsable,
  });
  if (!caja) throw createError.notFound("Caja no encontrada");
  // Una caja histórica sin sucursal no pertenece a ninguna que se pueda autorizar.
  if (caja.SucursalId === null) {
    throw createError.forbidden(MENSAJES.sinAccesoSucursal);
  }

  const params = { tenantId, usuarioId, sucursalId: caja.SucursalId };
  const autorizacion = await resolverAutorizacionCaja(lectura, params);
  if (!autorizacion.accesoSucursal) {
    throw createError.forbidden(MENSAJES.sinAccesoSucursal);
  }

  const sesion = await construirSesion(
    lectura,
    params,
    autorizacion,
    caja,
    caja.ModalidadCaja as ModalidadCaja,
  );
  if (!sesion.capacidades.consultar) {
    throw createError.forbidden(MENSAJES.sinPermiso);
  }

  const abierta = caja.FechaCierre == null && caja.UsuarioCierreId == null;
  return { ...sesion, estado: abierta ? "ABIERTA" : "CERRADA" };
}

export interface OpcionesExigirCaja {
  /** Permiso funcional del comando (ej. `ventas:set`); si se pasa, también se exige. */
  permisoDominio?: string;
}

/**
 * Para los writers financieros (T07–T11): resuelve la sesión con locks
 * (`caja:` compartido, modo `"escritura"`) y exige que se pueda escribir.
 *
 * - 403 si el usuario no puede operar caja en la sucursal (sin `caja:set`,
 *   bloqueado, sin acceso), no es el responsable en TURNO_UNICO, o falta el
 *   permiso de dominio. COMPARTIDA suspendida también es 403, con motivo.
 * - 409 si no hay caja abierta (en POR_USUARIO, si el usuario no tiene la suya).
 */
export async function exigirCajaParaEscritura(
  tx: Prisma.TransactionClient,
  params: AutorizacionCajaParams,
  opciones: OpcionesExigirCaja = {},
): Promise<SesionCajaAbierta> {
  const sesion = await resolverSesionCaja(tx, params, "escritura");

  // Primero el permiso: quien no puede operar la sucursal no se entera del estado de su caja.
  if (!sesion.autorizacion.operarCaja) {
    throw createError.forbidden("No tenés permiso para operar la caja de esta sucursal");
  }
  if (!sesion.caja || !sesion.modalidad || sesion.responsableId === null) {
    // Sin cajas abiertas en la sucursal rige la modalidad efectiva de la sucursal.
    const modalidadRige =
      sesion.modalidadCajasAbiertas ??
      (await resolverModalidadSucursal(tx, params.tenantId, params.sucursalId))
        ?.modalidadCajaEfectiva ??
      MODALIDAD_CAJA_POR_DEFECTO;
    throw createError.conflict(
      modalidadRige === "POR_USUARIO" ? MENSAJES.sinCajaPropia : MENSAJES.sinCajaSucursal,
    );
  }
  if (!sesion.capacidades.operar) {
    if (sesion.suspendida && sesion.modalidad === "COMPARTIDA") {
      throw createError.forbidden(
        "La caja compartida está suspendida: el responsable ya no puede operarla. Pedí un cierre excepcional a supervisión",
        { motivo: "SESION_SUSPENDIDA" },
      );
    }
    if (sesion.modalidad === "POR_USUARIO") {
      throw createError.forbidden(MENSAJES.cajaAjena, { motivo: "NO_ES_RESPONSABLE" });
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
