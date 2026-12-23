/**
 * PATCH /api/sucursales/transferencias/[id] (SPEC-STOCK-001, D2 a D8): `accion` =
 * `EDITAR`, `ENVIAR`, `RECIBIR` o `ANULAR`. Pide `transferencias:set`. Editar, enviar y
 * anular van con el origen como sucursal activa; recibir, con el destino (R5).
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  anularTransferencia,
  editarTransferencia,
  enviarTransferencia,
  MENSAJE_NO_ENCONTRADA,
  recibirTransferencia,
  type ContextoTransferencia,
  type ResultadoTransferencia,
} from "@/lib/stock/transferencias";
import { avisarTransferencia } from "@/lib/stock/transferenciasAvisos";
import { exigirSucursalActiva } from "@/lib/sucursal/sucursalActiva";
import { accionTransferenciaSchema, type AccionTransferencia } from "@/lib/validations/transferenciaStock.schema";

function ejecutar(ctx: ContextoTransferencia, id: bigint, datos: AccionTransferencia): Promise<ResultadoTransferencia> {
  switch (datos.accion) {
    case "EDITAR":
      return editarTransferencia(ctx, id, datos);
    case "ENVIAR":
      return enviarTransferencia(ctx, id);
    case "RECIBIR":
      return recibirTransferencia(ctx, id, datos);
    case "ANULAR":
      return anularTransferencia(ctx, id);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { tenantId, usuarioId, sucursalId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.TRANSFERENCIAS,
    });
    exigirSucursalActiva(sucursalId);
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id)) throw createError.notFound(MENSAJE_NO_ENCONTRADA);

    const datos = accionTransferenciaSchema.parse(await req.json());
    const data = await ejecutar({ tenantId, usuarioId, sucursalId }, BigInt(id), datos);
    if (datos.accion !== "EDITAR") {
      await avisarTransferencia({ tenantId, usuarioId }, datos.accion, data);
    }
    return NextResponse.json({ data });
  } catch (error) {
    return handleError(error);
  }
}
