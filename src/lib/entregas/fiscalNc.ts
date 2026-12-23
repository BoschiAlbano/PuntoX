/**
 * Resultado de ARCA de la NC que emite anular un pedido o resolver un pendiente (SPEC-PROV-008,
 * D7, D15; SPEC-FISC-003).
 *
 * `anularPedido()` y `resolverPendiente()` emiten la NC (o la devolución) dentro de su
 * transacción y avisan si hay que mandarla a ARCA (`notaCredito.enviarAArca`). El envío va acá,
 * después del commit y sin locks, igual que `POST /api/comprobantes/nota-credito`: ninguna falla
 * fiscal revierte lo comercial y el bloque `fiscal` dice el estado real.
 */
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { respuestaFiscalSinEnvio } from "@/lib/facturacion/respuestaFiscal";

/** La NC o la devolución emitida, como la devuelven `anularPedido()` y `resolverPendiente()`. */
export interface NotaCreditoEmitida {
  id: number;
  numero: number;
  total: number;
  esDevolucion: boolean;
  enviarAArca: boolean;
}

/**
 * Suma a `resultado.notaCredito` el bloque `fiscal` y los campos de siempre (`arcaStatus`, `cae`…).
 * Si no se emitió NC, devuelve el resultado tal cual. Nunca lanza por ARCA.
 *
 * - NC con ARCA habilitada (`enviarAArca`): se autoriza con `sucursalId` (el depósito del pedido,
 *   que es la sucursal de ARCA de la NC).
 * - Devolución (presupuesto o remito) o comercio sin ARCA: "No aplica".
 */
export async function conResultadoFiscalNc<R extends { pedidoId: number; notaCredito: NotaCreditoEmitida | null }>(
  resultado: R,
  ctx: { tenantId: bigint; usuarioId: bigint; sucursalId: bigint },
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
    const { fiscal, compat } = await autorizarPostCommit({
      comprobanteId: BigInt(nc.id),
      tenantId: ctx.tenantId,
      sucursalId: ctx.sucursalId,
      operacion: "nota-credito",
      usuarioId: ctx.usuarioId,
    });
    return { ...resultado, notaCredito: { ...nc, ...compat, fiscal } };
  } catch (error) {
    // Lo comercial ya está confirmado: se informa que falta enviarla, no se falla
    console.error(`[ARCA] No se pudo enviar la NC ${nc.id} del pedido ${resultado.pedidoId}:`, error);
    const { fiscal, compat } = respuestaFiscalSinEnvio("nota-credito", "No", {
      detalle: "No se pudo enviar a ARCA",
    });
    return { ...resultado, notaCredito: { ...nc, ...compat, fiscal } };
  }
}
