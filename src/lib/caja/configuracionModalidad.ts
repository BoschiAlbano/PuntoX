import { z } from "zod";
import type { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";

/**
 * Modalidad de caja a nivel comercio (SPEC-CAJA-001 T05).
 *
 * - `TURNO_UNICO`: una sesión de caja por sucursal.
 * - `COMPARTIDA`: una sesión por sucursal, operada por varios usuarios.
 * - `POR_USUARIO`: existe en el enum, pero recién se habilita en SPEC-CAJA-002.
 */
export type ModalidadCaja = "TURNO_UNICO" | "COMPARTIDA" | "POR_USUARIO";

/** Modalidades que la etapa 1 acepta escribir. */
export const MODALIDADES_ETAPA_1 = ["TURNO_UNICO", "COMPARTIDA"] as const;

/** Valor de fábrica de `Configuracion.ModalidadCajaPredeterminada`. */
export const MODALIDAD_CAJA_POR_DEFECTO: ModalidadCaja = "TURNO_UNICO";

/**
 * Valores que reconoce la API. `POR_USUARIO` se acepta en el schema para
 * poder responder un 400 claro desde el servicio en vez de "valor inválido".
 */
export const modalidadCajaSchema = z.enum(
  ["TURNO_UNICO", "COMPARTIDA", "POR_USUARIO"],
  { message: "Modalidad de caja inválida: usá TURNO_UNICO o COMPARTIDA" },
);

/** Cliente de Prisma o transacción: solo hacen falta estos modelos. */
type ClienteModalidad = Pick<
  Prisma.TransactionClient,
  "configuracion" | "sucursal" | "caja"
>;

/** ¿La etapa 1 puede operar con esta modalidad? */
export function modalidadDisponibleEtapa1(modalidad: ModalidadCaja): boolean {
  return (MODALIDADES_ETAPA_1 as readonly string[]).includes(modalidad);
}

/** Resultado de resolver la modalidad de una sucursal. */
export interface ModalidadSucursal {
  /** Override de la sucursal (null = hereda del comercio). */
  modalidadCajaPropia: ModalidadCaja | null;
  /** La que rige hoy: la propia o, si no hay, la predeterminada del comercio. */
  modalidadCajaEfectiva: ModalidadCaja;
  /** true si la sucursal no tiene override y usa la del comercio. */
  modalidadHeredada: boolean;
  /** false si la efectiva es POR_USUARIO, que la etapa 1 no habilita. */
  disponibleEnEtapa1: boolean;
}

/**
 * Resolución pura: `Sucursal.ModalidadCaja ?? Configuracion.ModalidadCajaPredeterminada`.
 * No toca la base; la usan las rutas de sucursal y la apertura de caja.
 */
export function resolverModalidadEfectiva(
  modalidadSucursal: ModalidadCaja | null | undefined,
  modalidadPredeterminada: ModalidadCaja | null | undefined,
): ModalidadSucursal {
  const propia = modalidadSucursal ?? null;
  const efectiva = propia ?? modalidadPredeterminada ?? MODALIDAD_CAJA_POR_DEFECTO;
  return {
    modalidadCajaPropia: propia,
    modalidadCajaEfectiva: efectiva,
    modalidadHeredada: propia === null,
    disponibleEnEtapa1: modalidadDisponibleEtapa1(efectiva),
  };
}

/**
 * Lee la fila canónica de `Configuracion` del comercio: la misma que elige
 * `/api/configuracion` (TenantId, no eliminada, última Id). No crea nada ni
 * asume que haya una sola fila.
 */
export async function obtenerConfiguracionCanonica(
  db: Pick<ClienteModalidad, "configuracion">,
  tenantId: bigint | number,
) {
  return db.configuracion.findFirst({
    where: { TenantId: BigInt(tenantId), EstaEliminado: false },
    select: { Id: true, ModalidadCajaPredeterminada: true },
    orderBy: { Id: "desc" },
  });
}

/**
 * Modalidad predeterminada del comercio. Si todavía no hay configuración,
 * rige el valor de fábrica (TURNO_UNICO).
 */
export async function obtenerModalidadPredeterminada(
  db: Pick<ClienteModalidad, "configuracion">,
  tenantId: bigint | number,
): Promise<ModalidadCaja> {
  const config = await obtenerConfiguracionCanonica(db, tenantId);
  return config?.ModalidadCajaPredeterminada ?? MODALIDAD_CAJA_POR_DEFECTO;
}

/**
 * Modalidad propia, heredada y efectiva de una sucursal del comercio.
 * Devuelve `null` si la sucursal no existe en el tenant.
 */
export async function resolverModalidadSucursal(
  db: ClienteModalidad,
  tenantId: bigint | number,
  sucursalId: bigint | number,
): Promise<ModalidadSucursal | null> {
  const sucursal = await db.sucursal.findFirst({
    where: { Id: BigInt(sucursalId), TenantId: BigInt(tenantId) },
    select: { ModalidadCaja: true },
  });
  if (!sucursal) return null;
  const predeterminada = await obtenerModalidadPredeterminada(db, tenantId);
  return resolverModalidadEfectiva(sucursal.ModalidadCaja, predeterminada);
}

export interface CambiarModalidadPredeterminadaParams {
  /** Comercio de la sesión (nunca del body). */
  tenantId: bigint | number;
  modalidad: ModalidadCaja;
}

export interface ResultadoCambioModalidad {
  /** Id de la fila canónica de Configuracion, o null si todavía no existe. */
  configuracionId: bigint | null;
  modalidadAnterior: ModalidadCaja;
  modalidadNueva: ModalidadCaja;
  /** false si el valor pedido ya era el vigente (no se tocó nada). */
  cambio: boolean;
}

/**
 * Cambia la modalidad de caja predeterminada del comercio. Debe correr dentro
 * de una transacción (`tx`). Orden de locks (plan, "Locks, transacciones y
 * conflictos"): primero `caja-config:{tenantId}` y después `caja:{tenantId}:{sucursalId}`
 * de todas las sucursales que heredan (ModalidadCaja null), en Id ascendente.
 * Así una apertura nunca ve la modalidad a medio actualizar.
 *
 * - POR_USUARIO se rechaza con 400 (etapa 1).
 * - Si el valor no cambia, no bloquea sucursales ni escribe.
 * - Si alguna sucursal heredera tiene caja abierta, 409 con la lista.
 * - Si no hay fila de Configuracion no escribe: quien la crea (la ruta) debe
 *   incluir el valor en el alta.
 */
export async function cambiarModalidadPredeterminada(
  tx: Prisma.TransactionClient,
  { tenantId, modalidad }: CambiarModalidadPredeterminadaParams,
): Promise<ResultadoCambioModalidad> {
  if (!modalidadDisponibleEtapa1(modalidad)) {
    throw createError.validation(
      modalidad === "POR_USUARIO"
        ? "La modalidad de caja por usuario todavía no está disponible"
        : "Modalidad de caja inválida: usá TURNO_UNICO o COMPARTIDA",
    );
  }

  const tenant = BigInt(tenantId);

  // 1) Lock de configuración: toda lectura/cambio de modalidad pasa por acá.
  await bloquearClave(tx, `caja-config:${tenant}`);

  // 2) Se relee con el lock tomado, nunca antes.
  const config = await obtenerConfiguracionCanonica(tx, tenant);
  const anterior = config?.ModalidadCajaPredeterminada ?? MODALIDAD_CAJA_POR_DEFECTO;

  if (anterior === modalidad) {
    return {
      configuracionId: config?.Id ?? null,
      modalidadAnterior: anterior,
      modalidadNueva: modalidad,
      cambio: false,
    };
  }

  // 3) Sucursales que heredan (incluye inactivas o dadas de baja: pueden
  // tener una sesión abierta que no se esconde). Las del override propio no
  // se ven afectadas. Con caja-config tomado, el conjunto no cambia.
  const herederas = await tx.sucursal.findMany({
    where: { TenantId: tenant, ModalidadCaja: null },
    select: { Id: true, Nombre: true },
    orderBy: { Id: "asc" },
  });
  // Orden ascendente garantizado también acá (no sólo por la consulta).
  herederas.sort((a, b) => (a.Id < b.Id ? -1 : a.Id > b.Id ? 1 : 0));

  for (const sucursal of herederas) {
    await bloquearClave(tx, `caja:${tenant}:${sucursal.Id}`);
  }

  // 4) Con los locks tomados: ¿alguna heredera tiene caja abierta?
  if (herederas.length > 0) {
    const abiertas = await tx.caja.findMany({
      where: {
        TenantId: tenant,
        SucursalId: { in: herederas.map((s) => s.Id) },
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
      },
      select: { SucursalId: true },
    });
    const conAbierta = new Set(abiertas.map((c) => c.SucursalId));
    const afectadas = herederas.filter((s) => conAbierta.has(s.Id));
    if (afectadas.length > 0) {
      throw createError.conflict(
        `No se puede cambiar la modalidad de caja mientras haya caja abierta en: ${afectadas
          .map((s) => s.Nombre)
          .join(", ")}. Cerrá esas cajas y volvé a intentar.`,
        {
          sucursales: afectadas.map((s) => ({
            id: Number(s.Id),
            nombre: s.Nombre,
          })),
        },
      );
    }
  }

  // 5) Escritura (si hay fila). El alta de la primera configuración la hace la ruta.
  if (config) {
    await tx.configuracion.update({
      where: { Id: config.Id, TenantId: tenant },
      data: { ModalidadCajaPredeterminada: modalidad },
      select: { Id: true },
    });
  }

  return {
    configuracionId: config?.Id ?? null,
    modalidadAnterior: anterior,
    modalidadNueva: modalidad,
    cambio: true,
  };
}
