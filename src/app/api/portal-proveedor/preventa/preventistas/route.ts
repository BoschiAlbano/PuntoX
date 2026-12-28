/**
 * Preventistas y su acceso al depósito de pedidos (SPEC-CALLE-001 D4, D13).
 *
 * - GET → `{ deposito, data: [{ id, nombre, clientes, tieneAccesoDeposito }] }`.
 * - PATCH `{ usuarioId, accion: "DAR_ACCESO_DEPOSITO" }` → `{ agregado, deposito }`. Puede tardar
 *   hasta 30 segundos en notarse, por la caché de la sesión.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { exigirModuloPreventa } from "@/lib/preventa/modulo";
import { darAccesoDeposito, listarPreventistas } from "@/lib/preventa/preventistas";
import { accesoDepositoSchema } from "@/lib/validations/preventa.schema";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    return NextResponse.json(await listarPreventistas(prisma, BigInt(tenantId)));
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { tenantId, usuarioId } = await getAuthContext({
      req,
      permission: SET_PERMISSIONS.PREVENTA,
      tipoComercio: "PROVEEDOR",
    });
    await exigirModuloPreventa(tenantId);
    const input = accesoDepositoSchema.parse(await req.json().catch(() => null));
    const resultado = await prisma.$transaction((tx) =>
      darAccesoDeposito(tx, BigInt(tenantId), input.usuarioId),
    );
    if (resultado.agregado) {
      await registrarAuditoria({
        tenantId,
        usuarioId,
        accion: "DAR_ACCESO_DEPOSITO",
        usuarioAfectadoId: input.usuarioId,
        detalle: `Acceso al depósito de pedidos: ${resultado.deposito.nombre}`,
        req,
      });
    }
    return NextResponse.json(resultado);
  } catch (error) {
    return handleError(error);
  }
}
