import { NextRequest, NextResponse } from "next/server";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { planIncluyeAFIP } from "@/lib/planes/features";
import {
  crearLote,
  origenInterno,
  programarTramoLote,
} from "@/lib/facturacion/lotes";
import { crearLoteFiscalSchema } from "@/lib/validations/loteFiscal.schema";

/** El tramo corre con `after()` dentro del tiempo de esta función. */
export const maxDuration = 60;

/**
 * POST /api/facturacion/electronica/bulk-reprocesar (`comprobantes:set`)
 *
 * Crea un lote de autorización fiscal (SPEC-FISC-003 T09, D1 opción A) y responde enseguida
 * con su id (202): el procesamiento sigue en segundo plano por tramos y no depende del
 * navegador. El progreso se consulta en `GET /api/facturacion/lotes/[id]`.
 *
 * Body: `{ comprobantesIds, fecha?, tipoComprobante? }`. Valida el acceso a la sucursal de
 * CADA comprobante (sin acceso, queda excluido con su motivo). Sólo entran los `No` y
 * `Rechazada`; el resto (autorizados, pendientes, procesando, por verificar, inconsistentes
 * e históricos sin evidencia) se excluye con motivo. Orden `CbteFch, Fecha, Id`; la fecha
 * se guarda al mediodía de Argentina. Nunca crea un `RECHAZADO` sintético ni borra nada.
 */
export async function POST(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.COMPROBANTES,
    });
    if (!tenantId) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    await assertDentroDelLimite(
      LIMITES_API.arcaLoteComercio,
      String(tenantId),
      "Demasiados reprocesos en lote",
    );

    const datos = crearLoteFiscalSchema.parse(await req.json().catch(() => ({})));
    const tenantIdBigInt = BigInt(tenantId);

    // Verificar primero si el plan incluye AFIP (mensaje distinto de "faltan
    // certificados" para no confundir a un tenant cuyo plan simplemente no
    // lo incluye).
    const incluyeAFIP = await planIncluyeAFIP(Number(tenantId));
    if (!incluyeAFIP) {
      return NextResponse.json(
        {
          error:
            "Tu plan no incluye Facturación Electrónica. Actualizá tu plan para emitir comprobantes AFIP.",
        },
        { status: 403 },
      );
    }

    const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantIdBigInt);
    if (!arcaHabilitada) {
      return NextResponse.json(
        {
          error:
            "La facturación electrónica no está habilitada o faltan certificados",
        },
        { status: 400 },
      );
    }

    const lote = await crearLote({
      tenantId: tenantIdBigInt,
      usuarioId: BigInt(usuarioId),
      comprobantesIds: datos.comprobantesIds.map((id) => BigInt(id)),
      fecha: datos.fecha || null,
      tipoComprobante: typeof datos.tipoComprobante === "number" ? datos.tipoComprobante : null,
    });

    // Con algo para procesar, el primer tramo corre después de responder
    if (lote.elegibles > 0) {
      programarTramoLote(lote.loteId, origenInterno(req));
    }

    return NextResponse.json(
      {
        message:
          lote.elegibles > 0
            ? "Lote creado: se procesa en segundo plano"
            : "Ningún comprobante es elegible para autorizar",
        loteId: Number(lote.loteId),
        estadoGeneral: lote.estadoGeneral,
        tipoAccion: lote.tipoAccion,
        resumen: {
          total: lote.totalSeleccionados,
          elegibles: lote.elegibles,
          excluidos: lote.excluidos.length,
          noEncontrados: lote.noEncontrados.length,
        },
        excluidos: lote.excluidos.map((e) => ({
          comprobanteId: Number(e.comprobanteId),
          motivo: e.motivo,
        })),
        noEncontrados: lote.noEncontrados.map(Number),
      },
      { status: 202 },
    );
  } catch (error) {
    return handleError(error);
  }
}
