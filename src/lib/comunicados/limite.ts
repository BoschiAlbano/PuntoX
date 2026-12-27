/**
 * Cupo diario de comunicados manuales (SPEC-PROV-012: D8, R4, corrección 3).
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { fechaStringADb, parseFechaDesde, sumarDias } from "@/lib/utils/rangoFechas";

/** Cliente de Prisma (o de una transacción) con solo lo que lee este módulo. */
export type DbLimite = Pick<Prisma.TransactionClient, "tenant" | "comunicadoProveedor">;

/**
 * Cupo de un día argentino (`dia`: "AAAA-MM-DD"). Usan cupo los manuales enviados ese día,
 * aunque después se retiren, y los programados para ese día. `excluirId`: el comunicado que
 * se está por enviar o reprogramar, para no contarlo contra sí mismo.
 */
export async function cupoDelDia(
  db: DbLimite,
  p: { proveedorTenantId: bigint; dia: string; excluirId?: bigint }
): Promise<{ limite: number; usados: number; quedan: number }> {
  const diaDb = fechaStringADb(p.dia); // rechaza un día inválido
  const tenant = await db.tenant.findUnique({
    where: { Id: p.proveedorTenantId },
    select: { Plan: { select: { LimiteComunicadosDiarios: true } } },
  });
  const usados = await db.comunicadoProveedor.count({
    where: {
      TenantId: p.proveedorTenantId,
      Automatico: false,
      ...(p.excluirId !== undefined && { Id: { not: p.excluirId } }),
      OR: [
        { FechaEnvio: { gte: parseFechaDesde(p.dia), lt: parseFechaDesde(sumarDias(p.dia, 1)) } },
        { Estado: "PROGRAMADO", FechaProgramada: diaDb },
      ],
    },
  });
  const limite = tenant?.Plan.LimiteComunicadosDiarios ?? 0;
  return { limite, usados, quedan: Math.max(0, limite - usados) };
}

/** Texto para el proveedor cuando el día no tiene más cupo. */
export function mensajeSinCupo(limite: number, dia: "HOY" | "OTRO"): string {
  if (limite <= 0) return "Tu plan no incluye comunicados manuales";
  const cantidad = `${limite} ${limite === 1 ? "comunicado" : "comunicados"}`;
  return dia === "HOY"
    ? `Ya enviaste ${cantidad} hoy. Podés programarlo para mañana`
    : `Ya tenés ${cantidad} para ese día. Elegí otro`;
}
