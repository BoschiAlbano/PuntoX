/**
 * GET: las rendiciones de la sucursal activa. PATCH `{ accion: "RECIBIR", ... }`: el cajero de turno
 * recibe una (SPEC-CALLE-003 D12, D15). Sigue andando con el módulo de preventa apagado.
 */
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { contarRendiciones, listarRendiciones, recibirRendicion } from "@/lib/calle/recibir";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { listarRendicionesSchema, recibirRendicionSchema } from "@/lib/validations/rendicion.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    if (!sucursalId) throw createError.validation("Elegí una sucursal");
    const { estado, soloCantidad, ...pagina } = listarRendicionesSchema.parse(
      Object.fromEntries(req.nextUrl.searchParams),
    );
    if (soloCantidad) {
      const total = await contarRendiciones(BigInt(tenantId), BigInt(sucursalId), estado);
      return NextResponse.json({ total });
    }
    return NextResponse.json(
      await listarRendiciones(
        { tenantId: BigInt(tenantId), usuarioId: BigInt(usuarioId) },
        { sucursalId: BigInt(sucursalId), estados: estado, ...pagina },
      ),
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.CAJA,
      tipoComercio: "PROVEEDOR",
    });
    const input = recibirRendicionSchema.parse(await req.json().catch(() => null));
    return NextResponse.json(
      await recibirRendicion({ tenantId: BigInt(tenantId), usuarioId: BigInt(usuarioId) }, input),
    );
  } catch (error) {
    return handleError(error);
  }
}
