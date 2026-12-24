import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { resolverTransicion, type AccionVerificacion } from "@/lib/marketplace/directorio";
import {
  notificarDecisionVerificacion,
  type DecisionVerificacion,
} from "@/lib/marketplace/verificacion";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  accion: z.enum(["VERIFICAR", "RECHAZAR", "QUITAR"]),
  observacion: z.string().trim().max(500, "El motivo no puede superar los 500 caracteres").optional(),
});

const AUDITORIA = {
  VERIFICAR: { accion: "VERIFICAR_PROVEEDOR", decision: "APROBADA", texto: "Verificó al proveedor" },
  RECHAZAR: { accion: "RECHAZAR_VERIFICACION", decision: "RECHAZADA", texto: "Rechazó la verificación del proveedor" },
  QUITAR: { accion: "QUITAR_VERIFICACION", decision: "RETIRADA", texto: "Quitó la verificación del proveedor" },
} as const satisfies Record<
  string,
  { accion: string; decision: DecisionVerificacion; texto: string }
>;

/**
 * PATCH /api/admin/tenants/[id]/verificacion
 * Body: { accion: "VERIFICAR" | "RECHAZAR" | "QUITAR", observacion? }
 *
 * Decide la verificación de un proveedor (SPEC-PROV-011). Es siempre una
 * acción explícita: abrir la constancia de ARCA no verifica. La transición es
 * un `updateMany` condicional por el estado de origen (si otro la cambió antes,
 * 409); la auditoría y el aviso van después de la transacción. Rechazar y
 * quitar exigen motivo. Quitar saca al proveedor del directorio al instante
 * (R1 exige VERIFICADO). Solo superadmin.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { isSuperAdmin, usuarioId } = await getAuthContext({ req });
    if (!isSuperAdmin) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { id } = await params;
    if (!/^\d+$/.test(id)) throw createError.validation("Id de comercio inválido");
    const tenantId = BigInt(id);

    const body = bodySchema.parse(await req.json().catch(() => ({})));
    const accion: AccionVerificacion = body.accion;
    const motivo = body.observacion?.trim() || null;

    const perfil = await prisma.perfilProveedor.findUnique({
      where: { TenantId: tenantId },
      select: { EstadoVerificacion: true },
    });
    if (!perfil) throw createError.notFound("Proveedor no encontrado");

    const transicion = resolverTransicion(accion, perfil.EstadoVerificacion, motivo);
    if (!transicion.ok) {
      if (transicion.error === "MOTIVO_OBLIGATORIO") {
        throw createError.validation("El motivo es obligatorio para rechazar o quitar la verificación");
      }
      throw createError.conflict(
        "El estado de la verificación ya cambió. Recargá la ficha y volvé a intentar.",
      );
    }

    const ahora = new Date();
    const data =
      accion === "VERIFICAR"
        ? {
            EstadoVerificacion: transicion.hasta,
            FechaVerificacion: ahora,
            VerificadoPorUsuarioId: usuarioId,
            ObservacionVerificacion: null,
          }
        : accion === "RECHAZAR"
          ? {
              // No se pisan fechas ni verificador: quién rechazó y cuándo queda en la auditoría
              EstadoVerificacion: transicion.hasta,
              ObservacionVerificacion: motivo,
            }
          : {
              // Idem al quitar: se conserva la trazabilidad y no se toca MostrarEnDirectorio
              EstadoVerificacion: transicion.hasta,
              ObservacionVerificacion: motivo,
            };

    const { count } = await prisma.$transaction((tx) =>
      tx.perfilProveedor.updateMany({
        where: { TenantId: tenantId, EstadoVerificacion: { in: [...transicion.desde] } },
        data,
      }),
    );
    if (count === 0) {
      throw createError.conflict(
        "El estado de la verificación ya cambió. Recargá la ficha y volvé a intentar.",
      );
    }

    const info = AUDITORIA[accion];
    await registrarAuditoria({
      tenantId,
      usuarioId,
      accion: info.accion,
      detalle: `${info.texto}${motivo ? `. Motivo: ${motivo}` : ""}`,
      valorAnterior: { estadoVerificacion: perfil.EstadoVerificacion },
      valorNuevo: { estadoVerificacion: transicion.hasta, ...(motivo ? { observacion: motivo } : {}) },
      req,
    });
    await notificarDecisionVerificacion({ tenantId, decision: info.decision, motivo });

    return NextResponse.json({ ok: true, estadoVerificacion: transicion.hasta });
  } catch (error) {
    return handleError(error);
  }
}
