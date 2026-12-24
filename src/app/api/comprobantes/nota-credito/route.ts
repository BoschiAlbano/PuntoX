import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { exigirOportunidad, registrarDecision } from "@/lib/facturacion/politicaAutorizacion.db";
import {
  respuestaFiscalPostergada,
  respuestaFiscalSinEnvio,
} from "@/lib/facturacion/respuestaFiscal";
import { crearNotaCredito } from "@/lib/comprobantes/crearNotaCredito";
import { crearNotaCreditoSchema } from "@/lib/validations/notaCredito.schema";

/**
 * POST: emite una Nota de Crédito desde una Factura A/B/C (devolución total o
 * parcial). Precios, descuento y letra salen de la factura, y no se puede
 * acreditar más de lo facturado. Si el comercio tiene ARCA habilitado, la
 * factura tiene que estar autorizada y la nota se envía a ARCA.
 *
 * La ruta es fina (SPEC-COMP-003 D10): sesión, validación, sucursal y ARCA. El resto
 * (controles de la factura, caja, locks, stock, cuenta corriente y escrituras) está en
 * `crearNotaCredito()`, que corre en una transacción. ARCA va después del commit.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.VENTAS });
    const tenantId = BigInt(ctx.tenantId);
    const datos = crearNotaCreditoSchema.parse(await req.json());

    const usuario = await prisma.usuario.findFirst({
      where: { Id: BigInt(ctx.usuarioId), TenantId: tenantId, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
      },
    });
    if (!usuario) throw createError.unauthorized("Usuario no encontrado");

    // La mercadería vuelve a la sucursal donde se hace la devolución
    const sucursalId = ctx.sucursalId
      ? BigInt(ctx.sucursalId)
      : usuario.Sucursales[0]?.SucursalId;
    if (!sucursalId) throw createError.validation("No tenés una sucursal asignada");

    // Autorizar ahora o después: se controla antes de escribir nada (403/400)
    const decision = await exigirOportunidad(
      {
        tenantId,
        usuarioId: usuario.Id,
        sucursalId,
        operacion: "nota-credito",
        facturaId: BigInt(datos.facturaId),
      },
      datos.solicitarArca,
    );

    const { comprobante: nota, arcaHabilitada } = await crearNotaCredito({
      tenantId,
      usuarioId: usuario.Id,
      empleadoId: usuario.EmpleadoId,
      sucursalId,
      comprobanteOrigenId: BigInt(datos.facturaId),
      renglones: datos.items,
      formaDevolucion: datos.tipoPago,
      tipoTarjeta: datos.tipoTarjeta,
      ...(decision && { alConfirmar: (tx, nota) => registrarDecision(tx, decision, nota) }),
    });

    // ARCA va después del commit y sin locks: si falla, la nota queda registrada y el
    // bloque `fiscal` dice el estado real (verificar o reprocesar desde Caja, según el caso)
    const { fiscal, compat } = !arcaHabilitada
      ? respuestaFiscalSinEnvio("nota-credito", "No aplica", {
          mensaje: "La nota de crédito quedó registrada. El comercio no tiene ARCA habilitada.",
        })
      : decision?.decision === "DELEGAR"
        ? respuestaFiscalPostergada("nota-credito")
        : await autorizarPostCommit({
            comprobanteId: nota.Id,
            tenantId,
            sucursalId,
            operacion: "nota-credito",
            usuarioId: usuario.Id,
          });

    return NextResponse.json(
      {
        comprobante: {
          id: Number(nota.Id),
          numero: nota.Numero,
          total: Number(nota.Total),
          fecha: nota.Fecha.toISOString(),
          // Campos de siempre, calculados desde el estado real
          ...compat,
          // Estado fiscal uniforme (SPEC-FISC-003)
          fiscal,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleError(error);
  }
}
