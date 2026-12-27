import { NextRequest, NextResponse } from "next/server";
import { correrTareaDiaria } from "@/lib/comunicados/tareaDiaria";
import { handleError } from "@/lib/errors/handler";

export const maxDuration = 60;

/**
 * GET /api/cron/comunicados
 *
 * Tarea diaria de comunicados, a las 8:00 de Argentina (SPEC-PROV-012, D6, D7, D9, D10): programados,
 * productos nuevos, reposición y envíos sin terminar. Es idempotente; la lógica está en
 * `src/lib/comunicados/tareaDiaria.ts`.
 *
 * Llamado por Vercel Cron una vez por día (ver vercel.json).
 * Seguridad: header Authorization: Bearer CRON_SECRET (mismo patrón que cron/recepciones-pendientes);
 * sin CRON_SECRET solo se permite desde localhost.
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
    return NextResponse.json(await correrTareaDiaria());
  } catch (error) {
    return handleError(error);
  }
}
