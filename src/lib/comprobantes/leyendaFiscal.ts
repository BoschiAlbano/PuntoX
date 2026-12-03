/**
 * Leyenda fiscal que va impresa en un comprobante (por ahora, la de la
 * RG 5003/2021: comprobantes A a monotributistas, Ley 27.618).
 *
 * Las Notas de Crédito y de Débito no tienen letra propia: usan la de la
 * factura que corrigen, y el cliente es el de esa factura.
 */
import prisma from "@/DB/prisma";
import {
  condicionIvaAfipDesdeDescripcion,
  leyendaFiscalComprobante,
} from "@/lib/constants/afip";

const CLIENTE_CON_CONDICION = {
  Comprobante_Factura: {
    select: {
      Persona_Cliente: {
        select: { CondicionIva: { select: { Descripcion: true } } },
      },
    },
  },
} as const;

/** Leyenda del comprobante, o null si no lleva. Nunca lanza. */
export async function leyendaFiscalDeComprobante(
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<string | null> {
  try {
    const comprobante = await prisma.comprobante.findFirst({
      where: { Id: comprobanteId, TenantId: tenantId },
      select: {
        TipoComprobante: true,
        ...CLIENTE_CON_CONDICION,
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
          select: {
            Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: {
              select: { TipoComprobante: true, ...CLIENTE_CON_CONDICION },
            },
          },
        },
        Comprobante_NotaDebito: {
          select: {
            FacturaAsociada: {
              select: { TipoComprobante: true, ...CLIENTE_CON_CONDICION },
            },
          },
        },
      },
    });
    if (!comprobante) return null;

    // La factura que define letra y cliente: la propia o la asociada a la nota
    const factura =
      comprobante.Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante
        ?.Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante ??
      comprobante.Comprobante_NotaDebito?.FacturaAsociada ??
      comprobante;

    const condicion = condicionIvaAfipDesdeDescripcion(
      factura.Comprobante_Factura?.Persona_Cliente?.CondicionIva?.Descripcion,
    );
    return leyendaFiscalComprobante(factura.TipoComprobante, condicion);
  } catch (error) {
    console.error("[leyendaFiscal] No se pudo calcular la leyenda:", error);
    return null;
  }
}
