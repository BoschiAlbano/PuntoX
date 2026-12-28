import { NextRequest, NextResponse } from "next/server";
import { aplicarCambiosProgramados } from "@/lib/precios/tareaDiaria";
import { handleError } from "@/lib/errors/handler";

export const maxDuration = 60;

/**
 * GET /api/cron/precios-programados
 *
 * Aplica los cambios de precio programados para hoy o atrasados, a las 00:05 de Argentina
 * (SPEC-PREC-001, D5, PD6). Con `?repaso=1` corre a las 05:00 y termina lo que haya quedado: hace
 * lo mismo, el parámetro solo distingue las dos corridas. Es idempotente; la lógica está en
 * `src/lib/precios/tareaDiaria.ts`.
 *
 * Llamado por Vercel Cron (ver vercel.json).
 * Seguridad: header Authorization: Bearer CRON_SECRET (mismo patrón que cron/comunicados);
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
    return NextResponse.json(await aplicarCambiosProgramados());
  } catch (error) {
    return handleError(error);
  }
}
