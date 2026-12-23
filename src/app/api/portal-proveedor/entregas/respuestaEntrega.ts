/**
 * Respuesta de una entrega (parada o local) con el resultado de ARCA de la NC, si la hubo
 * (SPEC-PROV-008, D6; SPEC-FISC-003).
 *
 * `marcarParada()` y `entregarEnLocal()` confirman la entrega, la NC o la devolución y el cobro en
 * una sola transacción, y avisan si la NC hay que mandarla a ARCA (`notaCredito.enviarAArca`).
 * El envío va acá, después del commit y sin locks, igual que `POST /api/comprobantes/nota-credito`:
 * ninguna falla fiscal revierte lo comercial y el bloque `fiscal` dice el estado real.
 */
import prisma from "@/DB/prisma";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { respuestaFiscalSinEnvio } from "@/lib/facturacion/respuestaFiscal";
import type { ResultadoEntrega } from "@/lib/entregas/parada";

/**
 * Suma a `resultado.notaCredito` el bloque `fiscal` y los campos de siempre (`arcaStatus`, `cae`…).
 * Si la parada no emitió NC, devuelve el resultado tal cual. Nunca lanza por ARCA.
 *
 * - NC con ARCA habilitada (`enviarAArca`): se autoriza con el depósito del pedido como sucursal.
 * - Devolución (presupuesto o remito) o comercio sin ARCA: "No aplica".
 */
export async function conResultadoFiscal(
  resultado: ResultadoEntrega,
  ctx: { tenantId: bigint; usuarioId: bigint },
) {
  const nc = resultado.notaCredito;
  if (!nc) return resultado;

  if (!nc.enviarAArca) {
    const { fiscal, compat } = respuestaFiscalSinEnvio("nota-credito", "No aplica", {
      mensaje: nc.esDevolucion
        ? "La devolución quedó registrada. No se envía a ARCA."
        : "La nota de crédito quedó registrada. El comercio no tiene ARCA habilitada.",
    });
    return { ...resultado, notaCredito: { ...nc, ...compat, fiscal } };
  }

  try {
    // La NC sale por el depósito del pedido (CAJA-3), que es la sucursal de ARCA
    const pedido = await prisma.pedidoB2B.findFirst({
      where: { Id: BigInt(resultado.pedidoId), ProveedorTenantId: ctx.tenantId },
      select: { DepositoId: true },
    });
    if (!pedido) throw new Error("Pedido no encontrado al enviar la NC a ARCA");

    const { fiscal, compat } = await autorizarPostCommit({
      comprobanteId: BigInt(nc.id),
      tenantId: ctx.tenantId,
      sucursalId: pedido.DepositoId,
      operacion: "nota-credito",
      usuarioId: ctx.usuarioId,
    });
    return { ...resultado, notaCredito: { ...nc, ...compat, fiscal } };
  } catch (error) {
    // Lo comercial ya está confirmado: se informa que falta enviarla, no se falla
    console.error(`[ARCA] No se pudo enviar la NC ${nc.id} de la entrega del pedido ${resultado.pedidoId}:`, error);
    const { fiscal, compat } = respuestaFiscalSinEnvio("nota-credito", "No", {
      detalle: "No se pudo enviar a ARCA",
    });
    return { ...resultado, notaCredito: { ...nc, ...compat, fiscal } };
  }
}
