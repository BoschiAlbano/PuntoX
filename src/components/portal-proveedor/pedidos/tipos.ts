/**
 * Tipos y textos de la pantalla de pedidos del proveedor (SPEC-PROV-005, T11, §5.2 y §5.4).
 * Reflejan lo que devuelve `/api/portal-proveedor/pedidos`. Funciones puras, seguras
 * para el navegador.
 */

export type EstadoPedido = "EN_REVISION" | "PENDIENTE" | "FACTURADO" | "RECHAZADO" | "CANCELADO";
export type OrigenPedido = "MARKETPLACE" | "INTERNO" | "PREVENTISTA" | "AUTOVENTA";
export type FormaEntrega = "REPARTO" | "RETIRO";
export type CondicionPago = "CTA_CTE" | "CONTRA_ENTREGA" | "ANTICIPADO";
export type MotivoRevision =
  | "VINCULO_SUSPENDIDO"
  | "DEUDA_VENCIDA"
  | "SUPERA_CREDITO"
  | "REVISION_MANUAL";

/**
 * Entrega estimada de un pedido (SPEC-PROV-007, D8, D11). Sin zonas (R6) todo va en `null`.
 * `fecha` es "AAAA-MM-DD"; `texto` sale armado del servidor ("Entrega estimada: viernes 11/12",
 * "Para retirar desde el martes 15/12").
 */
export interface EntregaPedido {
  fecha: string | null;
  zonaId: number | null;
  zonaNombre: string | null;
  texto: string | null;
}

/** Fila de la bandeja (`GET /api/portal-proveedor/pedidos`). */
export interface PedidoFila {
  id: number;
  numero: number;
  numeroTexto: string;
  cliente: { id: number; nombre: string };
  /** `null` si el cliente no usa PuntoX. */
  tienda: { id: number; nombre: string } | null;
  origen: OrigenPedido;
  estado: EstadoPedido;
  estadoTexto: string;
  total: number;
  formaEntrega: FormaEntrega;
  motivoRevision: MotivoRevision | null;
  fecha: string;
  /** Hasta cuándo vale la reserva (ISO); `null` si no vence o no es un pendiente (PROV-006, D11). */
  reservaVenceEn: string | null;
  reservaVencida: boolean;
  /** Fecha estimada y zona (SPEC-PROV-007); opcional por si la API todavía no la manda. */
  entrega?: EntregaPedido;
}

/** Fila para `GenericCrud` (pide `Id`). */
export type PedidoRow = PedidoFila & { Id: number };

export interface AutorPedido {
  lado: "PROVEEDOR" | "TIENDA" | "SISTEMA";
  usuario: string | null;
}

export interface RenglonPedido {
  id: number;
  articuloId: number;
  codigo: number;
  descripcion: string;
  codigoBarra: string;
  unidad: string;
  unidadesPorBulto: number;
  cantidad: number;
  reservada: number;
  aReponer: number;
  precioUnitario: number;
  subtotal: number;
  /** Lo que salió en la factura (PROV-006, D2); 0 mientras el pedido no se factura. */
  cantidadFacturada: number;
  /** Renglón que no estaba en el pedido y se sumó al facturar (cantidad pedida 0). */
  agregadoAlFacturar: boolean;
}

export interface EventoPedido {
  id: number;
  fecha: string;
  accion: string;
  estadoAnterior: EstadoPedido | null;
  estadoNuevo: EstadoPedido | null;
  lado: AutorPedido["lado"];
  usuario: string | null;
  detalle: string | null;
  visibleTienda: boolean;
  comprobanteId: number | null;
  repartoId: number | null;
}

/** La factura (o el comprobante) de un pedido facturado (PROV-006, D10). */
export interface VentaDelPedido {
  comprobanteId: number;
  /** "0001-00000123" con CAE; el número interno si no. */
  numero: string;
  /** "Factura A", "Presupuesto"… */
  tipo: string;
  total: number;
  fecha: string;
  facturadoPor: string | null;
  link: string | null;
  /** ARCA todavía no la autorizó (o se está corrigiendo): el aviso sale cuando esté lista. */
  facturaPendiente: boolean;
}

