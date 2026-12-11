import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

export interface BuscarCajaAbiertaParams {
  /** Comercio de la sesión (nunca del body). Acepta `number` o `bigint`. */
  tenantId: bigint | number;
  usuarioId: bigint;
  /** Sucursal de la operación. */
  sucursalId: bigint;
}

/** Cliente de Prisma o transacción: solo hace falta el modelo `caja`. */
type ClienteCaja = Pick<Prisma.TransactionClient, "caja">;

/** Filtro de una caja abierta del usuario en el comercio. */
function filtroCajaAbierta(tenantId: bigint | number, usuarioId: bigint) {
  return {
    TenantId: BigInt(tenantId),
    UsuarioAperturaId: usuarioId,
    FechaCierre: null,
    UsuarioCierreId: null,
    EstaEliminado: false,
  };
}

/**
 * Busca la caja abierta del usuario en la sucursal de la operación (D8).
 * - La encuentra: la devuelve.
 * - No hay en la sucursal pero tiene una abierta en otra: lanza un error de
 *   validación que dice en cuál.
 * - No tiene ninguna: devuelve `null` (cada ruta responde su mensaje).
 *
 * ADAPTER TRANSITORIO (SPEC-CAJA-001 T06): conserva firma y comportamiento para
 * los 8 consumidores actuales (ventas, compras, cobros, notas, gastos, cuentas
 * corrientes). Busca solo la caja ABIERTA POR EL USUARIO, sin lock y con el
 * cliente que se le pase; no autoriza una escritura por sí solo. La resolución
 * definitiva (caja de la sucursal, modalidad, responsable y capacidades, con
 * locks dentro de la transacción) es `exigirCajaParaEscritura()` de
 * `sesionCaja.ts`; T07–T11 migran cada writer y este helper se retira.
 *
 * Acepta como segundo argumento el cliente de una transacción (`tx`) para leer
 * dentro de ella; sin él usa el prisma global.
 *
 * Dato conocido (duda #16 de la caracterización): la segunda búsqueda usa
 * `SucursalId: { not: x }`, que en SQL (`<>`) excluye las cajas con sucursal
 * NULL. Una caja propia sin sucursal no dispara el aviso de "abierta en otra
 * sucursal". Está fijado con test y no se cambia acá.
 */
export async function buscarCajaAbierta(
  { tenantId, usuarioId, sucursalId }: BuscarCajaAbiertaParams,
  db: ClienteCaja = prisma,
) {
  const filtro = filtroCajaAbierta(tenantId, usuarioId);

  const caja = await db.caja.findFirst({
    where: { ...filtro, SucursalId: sucursalId },
  });
  if (caja) return caja;

  const enOtraSucursal = await db.caja.findFirst({
    where: { ...filtro, SucursalId: { not: sucursalId } },
    include: { Sucursal: { select: { Nombre: true } } },
  });
  if (enOtraSucursal) {
    const nombre = enOtraSucursal.Sucursal?.Nombre ?? "otra sucursal";
    throw createError.validation(
      `Tu caja está abierta en ${nombre}: cambiá a esa sucursal`,
    );
  }

  return null;
}
