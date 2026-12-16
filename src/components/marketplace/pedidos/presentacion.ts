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
