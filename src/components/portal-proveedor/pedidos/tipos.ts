/**
 * Tipos y textos de la pantalla de pedidos del proveedor (SPEC-PROV-005, T11, §5.2 y §5.4).
 * Reflejan lo que devuelve `/api/portal-proveedor/pedidos`. Funciones puras, seguras
 * para el navegador.
 */
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import type { PagoFactura } from "@/lib/pedidos/estadoPago";
import { milesimas, textoCantidad } from "@/lib/stock/cantidad";

export type EstadoPedido =
  | "EN_REVISION"
  | "PENDIENTE"
  | "FACTURADO"
  | "RECHAZADO"
  | "CANCELADO"
  | "EN_REPARTO"
  | "ENTREGADO"
  | "ENTREGADO_PARCIAL"
  | "NO_ENTREGADO"
  | "ANULADO";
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

/** Estado de la diferencia que informó la tienda al recibir (SPEC-PROV-009, D10, D11). */
export type EstadoDiferencia = "INFORMADA" | "ACEPTADA" | "RECHAZADA";

/** Motivo con el que la tienda informa que recibió menos (SPEC-PROV-009, D10). */
export type MotivoRecepcion = "FALTANTE" | "ROTURA" | "VENCIDO" | "ERROR_PEDIDO" | "OTRO";

/** Fila de la bandeja (`GET /api/portal-proveedor/pedidos`). */
export interface PedidoFila {
  id: number;
  numero: number;
  numeroTexto: string;
  cliente: { id: number; nombre: string };
  /** `null` si el cliente no usa PuntoX. */
  tienda: { id: number; nombre: string } | null;
  origen: OrigenPedido;
  /** Quién lo tomó, solo en los de la calle (SPEC-CALLE-002). */
  preventista?: string;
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
  /** Diferencia informada por la tienda (SPEC-PROV-009); `null` o ausente si no hay. */
  estadoDiferencia?: EstadoDiferencia | null;
  /** Ya lo entregó un preventista en el momento (SPEC-CALLE-002); ausente en el resto. */
  entregadoEnCalle?: true;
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
  /** Lo que se entregó (SPEC-PROV-008); `null` si todavía no se entregó. */
  cantidadEntregada?: number | null;
  /** Lo que contó la tienda al recibir (SPEC-PROV-009); `null` si no confirmó. */
  cantidadRecibida?: number | null;
  motivoRecepcion?: MotivoRecepcion | null;
  comentarioRecepcion?: string | null;
}

/** Lo que guardó la tienda al confirmar la recepción (SPEC-PROV-009, D14). */
export interface RecepcionPedido {
  confirmada: boolean;
  /** Cuándo confirmó (ISO); `null` si no confirmó. */
  fecha: string | null;
  estadoDiferencia: EstadoDiferencia | null;
  /** Por qué rechazó el proveedor la diferencia. */
  comentarioRechazo: string | null;
  /** La NC con la que se aceptó; `null` si no hubo o está por emitir. */
  notaCreditoDiferenciaId: number | null;
  /** Número de esa NC ("0003-00000890"); `null` si no hay o está por emitir. */
  notaCreditoDiferenciaNumero?: string | null;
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
  /** Estado de pago de la factura (SPEC-PROV-008, D10); `null` o ausente si el servidor no lo calcula. */
  pago?: PagoFactura | null;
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
  /** Quién la marcó desde el teléfono y la foto o firma (SPEC-CALLE-003); solo en esos pedidos. */
  entregaEnLaCalle?: { por: string | null; fecha: string | null; foto: string | null };
  /** Lo que entregó y cobró un preventista en la visita (SPEC-CALLE-002 D9); solo en esos pedidos. */
  entregadoEnElMomento?: {
    por: string | null;
    fecha: string | null;
    /** La factura ya está y falta llevársela al cliente. */
    papelesPendientes: boolean;
    remito: { id: number; numero: number; total: number } | null;
    cobros: { id: number; numero: number; total: number; rendido: boolean }[];
  };
  venta: VentaDelPedido | null;
  /** Texto listo para WhatsApp; solo en un pedido facturado cuya factura no está pendiente. */
  textoAviso: string | null;
  /** Recepción de la tienda (SPEC-PROV-009); ausente si la API no la manda. */
  recepcion?: RecepcionPedido;
  renglones: RenglonPedido[];
  lineaDeTiempo: EventoPedido[];
}

/** Respuesta de `ACEPTAR_DIFERENCIA` (SPEC-PROV-009, D11). */
export interface ResultadoAceptarDiferencia {
  pedidoId: number;
  estadoDiferencia: "ACEPTADA";
  /** La NC o la devolución emitida; `null` si quedó por emitir en la caja. */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    enviarAArca: boolean;
    fiscal?: FiscalNotaCreditoPedido;
  } | null;
  /** Lo que quedó esperando a la caja del depósito o a ARCA. */
  pendiente: { id: number; esperaArca: boolean } | null;
  /** Bajas registradas porque la mercadería no volvió al depósito. */
  bajas: number;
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

