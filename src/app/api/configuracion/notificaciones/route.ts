import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";

const saveNotificacionesSchema = z.object({
  resumenDiario: z.boolean(),
  stockBajo: z.boolean(),
  /** Email a los administradores al cerrar una caja. */
  cierreCaja: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CONFIGURACION,
    });
    if (!tenantId) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const config = await prisma.configuracion.findFirst({
      where: {
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      select: {
        NotificacionesResumenDiario: true,
        NotificacionesStockBajo: true,
        NotificacionesCierreCaja: true,
      },
      orderBy: {
        Id: "desc",
      },
    });

    if (!config) {
      return NextResponse.json(
        {
          notificaciones: {
            resumenDiario: false,
            stockBajo: true,
            cierreCaja: false,
          },
        },
        { status: 200 },
      );
    }

    return NextResponse.json(
      {
        notificaciones: {
          resumenDiario: config.NotificacionesResumenDiario ?? false,
          stockBajo: config.NotificacionesStockBajo ?? true,
          cierreCaja: config.NotificacionesCierreCaja ?? false,
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CONFIGURACION,
    });
    if (!tenantId) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    const json = await req.json().catch(() => null);
    const parsed = saveNotificacionesSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const config = await prisma.configuracion.findFirst({
      where: {
        TenantId: BigInt(tenantId),
        EstaEliminado: false,
      },
      select: { Id: true },
      orderBy: {
        Id: "desc",
      },
    });

    if (!config) {
      return NextResponse.json(
        { error: "Configuracion no encontrada" },
        { status: 404 },
      );
    }

    const updated = await prisma.configuracion.update({
      where: { Id: config.Id, TenantId: BigInt(tenantId) },
      data: {
        NotificacionesResumenDiario: data.resumenDiario,
        NotificacionesStockBajo: data.stockBajo,
        ...(data.cierreCaja !== undefined
          ? { NotificacionesCierreCaja: data.cierreCaja }
          : {}),
      },
      select: {
        NotificacionesResumenDiario: true,
        NotificacionesStockBajo: true,
        NotificacionesCierreCaja: true,
      },
    });

    return NextResponse.json(
      {
        notificaciones: {
          resumenDiario: updated.NotificacionesResumenDiario,
          stockBajo: updated.NotificacionesStockBajo,
          cierreCaja: updated.NotificacionesCierreCaja,
        },
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    return handleError(error);
  }
}
