/**
 * Resultados de las promociones (SPEC-PROV-013: D13, PD13). Se calculan para toda la página en una
 * consulta agrupada, con lo facturado en pedidos no anulados.
 */
import type { Prisma } from "../../../prisma/generated/prisma";

export interface ResultadosPromocion {
  /** Unidades facturadas con la promoción. */
  unidades: number;
  pedidos: number;
  /** (Precio de lista − precio final) × facturado. */
  importeDescontado: number;
}

/** Resultados por id de promoción (como texto); en cero si no tuvo ventas. */
export async function resultadosDePromociones(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  p: { proveedorTenantId: bigint; ids: bigint[] },
): Promise<Map<string, ResultadosPromocion>> {
  const { proveedorTenantId, ids } = p;
  const mapa = new Map<string, ResultadosPromocion>(
    ids.map((id) => [String(id), { unidades: 0, pedidos: 0, importeDescontado: 0 }]),
  );
  if (ids.length === 0) return mapa;

  const filas = await db.$queryRaw<
    { PromocionId: bigint; Unidades: unknown; Pedidos: number; Descontado: unknown }[]
  >`
    SELECT d."PromocionId",
           SUM(d."CantidadFacturada") AS "Unidades",
           COUNT(DISTINCT d."PedidoId")::int AS "Pedidos",
           SUM(ROUND(
             (COALESCE(d."PrecioListaSnapshot", d."PrecioUnitario") - d."PrecioUnitario")
               * d."CantidadFacturada", 2)) AS "Descontado"
    FROM "DetallePedidoB2B" d
    JOIN "PedidoB2B" p ON p."Id" = d."PedidoId"
    WHERE d."PromocionId" = ANY(${ids}::bigint[])
      AND p."ProveedorTenantId" = ${proveedorTenantId}
      AND p."Estado" IN ('FACTURADO', 'EN_REPARTO', 'ENTREGADO', 'ENTREGADO_PARCIAL', 'NO_ENTREGADO')
      AND d."CantidadFacturada" > 0
    GROUP BY d."PromocionId"`;

  for (const f of filas) {
    mapa.set(String(f.PromocionId), {
      unidades: Number(f.Unidades),
      pedidos: Number(f.Pedidos),
      importeDescontado: Number(f.Descontado),
    });
  }
  return mapa;
}
