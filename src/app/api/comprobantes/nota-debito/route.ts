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
import { createNotaDebito } from "@/lib/services/comprobantes";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { autorizarPostCommit } from "@/lib/facturacion/autorizarPostCommit";
import { exigirOportunidad, registrarDecision } from "@/lib/facturacion/politicaAutorizacion.db";
import {
  respuestaFiscalPostergada,
  respuestaFiscalSinEnvio,
} from "@/lib/facturacion/respuestaFiscal";
import { crearNotaDebitoSchema } from "@/lib/validations/notaDebito.schema";

const FACTURAS: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

/**
 * POST: emite una Nota de Débito sobre una Factura A/B/C ya emitida (recargo
 * por intereses, gastos, diferencia de precio). La letra es la de la
 * factura. Si el comercio tiene ARCA habilitado, la factura tiene que estar
 * autorizada y la nota se envía a ARCA con la factura asociada.
 *
 * CAJA-001 T10: la caja se resuelve DENTRO de la transacción. Orden de locks:
 * timeout → autorización + lock de la sucursal (403/409) → contador → escrituras. Sólo la forma de pago real mueve la caja: una
 * ND a cuenta corriente es deuda, no efectivo. ARCA va después del commit.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await getAuthContext({ req, permission: SET_PERMISSIONS.VENTAS });
    const tenantId = BigInt(ctx.tenantId);
    const datos = crearNotaDebitoSchema.parse(await req.json());

    const usuario = await prisma.usuario.findFirst({
      where: { Id: BigInt(ctx.usuarioId), TenantId: tenantId, EstaEliminado: false },
      select: {
        Id: true,
        EmpleadoId: true,
        Sucursales: { where: { EsDefault: true }, select: { SucursalId: true }, take: 1 },
      },
    });
    if (!usuario) throw createError.unauthorized("Usuario no encontrado");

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
        operacion: "nota-debito",
        facturaId: BigInt(datos.facturaId),
      },
      datos.solicitarArca,
    );

    // Factura que se corrige
    const factura = await prisma.comprobante.findFirst({
      where: {
        Id: BigInt(datos.facturaId),
        TenantId: tenantId,
        EstaEliminado: false,
        TipoComprobante: { in: FACTURAS },
      },
      select: {
        Id: true,
        TipoComprobante: true,
        Comprobante_Factura: {
          select: {
            ClienteId: true,
            Estado: true,
            Persona_Cliente: { select: { ActivarCtaCte: true } },
          },
        },
        FacturaElectronica: { select: { Estado: true } },
      },
    });
    if (!factura?.Comprobante_Factura) {
      throw createError.notFound("Factura no encontrada");
    }
    if (factura.Comprobante_Factura.Estado === ESTADO_FACTURA.PENDIENTE) {
      throw createError.validation(
        "La factura todavía está pendiente de cobro: cobrala antes de emitir una Nota de Débito.",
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
        "La factura no está autorizada por ARCA: no se le puede hacer una Nota de Débito.",
      );
    }

    if (
      datos.tipoPago === TIPO_PAGO.CUENTA_CORRIENTE &&
      !factura.Comprobante_Factura.Persona_Cliente.ActivarCtaCte
    ) {
      throw createError.validation(
        "El cliente no tiene cuenta corriente habilitada. Elegí efectivo o transferencia.",
      );
    }

    // La C no discrimina IVA
    const alicuotaIva =
      factura.TipoComprobante === TIPO_COMPROBANTE_VENTA.FACTURA_C ? 0 : datos.alicuotaIva;

    const nota = await prisma.$transaction(
      async (tx) => {
        // Timeout de locks y caja de la sucursal resuelta con auth + lock (403/409):
        // va antes que el contador.
        await configurarTimeoutLocks(tx);
        const { caja } = await exigirCajaParaEscritura(
          tx,
          { tenantId, usuarioId: usuario.Id, sucursalId },
          { permisoDominio: SET_PERMISSIONS.VENTAS },
        );

        const numero = await getNextNumeroComprobante(
          tenantId,
          TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
          null,
          tx,
        );
        const creada = await createNotaDebito(tx, {
          tenantId,
          usuarioId: usuario.Id,
          empleadoId: usuario.EmpleadoId,
          sucursalId,
          cajaId: caja.Id,
          numero,
          clienteId: Number(factura.Comprobante_Factura!.ClienteId),
          facturaAsociadaId: factura.Id,
          concepto: datos.concepto,
          importe: datos.importe,
          alicuotaIva,
          tipoPago: datos.tipoPago,
        });
        if (decision) await registrarDecision(tx, decision, creada);
        return creada;
      },
      // Margen para el lock de caja (hasta 5 s) y el resto de la nota
      { timeout: 30000 },
    );

    // ARCA va después del commit y sin locks: si falla, la nota queda registrada y el
    // bloque `fiscal` dice el estado real (verificar o reprocesar desde Caja, según el caso)
    const { fiscal, compat } = !arcaHabilitada
      ? respuestaFiscalSinEnvio("nota-debito", "No aplica", {
          mensaje: "La nota de débito quedó registrada. El comercio no tiene ARCA habilitada.",
        })
      : decision?.decision === "DELEGAR"
        ? respuestaFiscalPostergada("nota-debito")
        : await autorizarPostCommit({
            comprobanteId: nota.Id,
            tenantId,
            sucursalId,
            operacion: "nota-debito",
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