/** Detalle de un pedido (`GET /api/portal-proveedor/pedidos?Id=`). */
export interface PedidoDetalle {
  id: number;
  numero: number;
  numeroTexto: string;
  estado: EstadoPedido;
  estadoTexto: string;
  origen: OrigenPedido;
  resumen: { texto: string };
  cliente: {
    id: number;
    nombre: string;
    direccion: string | null;
    telefono: string | null;
    mail: string | null;
  };
  tienda: { id: number; nombre: string } | null;
  sucursalEntrega: { id: number; nombre: string; direccion: string | null } | null;
  deposito: { id: number; nombre: string };
  condicionPago: CondicionPago;
  formaEntrega: FormaEntrega;
  total: number;
  montoMinimoAplicado: number;
  notasTienda: string | null;
  notasProveedor: string | null;
  motivoRevision: MotivoRevision | null;
  detalleRevision: string | null;
  motivoRechazo: string | null;
  fechaCreacion: string;
  fechaReserva: string | null;
  fechaAceptacion: string | null;
  creadoPor: AutorPedido;
  aceptadoPor: AutorPedido | null;
  reserva: { venceEn: string | null; vencida: boolean };
  /** Fecha estimada de entrega y zona (SPEC-PROV-007). */
  entrega?: EntregaPedido;
  venta: VentaDelPedido | null;
  /** Texto listo para WhatsApp; solo en un pedido facturado cuya factura no está pendiente. */
  textoAviso: string | null;
  renglones: RenglonPedido[];
  lineaDeTiempo: EventoPedido[];
}

/** Respuesta de `VOLVER_A_RESERVAR` (PROV-006, D13). */
export interface ResultadoVolverAReservar {
  estado: string;
  id: number;
  numeroTexto: string;
  reservaVenceEn: string | null;
  renglones: {
    articuloId: number;
    descripcion: string;
    cantidad: number;
    reservada: number;
    aReponer: number;
  }[];
  hayAReponer: boolean;
}

/** Un problema que impide guardar el pedido interno. */
export interface ErrorPedidoInterno {
  codigo: string;
  texto: string;
  articuloId?: number;
}

/** Algo que el proveedor tiene que saber antes de guardar (motivos de D7, "a reponer"). */
export interface AvisoPedidoInterno {
  codigo: string;
  texto: string;
  articuloId?: number;
}

export interface RenglonValidacion {
  articuloId: number;
  descripcion: string;
  cantidad: number;
  precioUnitario: number | null;
  subtotal: number;
  disponible: number | null;
  aReponer: number;
  error: string | null;
}

/** `validacion` del `POST ?validar=true`. */
export interface ValidacionInterna {
  puedeGuardar: boolean;
  errores: ErrorPedidoInterno[];
  avisos: AvisoPedidoInterno[];
  renglones: RenglonValidacion[];
  total: number;
  montoMinimo: number;
  faltante: number;
  cliente: { id: number; nombre: string };
  tiendaVinculada: boolean;
}

/** Pedido recién guardado (`POST` sin validar). */
export interface PedidoCreadoInterno {
  id: number;
  numeroTexto: string;
  estado: EstadoPedido;
  total: number;
  hayAReponer: boolean;
}

/** Cuerpo del pedido interno (nunca lleva precios ni totales, R2). */
export interface CuerpoPedidoInterno {
  clienteId: number;
  renglones: { articuloId: number; cantidad: number }[];
  condicionPago: CondicionPago;
  formaEntrega?: FormaEntrega;
  notas?: string;
}

/* ------------------------------ Textos ------------------------------ */

export const TEXTO_ORIGEN: Record<OrigenPedido, string> = {
  MARKETPLACE: "Tienda",
  INTERNO: "Interno",
  PREVENTISTA: "Preventista",
  AUTOVENTA: "Autoventa",
};

export const TEXTO_FORMA_ENTREGA: Record<FormaEntrega, string> = {
  REPARTO: "Reparto",
  RETIRO: "Retiro en el local",
};

