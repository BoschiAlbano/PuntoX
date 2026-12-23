import { NextRequest, NextResponse } from "next/server";
import { handleError } from "@/lib/errors/handler";
import { avisarPendientesDeRegistro, recordarRecepcionesSinConfirmar } from "@/lib/marketplace/recepcion/avisos";

export const maxDuration = 60;

/**
 * GET /api/cron/recepciones-pendientes
 *
 * Tarea diaria de la recepción en la tienda (SPEC-PROV-009, D12, D16, D23, R9, R11):
 * 1. Recordatorio: a los pedidos entregados hace 48 h o más sin confirmar, un aviso a la tienda por
 *    proveedor ("Tenés 2 pedidos de Distribuidora Norte sin confirmar"), una sola vez por pedido
 *    (`RecordatorioEnviado`, con actualización condicional).
 * 2. Pagos y notas de crédito que el proveedor registró y la tienda todavía no: un aviso por
 *    movimiento, una sola vez por cobro o NC (`Notificacion.EntidadTipo` / `EntidadId`).
 *
 * Es idempotente: si corre de nuevo, no repite nada. Un pedido que falla se loguea y no corta a los
 * demás. Las dos partes son independientes: si la primera falla, la segunda corre igual.
 *
 * Llamado por Vercel Cron una vez por día (ver vercel.json).
 * Seguridad: header Authorization: Bearer CRON_SECRET (mismo patrón que cron/reservas-pedidos); sin
 * CRON_SECRET solo se permite desde localhost.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (cronSecret) {
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
  } else {
    const host = req.headers.get("host") || "";
    const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
    if (!isLocal) {
      return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 401 });
    }
  }

  try {
    const ahora = new Date();
    let errores = 0;

    let recordatorios = { pedidos: 0, avisos: 0, errores: 0 };
    try {
      recordatorios = await recordarRecepcionesSinConfirmar(ahora);
    } catch (error) {
      errores++;
      console.error("[cron recepciones-pendientes] Falló el recordatorio:", error);
    }

    let pendientes = { pedidos: 0, pagos: 0, notasCredito: 0, errores: 0 };
    try {
      pendientes = await avisarPendientesDeRegistro(ahora);
    } catch (error) {
      errores++;
      console.error("[cron recepciones-pendientes] Fallaron los pagos y NC por registrar:", error);
    }

    return NextResponse.json({
      recordatorios: recordatorios.avisos,
      pedidosRecordados: recordatorios.pedidos,
      pagosPorRegistrar: pendientes.pagos,
      notasCreditoPorRegistrar: pendientes.notasCredito,
      pedidosRevisados: pendientes.pedidos,
      errores: errores + recordatorios.errores + pendientes.errores,
    });
  } catch (error) {
    return handleError(error);
  }
}
