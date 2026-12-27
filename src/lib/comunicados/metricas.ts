/**
 * Métricas de los comunicados (SPEC-PROV-012: D13, PD11). Se calculan para toda la página en
 * dos consultas; no se guardan contadores.
 */
import type { Prisma } from "../../../prisma/generated/prisma";

export type DbMetricas = Pick<Prisma.TransactionClient, "comunicadoDestinatario" | "$queryRaw">;

export interface MetricasComunicado {
  alcanzados: number;
  leidos: number;
  clics: number;
  /** De tiendas alcanzadas, con algún artículo enlazado, en los 7 días siguientes al envío. */
  pedidos: number;
}

/** Métricas por id de comunicado (como texto). `ids`: comunicados ya enviados del proveedor. */
export async function metricasDeComunicados(
  db: DbMetricas,
  p: { proveedorTenantId: bigint; ids: bigint[] }
): Promise<Map<string, MetricasComunicado>> {
  const { proveedorTenantId, ids } = p;
  if (ids.length === 0) return new Map();

  const [destinatarios, pedidos] = await Promise.all([
    db.comunicadoDestinatario.groupBy({
      by: ["ComunicadoId"],
      where: { ComunicadoId: { in: ids }, Comunicado: { TenantId: proveedorTenantId } },
      _count: { _all: true, FechaLectura: true },
      _sum: { Clics: true },
    }),
    // Los EXISTS evitan contar dos veces un pedido con varios artículos enlazados
    db.$queryRaw<{ ComunicadoId: bigint; Pedidos: number }[]>`
      SELECT c."Id" AS "ComunicadoId", COUNT(*)::int AS "Pedidos"
      FROM "ComunicadoProveedor" c
      JOIN "PedidoB2B" p
        ON p."ProveedorTenantId" = c."TenantId"
       AND p."FechaCreacion" >= c."FechaEnvio"
       AND p."FechaCreacion" <= c."FechaEnvio" + INTERVAL '7 days'
       AND p."Estado" NOT IN ('CANCELADO', 'RECHAZADO')
      WHERE c."TenantId" = ${proveedorTenantId}
        AND c."Id" = ANY(${ids}::bigint[])
        AND EXISTS (
          SELECT 1 FROM "ComunicadoDestinatario" d
          WHERE d."ComunicadoId" = c."Id" AND d."TiendaTenantId" = p."TiendaTenantId"
        )
        AND EXISTS (
          SELECT 1 FROM "DetallePedidoB2B" r
          WHERE r."PedidoId" = p."Id" AND r."ArticuloId" = ANY(c."ArticuloIds")
        )
      GROUP BY c."Id"`,
  ]);

  const mapa = new Map<string, MetricasComunicado>(
    ids.map((id) => [String(id), { alcanzados: 0, leidos: 0, clics: 0, pedidos: 0 }])
  );
  for (const d of destinatarios) {
    const m = mapa.get(String(d.ComunicadoId));
    if (!m) continue;
    m.alcanzados = d._count._all;
    m.leidos = d._count.FechaLectura;
    m.clics = d._sum.Clics ?? 0;
  }
  for (const f of pedidos) {
    const m = mapa.get(String(f.ComunicadoId));
    if (m) m.pedidos = Number(f.Pedidos);
  }
  return mapa;
}
