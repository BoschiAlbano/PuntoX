/**
 * Número y formato visible del pedido B2B (SPEC-PROV-005, D12).
 *
 * Numeración propia por proveedor: `PerfilProveedor.UltimoNumeroPedido` se incrementa en
 * la misma transacción que crea el pedido, con un `UPDATE ... RETURNING` atómico. Ese
 * `UPDATE` toma el lock de la fila del perfil hasta el commit, así que dos pedidos del
 * mismo proveedor se crean de a uno (y R5: lo que se lee después ya ve al anterior).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

/** Prefijo del número visible: `PED-000123`. */
export const PREFIJO_NUMERO_PEDIDO = "PED-";

/** Transacción con solo lo que usa la numeración. */
export type TxNumero = Pick<Prisma.TransactionClient, "$queryRaw">;

/** `123` → `PED-000123`. */
export function formatearNumeroPedido(numero: number): string {
  return `${PREFIJO_NUMERO_PEDIDO}${String(Math.trunc(numero)).padStart(6, "0")}`;
}

/**
 * Lee un número de pedido que escribió una persona (`PED-000123`, `ped-123` o `123`).
 * `null` si no es un número válido.
 */
export function leerNumeroPedido(texto: string): number | null {
  const m = /^(?:PED-?)?\s*(\d{1,9})$/i.exec(texto.trim());
  if (!m) return null;
  const numero = Number(m[1]);
  return numero > 0 ? numero : null;
}

/**
 * Toma el próximo número del proveedor. Tiene que correr dentro de la transacción
 * del pedido: si la transacción falla, el número no se consume.
 */
export async function tomarNumeroPedido(
  tx: TxNumero,
  proveedorTenantId: number | bigint,
): Promise<number> {
  const tenantId = BigInt(proveedorTenantId);
  const filas = await tx.$queryRaw<{ UltimoNumeroPedido: number }[]>`
    UPDATE "PerfilProveedor"
    SET "UltimoNumeroPedido" = "UltimoNumeroPedido" + 1
    WHERE "TenantId" = ${tenantId}
    RETURNING "UltimoNumeroPedido"`;
  if (filas.length === 0) {
    throw createError.conflict("Este proveedor todavía no está listo para recibir pedidos");
  }
  return Number(filas[0].UltimoNumeroPedido);
}

/** Importe para los textos de la pantalla: `$12.400` o `$12.400,50` (sin decimales si es entero). */
export function formatearPesos(valor: number): string {
  const centavos = Math.round(Math.abs(valor) * 100);
  const enteros = Math.floor(centavos / 100);
  const resto = centavos % 100;
  const miles = String(enteros).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const signo = valor < 0 && centavos > 0 ? "-" : "";
  return `${signo}$${miles}${resto ? `,${String(resto).padStart(2, "0")}` : ""}`;
}
