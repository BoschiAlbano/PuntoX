import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { pedirVerificacion } from "@/lib/proveedor/perfil";

/*
 * Pedir la verificación del comercio (SPEC-PROV-011 D2).
 * Solo comercios PROVEEDOR y solo el administrador (o el superadmin). Sin body: el comercio
 * sale siempre de la sesión.
 */

/** POST: pasa a PENDIENTE si el perfil está completo; si no, 400 con lo que falta. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, tipoComercio: "PROVEEDOR" });
    if (!ctx.isAdministrador && !ctx.isSuperAdmin) {
      throw createError.forbidden("Solo el administrador del comercio puede pedir la verificación");
    }

    await pedirVerificacion(ctx.tenantId);
    return NextResponse.json({ estadoVerificacion: "PENDIENTE" });
  } catch (error) {
    return handleError(error);
  }
}
