/**
 * Locks de las categorías del Marketplace (SPEC-PROV-011, plan "Locks, transacciones y timeouts").
 *
 * Dos claves advisory, siempre en este orden: G (categorías de todo el Marketplace) y después
 * T (categorías y publicaciones públicas de un proveedor). Nunca G dentro de T, y nunca se pasa
 * de compartido a exclusivo sobre la misma clave (se interbloquea).
 */
import prisma from "@/DB/prisma";
import { Prisma } from "../../../prisma/generated/prisma";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { isConcurrencyError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { MENSAJE_CAMBIO_EN_CURSO } from "./categorias";

/** Clave global: las categorías de todo el Marketplace. */
export const CLAVE_LOCK_GLOBAL = "catmkt:categorias";

/** Clave de un proveedor: sus categorías y publicaciones públicas. */
export const claveLockTenant = (tenantId: number | bigint | string): string =>
  `catmkt:tenant:${tenantId}`;

/** Opciones de la transacción (las mismas de `crearPedido.ts`). */
export const OPCIONES_TX_CATEGORIAS = { timeout: 15_000, maxWait: 10_000 } as const;

export type ModoLock = "compartido" | "exclusivo";

/**
 * Qué locks pedir. `global` y `tenant` van por separado; `null`/omitido = no se toma.
 * Si hay `tenant`, `tenantId` es obligatorio.
 *
 * Operaciones del plan:
 * - superadmin (deshabilitar, rehabilitar, reasignar, borrar): `{ global: "exclusivo" }`
 * - `PUT categorias` y baja de rubro: `{ global: "compartido", tenant: "exclusivo", tenantId }`
 * - hacer PUBLICA o cambiar rubro: `{ global: "compartido", tenant: "compartido", tenantId }` y,
 *   dentro, `bloquearArticulos` (con T compartido esas dos no se serializan entre sí)
 */
export interface OpcionesLocksCategorias {
  global?: ModoLock | null;
  tenant?: ModoLock | null;
  tenantId?: number | bigint | string;
}

const tomar = (tx: Prisma.TransactionClient, clave: string, modo: ModoLock) =>
  modo === "exclusivo" ? bloquearClave(tx, clave) : bloquearClaveCompartida(tx, clave);

/**
 * Corre `fn` en una transacción con los locks pedidos: `configurarTimeoutLocks` primero, luego
 * G y después T. Un lock vencido (`55P03`), deadlock o conflicto de escritura responde 409 con
 * el mensaje claro de "cambio en curso"; el resto de los errores pasa tal cual.
 */
export async function conLocksDeCategorias<T>(
  opciones: OpcionesLocksCategorias,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const { global, tenant, tenantId } = opciones;
  if (tenant && tenantId == null) {
    throw new Error("conLocksDeCategorias: el lock de comercio exige tenantId");
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await configurarTimeoutLocks(tx);
      if (global) await tomar(tx, CLAVE_LOCK_GLOBAL, global);
      if (tenant) await tomar(tx, claveLockTenant(tenantId as number | bigint | string), tenant);
      return fn(tx);
    }, OPCIONES_TX_CATEGORIAS);
  } catch (error) {
    if (isConcurrencyError(error)) {
      throw createError.conflict(MENSAJE_CAMBIO_EN_CURSO, { motivo: "CONCURRENCIA" });
    }
    throw error;
  }
}

/**
 * Bloqueo de FILA sobre artículos (`SELECT ... FOR UPDATE`), siempre DENTRO de `conLocksDeCategorias`
 * (después de G y T). Serializa "hacer PUBLICA" con "cambiar el rubro" del mismo artículo, que entre
 * sí solo toman T compartido. Los ids se ordenan para no interbloquearse entre sí; los de otro
 * comercio no se bloquean (filtra por `TenantId`). Después de bloquear hay que RELEER rubro y
 * visibilidad: lo leído antes puede estar viejo.
 */
export async function bloquearArticulos(
  tx: Prisma.TransactionClient,
  tenantId: number | bigint | string,
  ids: ReadonlyArray<number | bigint | string>,
): Promise<void> {
  const ordenados = [...new Set(ids.map((id) => BigInt(id)))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (ordenados.length === 0) return;
  await tx.$queryRaw(
    Prisma.sql`SELECT "Id" FROM "Articulo"
      WHERE "Id" IN (${Prisma.join(ordenados)}) AND "TenantId" = ${BigInt(tenantId)}
      ORDER BY "Id" FOR UPDATE`,
  );
}
