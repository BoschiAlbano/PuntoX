import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  firmaInternaValida,
  origenInterno,
  programarTramoLote,
} from "@/lib/facturacion/lotes";

/** El tramo corre con `after()` dentro del tiempo de esta función. */
export const maxDuration = 60;

/**
 * POST /api/facturacion/lotes/[id]/continuar — llamada interna firmada (SPEC-FISC-003 T09)
 *
 * La disparan el tramo anterior de un lote (cuando agota su presupuesto de tiempo) y el cron
 * diario de red de seguridad. No hay sesión de usuario: se autentica con
 * `Authorization: Bearer CRON_SECRET` (sin secreto válido, 401; sin `CRON_SECRET` sólo desde
 * localhost). Responde enseguida (202) y procesa el tramo con `after()`; el lease del lote
 * evita que dos procesadores lo tomen a la vez.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!firmaInternaValida(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id) || BigInt(id) <= BigInt(0)) {
      throw createError.validation("Id de lote inválido");
    }
    const loteId = BigInt(id);

    const lote = await prisma.loteAutorizacionFiscal.findUnique({
      where: { Id: loteId },
      select: { EstadoGeneral: true },
    });
    if (!lote) throw createError.notFound("Lote no encontrado");

    // Lote ya cerrado: nada que continuar
    if (lote.EstadoGeneral !== "PENDIENTE" && lote.EstadoGeneral !== "PROCESANDO") {
      return NextResponse.json({ estadoGeneral: lote.EstadoGeneral, programado: false }, { status: 200 });
    }

    const programado = programarTramoLote(loteId, origenInterno(req));
    return NextResponse.json({ estadoGeneral: lote.EstadoGeneral, programado }, { status: 202 });
  } catch (error) {
    return handleError(error);
  }
}
