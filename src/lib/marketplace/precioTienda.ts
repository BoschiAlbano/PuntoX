/**
 * Precio que ve la tienda (SPEC-PROV-004 D12, SPEC-PROV-005 PD5).
 *
 * Es la misma resolución que usa el catálogo: la lista de precios de la tienda es la
 * de su cliente en el proveedor (o la del proveedor por defecto, o la primera) y el
 * precio es el `PrecioFinal` de esa lista, que ya trae el IVA, redondeado a 2 decimales.
 * El carrito y el pedido leen el precio de acá, nunca del navegador (R2).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { redondear2 } from "./importes";
import { listaParaCliente, type ListaPrecioBase } from "./publicacion";

/** Cliente de Prisma (o de una transacción) con solo lo que lee esta función. */
export type DbPrecioTienda = Pick<Prisma.TransactionClient, "precioLista">;

/** Lista de precios resuelta para una tienda. */
export interface ListaTienda {
  Id: number;
  Nombre: string;
}

/**
 * Lista de precios que le toca al cliente del proveedor (D12): la suya si no está
 * dada de baja, si no la marcada por defecto y si no la primera por nombre.
 * `null` si el proveedor no tiene listas.
 */
export function resolverListaCliente<T extends ListaPrecioBase>(params: {
  listaCliente: T | null | undefined;
  listas: readonly T[];
}): ListaTienda | null {
  const lista = listaParaCliente(params);
  return lista ? { Id: Number(lista.Id), Nombre: lista.Nombre } : null;
}

/** Precio de una fila de `PrecioLista` (`PrecioFinal`, con IVA): número con 2 decimales. */
export function precioDeFila(fila: { PrecioFinal: number | string | { toString(): string } }): number {
  return redondear2(Number(fila.PrecioFinal));
}

/**
 * Precios con IVA de varios artículos del proveedor en una lista. Devuelve un mapa por
 * id de artículo; un artículo sin precio en la lista no aparece (R3 de la spec 7).
 * Filtra siempre por el comercio del proveedor.
 */
export async function preciosDeLista(
  db: DbPrecioTienda,
  params: {
    proveedorTenantId: number | bigint;
    listaId: number | bigint;
    articuloIds: Array<number | bigint>;
  },
): Promise<Map<number, number>> {
  const resultado = new Map<number, number>();
  const ids = [...new Set(params.articuloIds.map((id) => BigInt(id)))];
  if (ids.length === 0) return resultado;

  const filas = await db.precioLista.findMany({
    where: {
      TenantId: BigInt(params.proveedorTenantId),
      ListaPrecioId: BigInt(params.listaId),
      ArticuloId: { in: ids },
    },
    select: { ArticuloId: true, PrecioFinal: true },
  });
  for (const fila of filas) resultado.set(Number(fila.ArticuloId), precioDeFila(fila));
  return resultado;
}
