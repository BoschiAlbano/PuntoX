import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

type Id = bigint | number | string;

/** Ids que llegan del cliente y que tienen que ser del mismo comercio. */
export interface ReferenciasTenant {
  marcaId?: Id | null;
  rubroId?: Id | null;
  unidadMedidaId?: Id | null;
  listaPrecioIds?: Id[];
  /** Componentes de un combo. */
  articuloIds?: Id[];
}

const unicos = (ids: Id[]): bigint[] =>
  [...new Set(ids.map((i) => BigInt(i).toString()))].map((s) => BigInt(s));

async function verificar(
  ids: Id[],
  contar: (ids: bigint[]) => Promise<number>,
  mensaje: string,
) {
  const lista = unicos(ids);
  if (lista.length === 0) return;
  if ((await contar(lista)) !== lista.length) {
    throw createError.validation(`${mensaje} para este comercio`);
  }
}

/**
 * Verifica que las referencias de un producto o cliente (marca, rubro,
 * unidad, listas de precios, componentes) sean del comercio. Sin esto, un
 * usuario podía mandar el Id de una marca o lista de precios de OTRO
 * comercio y quedaba vinculada. Lanza 400 si alguna no corresponde.
 *
 * No filtra por EstaEliminado: editar un producto que apunta a una marca
 * ya dada de baja no tiene que fallar.
 */
export async function assertReferenciasDelTenant(
  tenantId: Id,
  refs: ReferenciasTenant,
): Promise<void> {
  const TenantId = BigInt(tenantId);
  const checks: Promise<void>[] = [];

  if (refs.marcaId != null) {
    checks.push(
      verificar([refs.marcaId], (ids) => prisma.marca.count({ where: { Id: { in: ids }, TenantId } }), "Marca no válida"),
    );
  }
  if (refs.rubroId != null) {
    checks.push(
      verificar([refs.rubroId], (ids) => prisma.rubro.count({ where: { Id: { in: ids }, TenantId } }), "Rubro no válido"),
    );
  }
  if (refs.unidadMedidaId != null) {
    checks.push(
      verificar(
        [refs.unidadMedidaId],
        (ids) => prisma.unidadMedida.count({ where: { Id: { in: ids }, TenantId } }),
        "Unidad de medida no válida",
      ),
    );
  }
  if (refs.listaPrecioIds?.length) {
    checks.push(
      verificar(
        refs.listaPrecioIds,
        (ids) => prisma.listaPrecio.count({ where: { Id: { in: ids }, TenantId } }),
        "Lista de precios no válida",
      ),
    );
  }
  if (refs.articuloIds?.length) {
    checks.push(
      verificar(
        refs.articuloIds,
        (ids) => prisma.articulo.count({ where: { Id: { in: ids }, TenantId } }),
        "Artículo del combo no válido",
      ),
    );
  }

  await Promise.all(checks);
}

/** Cliente de Prisma o de una transacción: solo lo que usa el helper de sucursal. */
type DbSucursal = Pick<Prisma.TransactionClient, "sucursal">;

/**
 * Verifica que la sucursal exista, sea del comercio, no esté eliminada y esté
 * activa (por ejemplo, para el depósito de pedidos del proveedor). Lanza 400
 * si no cumple. `db` acepta un cliente de transacción.
 */
export async function assertSucursalActivaDelTenant(
  tenantId: Id,
  sucursalId: Id,
  db: DbSucursal = prisma,
): Promise<void> {
  const cantidad = await db.sucursal.count({
    where: {
      Id: BigInt(sucursalId),
      TenantId: BigInt(tenantId),
      EstaEliminado: false,
      EstaActiva: true,
    },
  });
  if (cantidad !== 1) {
    throw createError.validation(
      "La sucursal elegida no existe o no está activa en este comercio",
    );
  }
}

/** Ids financieros que llegan en las formas de pago de un comprobante. */
export interface ReferenciasFinancieras {
  tarjetaIds?: (Id | null | undefined)[];
  chequeIds?: (Id | null | undefined)[];
}

/** Cliente de Prisma o de una transacción: solo lo que usa el helper. */
type DbFinanciero = Pick<Prisma.TransactionClient, "tarjeta" | "cheque">;

const sinVacios = (ids: (Id | null | undefined)[] = []): Id[] =>
  ids.filter((i): i is Id => i != null);

/**
 * Verifica que las tarjetas y los cheques de las formas de pago sean del
 * comercio. Sin esto, una venta o un pago podía vincularse a la tarjeta o al
 * cheque de OTRO comercio. Lanza 400 si alguno no corresponde.
 *
 * Ignora ids null/undefined. `db` acepta un cliente de transacción para
 * validar antes de la primera escritura.
 */
export async function assertReferenciasFinancieras(
  tenantId: Id,
  refs: ReferenciasFinancieras,
  db: DbFinanciero = prisma,
): Promise<void> {
  const TenantId = BigInt(tenantId);
  const tarjetaIds = sinVacios(refs.tarjetaIds);
  const chequeIds = sinVacios(refs.chequeIds);

  await Promise.all([
    verificar(tarjetaIds, (ids) => db.tarjeta.count({ where: { Id: { in: ids }, TenantId } }), "Tarjeta no válida"),
    verificar(chequeIds, (ids) => db.cheque.count({ where: { Id: { in: ids }, TenantId } }), "Cheque no válido"),
  ]);
}
