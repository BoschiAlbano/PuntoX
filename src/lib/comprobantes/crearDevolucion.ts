/**
 * Núcleo de la Devolución (SPEC-COMP-003, D10): acredita por renglones un
 * presupuesto o un remito de venta, con un comprobante no fiscal. Recibe la
 * sucursal explícita (en el mostrador, la activa; en un pedido, su depósito) y
 * corre todo en una transacción. No va a ARCA (R5) ni sabe de pedidos (R7).
 */
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { SELECT_LINEA } from "@/lib/comprobantes/notaCredito.db";
import {
  acreditarEnTransaccion,
  type ComprobanteAcreditado,
  type ParamsCrearAcreditacion,
} from "@/lib/comprobantes/acreditar";

const FACTURAS: number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

const CLIENTE = {
  select: {
    ClienteId: true,
    Persona_Cliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  },
} as const;

/**
 * Emite la Devolución de un presupuesto o remito de venta. Controles propios
 * (D15): el comprobante es del comercio (404 si no); una factura se corrige con
 * una Nota de Crédito y cualquier otro tipo no se devuelve (400).
 */
export async function crearDevolucion(
  p: ParamsCrearAcreditacion,
): Promise<ComprobanteAcreditado> {
  const origen = await prisma.comprobante.findFirst({
    where: { Id: p.comprobanteOrigenId, TenantId: p.tenantId, EstaEliminado: false },
    select: {
      Id: true,
      TipoComprobante: true,
      SubTotal: true,
      Descuento: true,
      DescontoStock: true,
      Comprobante_Presupuesto: CLIENTE,
      Comprobante_Remito: CLIENTE,
      DetalleComprobante: { where: { EstaEliminado: false }, select: SELECT_LINEA },
    },
  });
  if (!origen) throw createError.notFound("Comprobante no encontrado");
  if (FACTURAS.includes(origen.TipoComprobante)) {
    throw createError.validation("Las facturas se corrigen con una Nota de Crédito");
  }

  const esPresupuesto = origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.PRESUPUESTO;
  if (!esPresupuesto && origen.TipoComprobante !== TIPO_COMPROBANTE_VENTA.REMITO) {
    throw createError.validation("La devolución es solo para presupuestos y remitos de venta");
  }
  const fila = esPresupuesto ? origen.Comprobante_Presupuesto : origen.Comprobante_Remito;
  // Sin su fila de cliente no es una venta del comercio
  if (!fila) throw createError.notFound("Comprobante no encontrado");

  return acreditarEnTransaccion(p, {
    tipo: "devolucion",
    origen,
    cliente: { id: fila.ClienteId, persona: fila.Persona_Cliente.Persona },
  });
}
