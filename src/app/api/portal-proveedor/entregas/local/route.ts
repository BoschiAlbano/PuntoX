/**
 * Entregar en el local (SPEC-PROV-008, D18, R1, R12, §5.2).
 *
 * POST `{ pedidoId, resultado: "ENTREGADO" | "ENTREGADO_PARCIAL", renglones?, cobro?, retiroNombre? }`:
 * el cliente pasó a buscar un pedido `FACTURADO` o `NO_ENTREGADO` por el depósito. Sin carga ni
 * parada, con las mismas reglas de una parada (NC o devolución del parcial, baja de lo roto, cobro
 * y vencimiento del contra entrega), todo en una transacción.
 *
 * El comercio sale siempre de la sesión y un pedido de otro comercio es "no existe" (404). Un
 * pedido en una carga abierta, 409 con el número de la carga (R12). La NC y el cobro van en la
 * caja abierta del depósito o, si la persona no puede usarla, quedan pendientes para la caja
 * (D15): por eso la ruta pide solo `entregas:set`. ARCA va después del commit.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { entregarEnLocal } from "@/lib/entregas/parada";
import { handleError } from "@/lib/errors/handler";
import { avisarDiferenciaInformadaEnParada } from "@/lib/marketplace/recepcion/avisos";
import { entregarEnLocalSchema } from "@/lib/validations/entregas.schema";
import { conResultadoFiscal } from "../respuestaEntrega";

/**
 * Responde `{ paradaId: null, pedidoId, estadoPedido, notaCredito (con `fiscal`) | null, cobro,
 * pendientes, bajas, cargaCerrada: false }`.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.ENTREGAS,
      tipoComercio: "PROVEEDOR",
    });
    const datos = entregarEnLocalSchema.parse(await req.json());
    const TenantId = BigInt(tenantId);
    const UsuarioId = BigInt(usuarioId);

    const resultado = await entregarEnLocal({
      tenantId: TenantId,
      usuarioId: UsuarioId,
      pedidoId: datos.pedidoId,
      resultado: datos.resultado,
      renglones: datos.renglones,
      cobro: datos.cobro,
      retiroNombre: datos.retiroNombre,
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

    return NextResponse.json(
      await conResultadoFiscal(resultado, { tenantId: TenantId, usuarioId: UsuarioId }),
    );
  } catch (error) {
    return handleError(error);
  }
}
