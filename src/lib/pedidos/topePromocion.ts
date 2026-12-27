/**
 * Tope total de las promociones del proveedor (SPEC-PROV-013: D4, R6, PD6, PQ4).
 *
 * `PromocionProveedor.UnidadesUsadas` solo se escribe acá, dentro de la transacción del pedido:
 * - `descontarTope()`: suma lo que se lleva el pedido, si la promoción sigue activa y alcanza.
 * - `devolverTope()`: lo devuelve al cancelar, rechazar o anular.
 *
 * Las filas se toman siempre en orden de Id, para que dos pedidos no se bloqueen entre sí.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { AppErrorClass, ErrorCode } from "@/lib/errors/types";
import { redondearCantidad } from "@/lib/stock/cantidad";

type Id = number | bigint;

/** Unidades de una promoción en un renglón del pedido. */
export interface UsoDePromocion {
  promocionId: Id;
  cantidad: number;
  /** Para el mensaje si ya no alcanza. */
  nombre?: string;
}

/** Suma por promoción (puede estar en varios artículos), en orden de Id. */
function agrupar(usos: readonly UsoDePromocion[]) {
  const porPromocion = new Map<bigint, { cantidad: number; nombre?: string }>();
  for (const uso of usos) {
    if (!(uso.cantidad > 0)) continue;
    const id = BigInt(uso.promocionId);
    const previo = porPromocion.get(id);
    porPromocion.set(id, {
      cantidad: redondearCantidad((previo?.cantidad ?? 0) + uso.cantidad),
      nombre: previo?.nombre ?? uso.nombre,
    });
  }
  return [...porPromocion].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Suma al tope total lo que el pedido lleva en promoción (R6). También actualiza las promociones
 * sin tope: tomar la fila evita que se borren o se pausen entre el cálculo y el guardado. Si una se
 * agotó, se pausó o se borró mientras se armaba el pedido, lanza 409 `PRECIOS_CAMBIARON` y la
 * transacción se deshace.
 */
export async function descontarTope(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  params: { proveedorTenantId: Id; usos: readonly UsoDePromocion[] },
): Promise<void> {
  const tenantId = BigInt(params.proveedorTenantId);
  for (const [id, { cantidad, nombre }] of agrupar(params.usos)) {
    const filas = await tx.$executeRaw`
      UPDATE "PromocionProveedor"
      SET "UnidadesUsadas" = "UnidadesUsadas" + ${cantidad}::numeric
      WHERE "Id" = ${id}
        AND "TenantId" = ${tenantId}
        AND "EstaActiva" = true
        AND "EstaEliminado" = false
        AND ("TopeUnidadesTotal" IS NULL
          OR "UnidadesUsadas" + ${cantidad}::numeric <= "TopeUnidadesTotal")`;
    if (filas === 0) {
      throw new AppErrorClass(
        ErrorCode.PRECIOS_CAMBIARON,
        `Se agotó la promoción${nombre ? ` «${nombre}»` : ""} o ya no está disponible. Revisá los precios y volvé a enviar el pedido`,
        409,
      );
    }
  }
}

/**
 * Devuelve al tope las unidades que el pedido llevaba en promoción (D4, PQ4), por lo PEDIDO:
 * haber facturado menos no cambia nada. Va después del cambio de estado, que ya garantiza que
 * pase una sola vez. Vale también con la promoción pausada, terminada o borrada.
 */
export async function devolverTope(
  tx: Pick<Prisma.TransactionClient, "$executeRaw" | "detallePedidoB2B">,
  params: { proveedorTenantId: Id; pedidoId: Id },
): Promise<void> {
  const tenantId = BigInt(params.proveedorTenantId);
  const detalles = await tx.detallePedidoB2B.findMany({
    where: {
      PedidoId: BigInt(params.pedidoId),
      PromocionId: { not: null },
      Pedido: { ProveedorTenantId: tenantId },
    },
    select: { PromocionId: true, CantidadPedida: true },
  });
  const usos = detalles.flatMap((d) =>
    d.PromocionId === null ? [] : [{ promocionId: d.PromocionId, cantidad: Number(d.CantidadPedida) }],
  );
  for (const [id, { cantidad }] of agrupar(usos)) {
    await tx.$executeRaw`
      UPDATE "PromocionProveedor"
      SET "UnidadesUsadas" = GREATEST("UnidadesUsadas" - ${cantidad}::numeric, 0)
      WHERE "Id" = ${id} AND "TenantId" = ${tenantId}`;
  }
}
