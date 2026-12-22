/**
 * Paradas de la carga (SPEC-PROV-008, D5 a D8, D12, D15, R1, R9, §5.2).
 *
 * - PATCH `{ paradaId, resultado, renglones?, motivoNoEntrega?, detalle?, cobro? }` (con o sin
 *   `accion: "MARCAR"`): marca una parada como `ENTREGADO`, `ENTREGADO_PARCIAL` o `NO_ENTREGADO`.
 * - PATCH `{ accion: "CORREGIR", paradaId }`: deshace el resultado de una parada que no generó NC,
 *   cobro, baja ni pendiente para la caja (la carga tiene que estar `EN_CURSO`).
 *
 * El comercio sale siempre de la sesión. Cada parada va en su propia transacción (R1, en
 * `marcarParada()`): resultado, NC o devolución, baja, cobro y estado del pedido se confirman
 * juntos. La NC y el cobro van en la caja abierta del depósito que la persona puede usar (con
 * `ventas:set`); si no puede usarla, lo que necesita caja queda como pendiente para la caja
 * (D15), por eso la ruta pide solo `entregas:set`. Si la NC se emitió y hay que enviarla a ARCA,
 * se envía acá, después del commit. Una parada ya marcada, 409 "Ya estaba marcada por …" (R9).
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { corregirParada, marcarParada } from "@/lib/entregas/parada";
import { avisarDiferenciaInformadaEnParada } from "@/lib/marketplace/recepcion/avisos";
import { handleError } from "@/lib/errors/handler";
import { modificarParadaSchema } from "@/lib/validations/entregas.schema";
import { conResultadoFiscal } from "../respuestaEntrega";

/**
 * MARCAR responde `{ paradaId, pedidoId, estadoPedido, notaCredito (con `fiscal`) | null, cobro,
 * pendientes, bajas, cargaCerrada }`; CORREGIR, `{ paradaId, pedidoId, estadoPedido }`.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = modificarParadaSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    const UsuarioId = BigInt(usuarioId);

    if (datos.accion === "CORREGIR") {
      return NextResponse.json(
        await corregirParada({ tenantId: TenantId, usuarioId: UsuarioId, paradaId: datos.paradaId }),
      );
    }

    const resultado = await marcarParada({
      tenantId: TenantId,
      usuarioId: UsuarioId,
      paradaId: datos.paradaId,
      resultado: datos.resultado,
      renglones: datos.renglones,
      motivoNoEntrega: datos.motivoNoEntrega,
      detalle: datos.detalle,
      cobro: datos.cobro,
    });

    // La tienda ya había confirmado y contó menos: el proveedor se entera (D22, D23). Después del
    // commit y sin romper la respuesta.
    if (resultado.diferenciaInformada) {
      try {
        await avisarDiferenciaInformadaEnParada({ pedidoId: resultado.pedidoId });
      } catch (error) {
        console.error("[entregas] No se pudo avisar la diferencia informada:", error);
      }
    }

    // ARCA va después del commit y sin locks: la NC ya quedó registrada pase lo que pase
    return NextResponse.json(
      await conResultadoFiscal(resultado, { tenantId: TenantId, usuarioId: UsuarioId }),
    );
  } catch (error) {
    return handleError(error);
  }
}
