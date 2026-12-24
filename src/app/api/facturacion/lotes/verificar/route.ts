import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { crearLoteVerificacion, origenInterno, programarTramoLote } from "@/lib/facturacion/lotes";
import { verificarLoteSchema } from "@/lib/validations/loteFiscal.schema";

/** El tramo corre con `after()` dentro del tiempo de esta función. */
export const maxDuration = 60;

/**
 * POST /api/facturacion/lotes/verificar (`comprobantes:get`) — body `{ comprobantesIds }`
 *
 * Verificación masiva en ARCA (SPEC-FISC-004 PD9). Solo consulta: guarda qué respondió ARCA
 * por comprobante y nunca cambia la factura. Responde enseguida (202) y sigue por tramos,
 * como los lotes de autorización; el progreso está en `GET /api/facturacion/lotes/[id]`.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.COMPROBANTES,
    });
    await assertDentroDelLimite(
      LIMITES_API.arcaLoteComercio,
      String(tenantId),
      "Demasiadas verificaciones en lote",
    );
    const { comprobantesIds } = verificarLoteSchema.parse(await req.json().catch(() => ({})));

    const lote = await crearLoteVerificacion({
      tenantId: BigInt(tenantId),
      usuarioId: BigInt(usuarioId),
      comprobantesIds: comprobantesIds.map((id) => BigInt(id)),
    });
    if (lote.elegibles > 0) programarTramoLote(lote.loteId, origenInterno(req));

    return NextResponse.json(
      {
        loteId: Number(lote.loteId),
        estadoGeneral: lote.estadoGeneral,
        tipoAccion: lote.tipoAccion,
        resumen: {
          total: lote.totalSeleccionados,
          elegibles: lote.elegibles,
          excluidos: lote.excluidos.length,
          noEncontrados: lote.noEncontrados.length,
        },
      },
      { status: 202 },
    );
  } catch (error) {
    return handleError(error);
  }
}
