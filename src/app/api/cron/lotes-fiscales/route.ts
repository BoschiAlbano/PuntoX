import { NextRequest, NextResponse } from "next/server";
import { handleError } from "@/lib/errors/handler";
import {
  dispararContinuacion,
  firmaInternaValida,
  lotesFrenados,
  origenInterno,
} from "@/lib/facturacion/lotes";

/**
 * GET /api/cron/lotes-fiscales
 *
 * Red de seguridad de los lotes de autorización fiscal (SPEC-FISC-003 T09, D1): retoma los
 * lotes que quedaron frenados (abiertos, con pendientes, sin lease vigente y sin movimiento
 * desde hace unos minutos) llamando a la ruta de continuación de cada uno. Cada lote corre en
 * su propia invocación; esta ruta sólo los dispara.
 *
 * Llamado por Vercel Cron una vez por día (ver vercel.json).
 * Seguridad: header Authorization: Bearer CRON_SECRET (mismo patrón que
 * cron/suscripciones); sin CRON_SECRET solo se permite desde localhost.
 */
export async function GET(req: NextRequest) {
  if (!firmaInternaValida(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const ids = await lotesFrenados();
    const origen = origenInterno(req);
    let retomados = 0;
    if (origen) {
      for (const id of ids) {
        if (await dispararContinuacion(id, origen)) retomados++;
      }
    } else if (ids.length > 0) {
      console.error(
        "[cron lotes-fiscales] Hay lotes frenados pero no se pudo determinar el origen para continuarlos",
      );
    }
    return NextResponse.json({ frenados: ids.length, retomados });
  } catch (error) {
    return handleError(error);
  }
}