/** "Preventista: Juan" o el origen solo. */
export const textoOrigen = (p: { origen: OrigenPedido; preventista?: string }) =>
  p.preventista ? `${TEXTO_ORIGEN[p.origen]}: ${p.preventista}` : TEXTO_ORIGEN[p.origen];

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
  // SPEC-CALLE-002 (preventista en la calle)
  AGREGAR: "Se agregaron artículos",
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
  // SPEC-PROV-008 (entregas)
  ENVIAR_A_ENTREGAS: "Enviado a entregas desde una venta",
  ARMAR_CARGA: "Salió en una carga de reparto",
  QUITAR_DE_CARGA: "Se quitó de la carga",
  ENTREGAR_EN_LOCAL: "Entregado en el local",
  // SPEC-CALLE-002 (entrega en el momento)
  ENTREGADO_EN_CALLE: "Entregado en el momento por el preventista",
  // SPEC-CALLE-004
  AUTOVENTA: "Vendido y entregado desde el vehículo",
  DESHACER_ENTREGA: "Se corrigió el resultado de la entrega",
  NC_POR_EMITIR: "Nota de crédito por emitir",
  NC_EMITIDA: "Nota de crédito emitida",
  // SPEC-PROV-009 (recepción de la tienda)
  RECEPCION_CONFIRMADA: "Recepción confirmada por la tienda",
  DIFERENCIA_INFORMADA: "Diferencia informada por la tienda",
  ACEPTAR_DIFERENCIA: "Diferencia aceptada con NC",
  RECHAZAR_DIFERENCIA: "Diferencia rechazada",
};

/** "ARMAR_CARGA" → "Armar carga" para las acciones sin texto propio. */
export function textoAccion(accion: string, lado?: AutorPedido["lado"]): string {
  // Lo envía la tienda o, en la calle, el preventista
  if (accion === "ENVIAR" && lado === "PROVEEDOR") return "Pedido tomado por el preventista";
  const conocido = TEXTO_ACCION[accion];
  if (conocido) return conocido;
  const legible = accion.toLowerCase().replace(/_/g, " ");
  return legible.charAt(0).toUpperCase() + legible.slice(1);
}

export const TEXTO_MOTIVO_RECEPCION: Record<MotivoRecepcion, string> = {
  FALTANTE: "Faltante",
  ROTURA: "Rotura",
  VENCIDO: "Vencido",
  ERROR_PEDIDO: "Error en el pedido",
  OTRO: "Otro motivo",
};

/**
 * ¿El pedido puede tener la recepción de la tienda? Solo uno de una tienda con PuntoX que ya salió
 * o llegó: en reparto, entregado o entregado parcial (SPEC-PROV-009, D22).
 */
export function tieneRecepcionDeLaTienda(pedido: Pick<PedidoDetalle, "tienda" | "estado">): boolean {
  return (
    pedido.tienda !== null &&
    (pedido.estado === "EN_REPARTO" || pedido.estado === "ENTREGADO" || pedido.estado === "ENTREGADO_PARCIAL")
  );
}

/** Renglones en los que la tienda contó menos de lo entregado (lo facturado, si no hay entrega registrada). */
export function renglonesConDiferencia(renglones: RenglonPedido[]): RenglonPedido[] {
  return renglones.filter((r) => {
    if (r.cantidadRecibida === null || r.cantidadRecibida === undefined) return false;
    const entregada = r.cantidadEntregada ?? r.cantidadFacturada;
    return milesimas(r.cantidadRecibida) < milesimas(entregada);
  });
}

export const COLOR_ESTADO: Record<EstadoPedido, "warning" | "primary" | "success" | "danger" | "default"> = {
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

/** Estados desde los que se puede anular el pedido (SPEC-PROV-008, D7). */
export function sePuedeAnularPedido(estado: EstadoPedido): boolean {
  return estado === "FACTURADO" || estado === "NO_ENTREGADO";
}

/** "Entregar en el local" (PROV-008, D18): facturado o no entregado, aunque sea con reparto. */
export function sePuedeEntregarEnLocal(estado: EstadoPedido): boolean {
  return estado === "FACTURADO" || estado === "NO_ENTREGADO";
}

/** Estados con factura: el detalle muestra la factura y lo pedido frente a lo facturado. */
export const ESTADOS_CON_FACTURA: readonly EstadoPedido[] = [
  "FACTURADO",
  "EN_REPARTO",
  "ENTREGADO",
  "ENTREGADO_PARCIAL",
  "NO_ENTREGADO",
  "ANULADO",
];

/** Bloque `fiscal` de la NC (`RespuestaFiscal`): lo que dijo ARCA. */
export interface FiscalNotaCreditoPedido {
  estadoVisible?: EstadoVisibleFiscal;
  mensaje?: string;
  cae?: string;
}

/** Respuesta de `PATCH ... { accion: "ANULAR" }` (SPEC-PROV-008, D7). */
export interface ResultadoAnularPedido {
  pedidoId: number;
  estadoPedido: EstadoPedido;
  /** La NC o la devolución por el total; `null` si quedó pendiente para la caja. */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    enviarAArca: boolean;
    fiscal?: FiscalNotaCreditoPedido;
  } | null;
  /** Lo que quedó esperando a la caja del depósito (D15). */
  pendiente: { id: number; esperaArca: boolean } | null;
}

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

/** Cantidad sin ceros de más, hasta 3 decimales ("3", "2,5", "0,355"). */
export function formatearCantidad(n: number): string {
  return textoCantidad(n);
}
