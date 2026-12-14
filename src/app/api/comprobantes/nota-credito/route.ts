import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import {
  ESTADO_FACTURA,
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { createNotaCredito } from "@/lib/services/comprobantes";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { respuestaFiscalSinEnvio } from "@/lib/facturacion/respuestaFiscal";
import { calcularNotaCredito } from "@/lib/comprobantes/notaCredito";
import {
  SELECT_ACREDITADO,
  SELECT_LINEA,
  acreditadoDe,
  aLineaFactura,
} from "@/lib/comprobantes/notaCredito.db";
import { crearNotaCreditoSchema } from "@/lib/validations/notaCredito.schema";

/**
 * POST: emite una Nota de Crédito desde una Factura A/B/C (devolución total o
 * parcial). Precios, descuento y letra salen de la factura, y no se puede
 * acreditar más de lo facturado. Si el comercio tiene ARCA habilitado, la
 * factura tiene que estar autorizada y la nota se envía a ARCA.
 *
 * CAJA-001 T10: la caja se resuelve DENTRO de la transacción. Orden de locks:
 * timeout → autorización + lock de la sucursal (403/409) → `FOR UPDATE` de la
 * factura → contador → escrituras. Sólo las formas de pago reales mueven la caja:
 * una devolución a cuenta corriente es crédito, no efectivo. ARCA va después del commit.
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

    const factura = await prisma.comprobante.findFirst({
      where: {
        Id: BigInt(datos.facturaId),
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: {
          in: [
            TIPO_COMPROBANTE_VENTA.FACTURA_A,
            TIPO_COMPROBANTE_VENTA.FACTURA_B,
            TIPO_COMPROBANTE_VENTA.FACTURA_C,
          ],
        },
      },
      select: {
        Id: true,
        SubTotal: true,
        Descuento: true,
        Comprobante_Factura: {
          select: {
            ClienteId: true,
            Estado: true,
            Persona_Cliente: { select: { ActivarCtaCte: true } },
          },
        },
        FacturaElectronica: { select: { Estado: true } },
        DetalleComprobante: { where: { EstaEliminado: false }, select: SELECT_LINEA },
      },
    });
    if (!factura?.Comprobante_Factura) {
      throw createError.notFound("Factura no encontrada");
    }
    if (factura.Comprobante_Factura.Estado === ESTADO_FACTURA.PENDIENTE) {
      throw createError.validation(
        "La factura todavía está pendiente de cobro: cobrala antes de emitir una Nota de Crédito.",
      );
    }
    if (factura.Comprobante_Factura.Estado === ESTADO_FACTURA.ANULADO) {
      throw createError.validation("La factura está anulada.");
    }

    const arcaHabilitada = await isFacturacionElectronicaHabilitada(tenantId);
    if (
      arcaHabilitada &&
      factura.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
    ) {
      throw createError.validation(
        "La factura no está autorizada por ARCA: no se le puede hacer una Nota de Crédito.",
      );
    }

    if (
      datos.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE &&
      !factura.Comprobante_Factura.Persona_Cliente.ActivarCtaCte
    ) {
      throw createError.validation(
        "El cliente no tiene cuenta corriente habilitada. Elegí otra forma de devolución.",
      );
    }

    const configuracion = await prisma.configuracion.findFirst({
      where: { TenantId: tenantId, EstaEliminado: false },
      select: { FacturaDescuentaStock: true },
    });

    const clienteId = Number(factura.Comprobante_Factura.ClienteId);

    const nota = await prisma.$transaction(
      async (tx) => {
        // Timeout de locks y caja de la sucursal resuelta con auth + lock (403/409):
        // va antes que el FOR UPDATE de la factura y que el contador.
        await configurarTimeoutLocks(tx);
        const { caja } = await exigirCajaParaEscritura(
          tx,
          { tenantId, usuarioId: usuario.Id, sucursalId },
          { permisoDominio: SET_PERMISSIONS.VENTAS },
        );

        // Bloquea la factura: dos notas a la vez no pueden acreditar lo mismo
        await tx.$queryRaw`SELECT "Id" FROM "Comprobante" WHERE "Id" = ${factura.Id} FOR UPDATE`;
        const anteriores = await tx.comprobante_NotaCredito.findMany({
          where: {
            ComprobanteId: factura.Id,
            Comprobante_Comprobante_NotaCredito_IdToComprobante: { EstaEliminado: false },
          },
          select: SELECT_ACREDITADO,
        });

        const calculo = calcularNotaCredito(
          {
            subtotal: Number(factura.SubTotal),
            descuento: Number(factura.Descuento),
            lineas: factura.DetalleComprobante.map(aLineaFactura),
          },
          acreditadoDe(anteriores),
          datos.items,
        );
        if (!calculo.ok) throw createError.validation(calculo.error);

        const numero = await getNextNumeroComprobante(
          tenantId,
          TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
          null,
          tx,
        );
        return createNotaCredito(
          tx,
          {
            tipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
            clienteId,
            descuento: calculo.descuento,
            detalles: calculo.detalles,
            formasPago: [
              {
                tipoPago: datos.tipoPago,
                monto: calculo.total,
                ...(datos.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE ? { clienteId } : {}),
              },
            ],
          },
          tenantId,
          usuario.Id,
          usuario.EmpleadoId,
          numero,
          clienteId,
          calculo.iva21,
          calculo.iva105,
          !!configuracion?.FacturaDescuentaStock,
          sucursalId,
          caja.Id,
          factura.Id,
        );
      },
      // Margen para el lock de caja (hasta 5 s) y el resto de la nota
      { timeout: 30000 },
    );

    // ARCA va después del commit y sin locks: si falla, la nota queda registrada y el
    // bloque `fiscal` dice el estado real (verificar o reprocesar desde Caja, según el caso)
    const { fiscal, compat } = arcaHabilitada
      ? await autorizarPostCommit({
          comprobanteId: nota.Id,
          tenantId,
          sucursalId,
          operacion: "nota-credito",
          usuarioId: usuario.Id,
        })
      : respuestaFiscalSinEnvio("nota-credito", "No aplica", {
          mensaje: "La nota de crédito quedó registrada. El comercio no tiene ARCA habilitada.",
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
