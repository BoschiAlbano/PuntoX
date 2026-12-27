/**
 * Textos y colores de los pedidos de la tienda (SPEC-PROV-005, §5.4). Funciones puras.
 */
import type {
  CondicionPagoDto,
  EstadoDiferenciaDto,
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
  EN_REPARTO: "primary",
  ENTREGADO: "success",
  ENTREGADO_PARCIAL: "warning",
  NO_ENTREGADO: "danger",
  ANULADO: "default",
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
  { clave: "EN_REPARTO", texto: "En reparto" },
  { clave: "ENTREGADO", texto: "Entregado" },
  { clave: "ENTREGADO_PARCIAL", texto: "Entregado parcial" },
  { clave: "NO_ENTREGADO", texto: "No entregado" },
  { clave: "ANULADO", texto: "Anulado" },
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

/** Estados en los que el pedido ya tiene factura: se ve la factura y lo facturado frente a lo pedido. */
export const ESTADOS_CON_FACTURA_TIENDA: readonly EstadoPedidoDto[] = [
  "FACTURADO",
  "EN_REPARTO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
  "NO_ENTREGADO",
  "ANULADO",
];

/** La tienda solo cancela un pedido en revisión o pendiente (D9). */
export function sePuedeCancelarPedido(estado: EstadoPedidoDto): boolean {
  return estado === "EN_REVISION" || estado === "PENDIENTE";
}

/**
 * "Promo: Semana de la galletita (-20 %)", "Promo: Galletitas" con precio especial o "Por
 * cantidad (-10 %)" (SPEC-PROV-013, §5.4). `null` a precio de lista.
 */
export function textoPromocion(
  nombre: string | null | undefined,
  porcentaje: number | null | undefined,
): string | null {
  const rebaja = porcentaje ? ` (-${String(porcentaje).replace(".", ",")} %)` : "";
  if (nombre) return `Promo: ${nombre}${rebaja}`;
  return rebaja ? `Por cantidad${rebaja}` : null;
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

/**
 * Título del evento de la línea de tiempo para lo que pasa con la entrega (SPEC-PROV-008, D22).
 * El servidor solo arma el texto de los primeros eventos; el resto lo escribe acá, con la voz de la
 * tienda. Devuelve `textoServidor` en las demás acciones.
 */
export function textoEventoTienda(accion: string, textoServidor: string, proveedor: string): string {
  switch (accion) {
    case "ENVIAR_A_ENTREGAS":
      return `${proveedor} preparó tu pedido para entregarlo`;
    case "ARMAR_CARGA":
      return "Tu pedido salió en reparto";
    case "ENTREGAR":
      return "Tu pedido fue entregado";
    case "ENTREGAR_PARCIAL":
      return "Tu pedido fue entregado en parte";
    case "ENTREGAR_EN_LOCAL":
      return "Retiraste tu pedido en el local";
    case "NO_ENTREGAR":
      return "Tu pedido no se pudo entregar";
    case "ANULAR":
      return `${proveedor} anuló el pedido`;
    case "COBRO_REGISTRADO":
      return `${proveedor} registró un cobro`;
    case "RECEPCION_CONFIRMADA":
      return "Confirmaste la recepción del pedido";
    case "DIFERENCIA_INFORMADA":
      return "Informaste una diferencia en la recepción";
    case "ACEPTAR_DIFERENCIA":
      return `${proveedor} aceptó la diferencia con una nota de crédito`;
    case "RECHAZAR_DIFERENCIA":
      return `${proveedor} rechazó la diferencia`;
    default:
      return textoServidor;
  }
}

/**
 * Lo que el proveedor le avisa a la tienda en el resultado de la entrega: el detalle del último
 * evento de entrega, que incluye "El proveedor va a emitir una NC por 2 cajas" cuando la NC espera
 * a la caja. `null` si no hay aviso.
 */
export function avisoDeEntrega(
  estado: EstadoPedidoDto,
  eventos: ReadonlyArray<{ accion: string; detalle: string | null }>,
): string | null {
  const acciones: Partial<Record<EstadoPedidoDto, readonly string[]>> = {
    ENTREGADO_PARCIAL: ["ENTREGAR_PARCIAL", "ENTREGAR_EN_LOCAL"],
    NO_ENTREGADO: ["NO_ENTREGAR"],
    ANULADO: ["ANULAR"],
  };
  const buscadas = acciones[estado];
  if (!buscadas) return null;
  const evento = [...eventos].reverse().find((e) => buscadas.includes(e.accion) && e.detalle);
  return evento?.detalle ?? null;
}

// ---------------------------------------------------------------------------
// Recepción en la tienda (SPEC-PROV-009)
// ---------------------------------------------------------------------------

/** Marca de "Mis pedidos" para un pedido entregado que la tienda todavía no confirmó (D12). */
export const TEXTO_SIN_CONFIRMAR = "Sin confirmar";

/** Estados en los que corresponde que la tienda confirme la recepción (D1). */
export const ESTADOS_PARA_RECIBIR: readonly EstadoPedidoDto[] = [
  "EN_REPARTO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
];

/** `true` si el pedido está entregado y la tienda no confirmó la recepción (la marca "Sin confirmar"). */
export function estaSinConfirmar(pedido: {
  estado: EstadoPedidoDto;
  recepcionConfirmada?: boolean;
}): boolean {
  return (
    (pedido.estado === "ENTREGADO" || pedido.estado === "ENTREGADO_PARCIAL") &&
    pedido.recepcionConfirmada === false
  );
}

/** "Diferencia informada", "Aceptada con NC" o "Rechazada" en la lista (D10, D11). */
export function textoEstadoDiferencia(estado: EstadoDiferenciaDto): string {
  switch (estado) {
    case "INFORMADA":
      return "Diferencia informada";
    case "ACEPTADA":
      return "Aceptada con NC";
    case "RECHAZADA":
      return "Rechazada";
  }
}

/** Color del chip del estado de la diferencia. */
export function colorEstadoDiferencia(estado: EstadoDiferenciaDto): ColorChip {
  switch (estado) {
    case "INFORMADA":
      return "warning";
    case "ACEPTADA":
      return "success";
    case "RECHAZADA":
      return "danger";
  }
}

/**
 * El estado de la diferencia en el detalle (D16): "Informada", "Aceptada con NC 0003-00000890"
 * (con el número si se conoce) o "Rechazada: comentario".
 */
export function textoDiferenciaDetalle(
  estado: EstadoDiferenciaDto,
  extra: { numeroNc?: string | null; comentario?: string | null } = {},
): string {
  if (estado === "INFORMADA") return "Informada";
  if (estado === "ACEPTADA") {
    return extra.numeroNc ? `Aceptada con NC ${extra.numeroNc}` : "Aceptada con NC";
  }
  const comentario = extra.comentario?.trim();
  return comentario ? `Rechazada: ${comentario}` : "Rechazada";
}

/** La URL de la cuenta corriente del proveedor local (pantalla existente de proveedores). */
export function urlCuentaCorrienteProveedor(proveedor: { id: number; razonSocial: string }): string {
  const params = new URLSearchParams({
    proveedorId: String(proveedor.id),
    nombre: proveedor.razonSocial,
  });
  return `/proveedores/cuentas-corrientes?${params.toString()}`;
}
