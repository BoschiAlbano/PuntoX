import { NextRequest, NextResponse } from "next/server";
import { getAuthContext, type AuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { leerPerfilProveedor, guardarPerfilProveedor } from "@/lib/proveedor/perfil";
import { perfilProveedorSchema } from "@/lib/validations/perfilProveedor.schema";

/*
 * Perfil comercial del proveedor (SPEC-PROV-002 D8, D9).
 * Solo comercios PROVEEDOR (lo controla getAuthContext) y solo el
 * administrador o el superadmin (PD2: no hay permiso nuevo). El comercio sale
 * siempre de la sesión (R7).
 */

/** Rechaza con 403 a quien no es administrador ni superadmin. */
function exigirAdministrador(ctx: Pick<AuthContext, "isAdministrador" | "isSuperAdmin">) {
  if (!ctx.isAdministrador && !ctx.isSuperAdmin) {
    throw createError.forbidden(
      "Solo el administrador del comercio puede ver y editar el perfil comercial",
    );
  }
}

/** GET: perfil (con `diasVigenciaReserva`) + datos de Configuracion + sucursales activas para el selector. */
export async function GET(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, tipoComercio: "PROVEEDOR" });
    exigirAdministrador(ctx);
    return NextResponse.json(await leerPerfilProveedor(ctx.tenantId));
  } catch (error) {
    return handleError(error);
  }
}

/** PATCH { descripcion?, depositoPedidosId?, …, diasVigenciaReserva? }: actualiza solo lo que llega. */
export async function PATCH(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, tipoComercio: "PROVEEDOR" });
    exigirAdministrador(ctx);

    const body = await req.json().catch(() => null);
    const datos = perfilProveedorSchema.parse(body);

    const perfil = await guardarPerfilProveedor(ctx.tenantId, datos);
    return NextResponse.json({ perfil });
  } catch (error) {
    return handleError(error);
  }
}
