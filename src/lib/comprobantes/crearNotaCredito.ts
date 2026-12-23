/**
 * Núcleo de la Nota de Crédito (SPEC-COMP-003, D10): acredita por renglones una
 * factura A/B/C. Recibe la sucursal explícita y corre todo en una transacción,
 * así que la ruta y los pedidos (specs 11, 13 y 20) la llaman igual. ARCA va
 * después del commit, en quien llama (no se mezcla con los locks de la base).
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { ESTADO_FACTURA, TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { SELECT_LINEA } from "@/lib/comprobantes/notaCredito.db";
import {
  acreditarEnTransaccion,
  type ComprobanteAcreditado,
  type ParamsCrearAcreditacion,
} from "@/lib/comprobantes/acreditar";

/**
 * Emite la Nota de Crédito de una factura. Controles propios: la factura es del
 * comercio (404 si no), no está pendiente ni anulada y, con ARCA habilitada,
 * está autorizada. Devuelve la nota y si el comercio tiene ARCA, para que la
 * ruta la envíe después del commit.
 */
export async function crearNotaCredito(
  p: ParamsCrearAcreditacion,
): Promise<{ comprobante: ComprobanteAcreditado; arcaHabilitada: boolean }> {
  const factura = await prisma.comprobante.findFirst({
    where: {
      Id: p.comprobanteOrigenId,
      TenantId: p.tenantId,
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
      TipoComprobante: true,
      SubTotal: true,
      Descuento: true,
      DescontoStock: true,
      Comprobante_Factura: {
        select: {
          ClienteId: true,
          Estado: true,
          Persona_Cliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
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

  const arcaHabilitada = await isFacturacionElectronicaHabilitada(p.tenantId);
  if (
    arcaHabilitada &&
    factura.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO
  ) {
    throw createError.validation(
      "La factura no está autorizada por ARCA: no se le puede hacer una Nota de Crédito.",
    );
  }

  const comprobante = await acreditarEnTransaccion(p, {
    tipo: "nota-credito",
    origen: factura,
    cliente: {
      id: factura.Comprobante_Factura.ClienteId,
      persona: factura.Comprobante_Factura.Persona_Cliente.Persona,
    },
  });
  return { comprobante, arcaHabilitada };
}
