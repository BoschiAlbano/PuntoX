/**
 * Textos y colores de los pedidos de la tienda (SPEC-PROV-005, §5.4). Funciones puras.
 */
import type {
  CondicionPagoDto,
  EstadoPedidoDto,
  FormaEntregaDto,
} from "@/hooks/useMarketplace";

type ColorChip = "default" | "primary" | "success" | "warning" | "danger";

const COLORES_ESTADO: Record<EstadoPedidoDto, ColorChip> = {
  EN_REVISION: "warning",
  PENDIENTE: "primary",
  FACTURADO: "success",
  RECHAZADO: "danger",
  CANCELADO: "default",
};

/** Color del chip del estado del pedido. */
export function colorEstadoPedido(estado: EstadoPedidoDto): ColorChip {
  return COLORES_ESTADO[estado] ?? "default";
}

/** Estados que se pueden elegir en el filtro de Mis pedidos. */
export const ESTADOS_FILTRO_PEDIDO: ReadonlyArray<{ clave: EstadoPedidoDto; texto: string }> = [
  { clave: "EN_REVISION", texto: "En revisión del proveedor" },
  { clave: "PENDIENTE", texto: "Pendiente" },
  { clave: "FACTURADO", texto: "Facturado" },
  { clave: "RECHAZADO", texto: "Rechazado" },
  { clave: "CANCELADO", texto: "Cancelado" },
];

const CONDICIONES: Record<CondicionPagoDto, string> = {
  CTA_CTE: "Cuenta corriente",
  CONTRA_ENTREGA: "Contra entrega",
  ANTICIPADO: "Pago anticipado",
};

/** "Cuenta corriente", "Contra entrega"... */
export function textoCondicionPago(condicion: CondicionPagoDto): string {
  return CONDICIONES[condicion] ?? condicion;
}

/** "Reparto" o "Retiro en el local" (D17). */
export function textoFormaEntrega(forma: FormaEntregaDto): string {
  return forma === "RETIRO" ? "Retiro en el local" : "Reparto";
}

/** La tienda solo cancela un pedido en revisión o pendiente (D9). */
export function sePuedeCancelarPedido(estado: EstadoPedidoDto): boolean {
  return estado === "EN_REVISION" || estado === "PENDIENTE";
}

/** "1 artículo" / "3 artículos". */
export function textoArticulos(cantidad: number): string {
  return `${cantidad} ${cantidad === 1 ? "artículo" : "artículos"}`;
}

/** Texto de la marca de reserva vencida en la lista (D11). */
export const TEXTO_RESERVA_VENCIDA = "Reserva vencida";

/** Aviso del detalle cuando la reserva venció (D11). */
export const AVISO_RESERVA_VENCIDA =
  "La reserva de tu pedido venció: el proveedor puede volver a reservarlo";

/** Aviso de una factura que se está corrigiendo (sin link hasta que ARCA la autorice, D10). */
export const TEXTO_FACTURA_CORRIGIENDO = "Facturado: la factura se está corrigiendo";

export type DiferenciaFacturado = "IGUAL" | "AGREGADO" | "MENOS" | "MAS" | "SIN_FACTURAR";

/** Cómo quedó un renglón al facturar frente a lo pedido (D10). */
export function diferenciaFacturado(r: {
  cantidad: number;
  cantidadFacturada: number;
  agregadoAlFacturar: boolean;
}): DiferenciaFacturado {
  if (r.agregadoAlFacturar) return "AGREGADO";
  if (r.cantidadFacturada <= 0) return "SIN_FACTURAR";
  if (r.cantidadFacturada < r.cantidad) return "MENOS";
  if (r.cantidadFacturada > r.cantidad) return "MAS";
  return "IGUAL";
}

/** Marca de texto de cada diferencia (no depende solo del color). */
export const TEXTO_DIFERENCIA: Record<Exclude<DiferenciaFacturado, "IGUAL">, string> = {
  AGREGADO: "Agregado",
  MENOS: "Menos de lo pedido",
  MAS: "Más de lo pedido",
  SIN_FACTURAR: "Sin facturar",
};
