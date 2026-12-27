import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { ENTIDAD_COMUNICADO } from "@/lib/comunicados/envio";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import type { Prisma } from "../../../../prisma/generated/prisma";
import {
  entidadAvisoNuevoDispositivo,
  supabaseSessionIdActual,
} from "@/lib/auth/sesionActual";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin, permissions } =
      await getAuthContext({ req });

    // Obtener parámetros
    const { searchParams } = new URL(req.url);
    const limitParams = searchParams.get("limit");
    const limit = limitParams ? parseInt(limitParams) : 20;

    // Obtiene notificaciones (si es UsuarioId null es global para el admin, o bien específicas para el usuario)
    // Para simplificar, obtenemos las del Tenant donde UsuarioId = null O UsuarioId = current user
    // El aviso de "dispositivo nuevo" no se muestra en la misma sesión que lo
    // generó: es para los OTROS dispositivos del usuario. (EntidadId null o
    // distinto: un "not" solo excluiría también las filas con EntidadId null.)
    const sesionId = await supabaseSessionIdActual();
    // Los comunicados de proveedores son solo para quien puede ver el Marketplace
    const veComunicados =
      isAdministrador ||
      isSuperAdmin ||
      permissions.includes("*") ||
      permissions.includes(GET_PERMISSIONS.MARKETPLACE);
    const where: Prisma.NotificacionWhereInput = {
      TenantId: BigInt(tenantId),
      AND: [
        { OR: [{ UsuarioId: null }, { UsuarioId: BigInt(usuarioId) }] },
        ...(sesionId
          ? [
              {
                OR: [
                  { EntidadId: null },
                  { EntidadId: { not: entidadAvisoNuevoDispositivo(sesionId) } },
                ],
              },
            ]
          : []),
        // EntidadTipo null aparte: un "not" solo excluiría también esas filas
        ...(veComunicados
          ? []
          : [
              {
                OR: [
                  { EntidadTipo: null },
                  { EntidadTipo: { not: ENTIDAD_COMUNICADO } },
                ],
              },
            ]),
      ],
    };

    const notificaciones = await prisma.notificacion.findMany({
      where,
      orderBy: { Fecha: "desc" },
      take: limit,
    });

    const unreadCount = await prisma.notificacion.count({
      where: { ...where, Leida: false },
    });

    // Convertimos a string BigInts
    const safeData = notificaciones.map((n) => ({
      ...n,
      Id: n.Id.toString(),
      TenantId: n.TenantId.toString(),
      UsuarioId: n.UsuarioId ? n.UsuarioId.toString() : null,
      Fecha: n.Fecha.toISOString(),
    }));

    return NextResponse.json({
      data: safeData,
      pagination: { unreadCount, total: safeData.length },
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId, isAdministrador, isSuperAdmin } =
      await getAuthContext({
        req,
      });

    if (!isAdministrador && !isSuperAdmin) {
      return NextResponse.json(
        {
          error:
            "Solo administradores o superadmin pueden modificar notificaciones",
        },
        { status: 403 },
      );
    }

    const data = await req.json();
    const { markAll, id } = data;

    if (markAll) {
      await prisma.notificacion.updateMany({
        where: {
          TenantId: BigInt(tenantId),
          Leida: false,
          OR: [{ UsuarioId: null }, { UsuarioId: BigInt(usuarioId) }],
        },
        data: { Leida: true },
      });
      return NextResponse.json({
        success: true,
        message: "Todas marcadas como leídas",
      });
    } else if (id) {
      await prisma.notificacion.update({
        where: {
          Id: BigInt(id),
          TenantId: BigInt(tenantId), // ensure tenant validation
        },
        data: { Leida: true },
      });
      return NextResponse.json({
        success: true,
        message: "Marcada como leída",
      });
    }

    return NextResponse.json(
      { error: "Faltan parámetros (id o markAll)" },
      { status: 400 },
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { tenantId, isAdministrador, isSuperAdmin } = await getAuthContext({
      req,
    });

    if (!isAdministrador && !isSuperAdmin) {
      return NextResponse.json(
        {
          error:
            "Solo administradores o superadmin pueden crear notificaciones",
        },
        { status: 403 },
      );
    }

    const payload = await req.json();
    const {
      Tipo,
      Titulo,
      Mensaje,
      AccionUrl,
      EntidadTipo,
      EntidadId,
      UsuarioId,
    } = payload;

    if (!Tipo || !Titulo || !Mensaje) {
      return NextResponse.json(
        { error: "Tipo, Titulo y Mensaje son obligatorios" },
        { status: 400 },
      );
    }

    // El destinatario, si viene, tiene que ser un usuario de este comercio.
    if (UsuarioId) {
      const idDestino = /^\d+$/.test(String(UsuarioId))
        ? BigInt(String(UsuarioId))
        : null;
      const destino =
        idDestino === null
          ? null
          : await prisma.usuario.findFirst({
              where: { Id: idDestino, TenantId: BigInt(tenantId) },
              select: { Id: true },
            });
      if (!destino) {
        return NextResponse.json(
          { error: "Usuario no válido para este comercio" },
          { status: 400 },
        );
      }
    }

    // Prevencion de spam: si EntidadTipo y EntidadId existen, verificamos si hay una "No Leída"
    if (EntidadTipo && EntidadId) {
      const existing = await prisma.notificacion.findFirst({
        where: {
          TenantId: BigInt(tenantId),
          EntidadTipo,
          EntidadId,
          Leida: false,
          Tipo, // opcional, asegura que sea del mismo nivel de severidad o contexto
        },
      });

      if (existing) {
        return NextResponse.json({
          success: true,
          message: "La alerta ya existe y no ha sido leída.",
          data: {
            ...existing,
            Id: existing.Id.toString(),
            TenantId: existing.TenantId.toString(),
          },
        });
      }
    }

    const nueva = await prisma.notificacion.create({
      data: {
        TenantId: BigInt(tenantId),
        UsuarioId: UsuarioId ? BigInt(UsuarioId) : null,
        Tipo,
        Titulo,
        Mensaje,
        AccionUrl: AccionUrl || null,
        EntidadTipo: EntidadTipo || null,
        EntidadId: EntidadId || null,
        Leida: false,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        ...nueva,
        Id: nueva.Id.toString(),
        TenantId: nueva.TenantId.toString(),
        UsuarioId: nueva.UsuarioId ? nueva.UsuarioId.toString() : null,
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
