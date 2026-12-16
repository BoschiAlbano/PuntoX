/**
 * La factura de un pedido, tal como la muestran el detalle del proveedor y "Mis pedidos"
 * de la tienda (SPEC-PROV-006, D10, D11, R6).
 *
 * Solo lectura: acá nunca se crea un link (eso lo hace `avisarFactura()` después del commit
 * de la venta). `obtenerEnlaceVigente()` devuelve el link que ya existe, o `null`.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import { obtenerEnlaceVigente } from "@/lib/comprobantes/enlaces";
import { TIPO_COMPROBANTE_VENTA_LABELS } from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import { urlFactura } from "./facturarPedido";

/** Lo que se lee del comprobante de la venta del pedido (para el `select` de `ComprobanteVenta`). */
export const SELECT_COMPROBANTE_PEDIDO = {
  Id: true,
  Numero: true,
  TipoComprobante: true,
  Total: true,
  Fecha: true,
  EstaEliminado: true,
  FacturaElectronica: {
    select: { Estado: true, CAE: true, PuntoVenta: true, CbteNumero: true },
  },
} satisfies Prisma.ComprobanteSelect;

export type ComprobantePedido = Prisma.ComprobanteGetPayload<{
  select: typeof SELECT_COMPROBANTE_PEDIDO;
}>;

/** Tipo del comprobante en palabras: "Factura A", "Presupuesto". */
export function tipoDeLaFactura(comprobante: Pick<ComprobantePedido, "TipoComprobante">): string {
  return TIPO_COMPROBANTE_VENTA_LABELS[comprobante.TipoComprobante] ?? "Comprobante";
}

/**
 * Número como se muestra en Comprobantes: con CAE, el de ARCA (`0001-00000123`); si no, el
 * número interno (`00000025`).
 */
export function numeroDeLaFactura(
  comprobante: Pick<ComprobantePedido, "Numero" | "FacturaElectronica">,
): string {
  const fe = comprobante.FacturaElectronica;
  const conCae =
    fe?.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO && !!fe.CAE && fe.CbteNumero != null;
  const numero = String(conCae ? fe.CbteNumero : comprobante.Numero).padStart(8, "0");
  return conCae ? `${String(fe.PuntoVenta).padStart(4, "0")}-${numero}` : numero;
}

/**
 * URL pública de la factura si el comprobante tiene un link vigente; `null` si no hay (todavía
 * sin CAE, aviso pendiente o link anulado) o si el comprobante se dio de baja (SPEC-COMP-002 R3).
 * `proveedorTenantId`: los links son del comercio que emitió la factura.
 */
export async function linkDeLaFactura(
  comprobante: Pick<ComprobantePedido, "Id" | "EstaEliminado">,
  proveedorTenantId: bigint,
  origen?: string,
): Promise<string | null> {
  if (comprobante.EstaEliminado) return null;
  const enlace = await obtenerEnlaceVigente(comprobante.Id, proveedorTenantId);
  return enlace ? urlFactura(enlace.Token, origen) : null;
}