export const TEXTO_CONDICION_PAGO: Record<CondicionPago, string> = {
  CTA_CTE: "Cuenta corriente",
  CONTRA_ENTREGA: "Contra entrega",
  ANTICIPADO: "Pago anticipado",
};

export const TEXTO_MOTIVO_REVISION: Record<MotivoRevision, string> = {
  VINCULO_SUSPENDIDO: "Vínculo suspendido",
  DEUDA_VENCIDA: "Deuda vencida",
  SUPERA_CREDITO: "Supera el crédito",
  REVISION_MANUAL: "Revisión manual",
};

/** Texto de lo que pasó en el pedido, para la línea de tiempo. */
const TEXTO_ACCION: Record<string, string> = {
  ENVIAR: "Pedido enviado por la tienda",
  CREAR_INTERNO: "Pedido cargado por el proveedor",
  ACEPTAR: "Pedido aceptado",
  RECHAZAR: "Pedido rechazado",
  CANCELAR: "Pedido cancelado",
  CAMBIAR_FORMA_ENTREGA: "Cambió la forma de entrega",
  FACTURAR: "Pedido facturado",
  ENTREGAR: "Pedido entregado",
  ENTREGAR_PARCIAL: "Pedido entregado en parte",
  NO_ENTREGAR: "Pedido no entregado",
  ANULAR: "Pedido anulado",
  COBRO_REGISTRADO: "Cobro registrado",
  FECHA_ENTREGA: "Fecha de entrega",
  RESERVA_VENCIDA: "Reserva vencida",
  VOLVER_A_RESERVAR: "Se volvió a reservar",
  AVISO_FACTURA: "Aviso de la factura",
};

/** "ARMAR_CARGA" → "Armar carga" para las acciones sin texto propio. */
export function textoAccion(accion: string): string {
  const conocido = TEXTO_ACCION[accion];
  if (conocido) return conocido;
  const legible = accion.toLowerCase().replace(/_/g, " ");
  return legible.charAt(0).toUpperCase() + legible.slice(1);
}

export const COLOR_ESTADO: Record<EstadoPedido, "warning" | "primary" | "success" | "danger" | "default"> = {
  EN_REVISION: "warning",
  PENDIENTE: "primary",
  FACTURADO: "success",
  RECHAZADO: "danger",
  CANCELADO: "default",
};

/** Fecha y hora en hora Argentina ("15/12/2026 14:30"); "—" si falta o es inválida. */
export function formatearFechaHora(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "—";
  const zona = "America/Argentina/Buenos_Aires";
  const dia = fecha.toLocaleDateString("es-AR", {
    timeZone: zona,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const hora = fecha.toLocaleTimeString("es-AR", {
    timeZone: zona,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${dia} ${hora}`;
}

/**
 * Día y mes en hora Argentina ("05/12") para las reservas; "—" si falta o es inválida. El
 * servidor corre en UTC: acá siempre se convierte (AGENTS.md, fechas).
 */
export function formatearDiaMes(valor: string | Date | null | undefined): string {
  if (!valor) return "—";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "—";
  // es-AR sin año da "5/12"; en-GB siempre da dos dígitos ("05/12")
  return fecha.toLocaleDateString("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
  });
}

/**
 * Texto corto de la entrega para la columna de la bandeja: "viernes 11/12" (sin el prefijo
 * "Entrega estimada: "), "Para retirar desde el martes 15/12" o "viernes 11/12 (aproximada)".
 * "—" si el pedido no tiene fecha (el proveedor no cargó zonas).
 */
export function textoEntregaCorto(entrega: EntregaPedido | null | undefined): string {
  const texto = entrega?.texto?.trim();
  if (!texto) return "—";
  return texto.replace(/^Entrega estimada:\s*/, "");
}

/** Cantidad sin ceros de más ("3", "2,5"). */
export function formatearCantidad(n: number): string {
  return String(parseFloat(n.toFixed(2))).replace(".", ",");
}
