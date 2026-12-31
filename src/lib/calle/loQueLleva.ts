/** Lo que un preventista tiene encima (SPEC-CALLE-002 PQ1). Aparte para que el núcleo de pedidos lo pueda leer. */
import type { Prisma } from "../../../prisma/generated/prisma";
import { redondearCantidad, textoCantidad } from "@/lib/stock/cantidad";

export type DbLoQueLleva = Pick<Prisma.TransactionClient, "cargaPreventistaRenglon">;

/** Lo que queda en la carga de un artículo. */
export const quedaEnCarga = (r: { CantidadSalida: unknown; CantidadEntregada: unknown }) =>
  redondearCantidad(Number(r.CantidadSalida) - Number(r.CantidadEntregada));

export const textoNoAlcanzaLaCarga = (queda: number, descripcion: string) =>
  `Te ${queda === 1 ? "queda" : "quedan"} ${textoCantidad(queda)} en la carga de ${descripcion}`;

/** Lo que le queda a la persona de cada artículo en su carga abierta. Sin carga, vacío. */
export async function loQueLleva(
  db: DbLoQueLleva,
  p: { tenantId: number | bigint; usuarioId: number | bigint; articuloIds: readonly (number | bigint)[] },
): Promise<Map<number, number>> {
  if (p.articuloIds.length === 0) return new Map();
  const filas = await db.cargaPreventistaRenglon.findMany({
    where: {
      ArticuloId: { in: p.articuloIds.map((id) => BigInt(id)) },
      Carga: { TenantId: BigInt(p.tenantId), PreventistaUsuarioId: BigInt(p.usuarioId), Estado: "ABIERTA" },
    },
    select: { ArticuloId: true, CantidadSalida: true, CantidadEntregada: true },
  });
  return new Map(filas.map((r) => [Number(r.ArticuloId), quedaEnCarga(r)]));
}
