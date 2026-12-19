/**
 * Estado de pago de la factura de un pedido (SPEC-PROV-008, D10): "Pagada", "Pago parcial: faltan
 * $24.630" o "Pendiente". Lo calcula el servidor con la imputación de la cuenta corriente (no se
 * guarda); acá solo están el tipo y los textos para las pantallas. Funciones puras.
 */
import { estadoCuentaCorriente } from "@/lib/cuentaCorriente/estado";
import { hoyArgentina, leerMovimientosCtaCte, type DbCtaCte } from "@/lib/cuentaCorriente/movimientos";
import { formatearPesos } from "@/lib/pedidos/numero";

export type EstadoPagoFactura = "PAGADA" | "PARCIAL" | "PENDIENTE";

/** Lo que mandan los detalles del pedido (proveedor y tienda) cuando la factura tiene estado de pago. */
export interface PagoFactura {
  estado: EstadoPagoFactura;
  /** Lo que falta cobrar de la factura (0 si está pagada). */
  pendiente: number;
}

/**
 * Estado de pago de la factura de un pedido, de la imputación de la cuenta corriente del cliente
 * (spec 3), igual que `montosACobrar()` de `entregas/carga.ts`. Una sola lectura de movimientos.
 *
 * `tenantId` es el comercio dueño de la cuenta corriente (el proveedor) y `clienteId` el
 * `PersonaClienteId` del pedido: ambos salen del pedido ya leído con el comercio de la sesión, nunca
 * de la query. Un comprobante sin parte en cuenta corriente (cobrado al facturar, `ANTICIPADO`) no
 * tiene nada pendiente: queda "Pagada".
 */
export async function estadoPagoDeFactura(
  db: DbCtaCte,
  tenantId: bigint | number,
  clienteId: bigint | number,
  comprobanteId: bigint | number,
  hoy: string = hoyArgentina(),
): Promise<PagoFactura> {
  const movimientos = await leerMovimientosCtaCte(db, BigInt(tenantId), [BigInt(clienteId)]);
  const lista = movimientos.get(BigInt(clienteId).toString()) ?? [];
  const estado = estadoCuentaCorriente(lista, hoy).estadosPago.find(
    (e) => e.comprobanteId === Number(comprobanteId),
  );
  if (!estado) return { estado: "PAGADA", pendiente: 0 };
  return { estado: estado.estado, pendiente: Math.max(estado.pendiente, 0) };
}

type ColorChip = "success" | "warning" | "default";

/** "Pagada", "Pago parcial: faltan $24.630" o "Pendiente". */
export function textoEstadoPagoFactura(pago: PagoFactura): string {
  if (pago.estado === "PAGADA") return "Pagada";
  if (pago.estado === "PARCIAL") return `Pago parcial: faltan ${formatearPesos(pago.pendiente)}`;
  return "Pendiente";
}

/** Color del chip del estado de pago. */
export function colorEstadoPagoFactura(estado: EstadoPagoFactura): ColorChip {
  if (estado === "PAGADA") return "success";
  if (estado === "PARCIAL") return "warning";
  return "default";
}
