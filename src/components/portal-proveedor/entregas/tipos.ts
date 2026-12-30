/**
 * Tipos, textos y cuentas de las pantallas de entregas del proveedor (SPEC-PROV-008, T11,
 * §5.2 y §5.4). Reflejan lo que devuelven `/api/portal-proveedor/entregas/*`. Funciones puras,
 * seguras para el navegador.
 */
import { formatearPesos } from "@/lib/pedidos/numero";
import { milesimas, textoCantidad } from "@/lib/stock/cantidad";

export type EstadoCarga = "ARMADO" | "EN_CURSO" | "CERRADO";
export type ResultadoParada = "PENDIENTE" | "ENTREGADO" | "ENTREGADO_PARCIAL" | "NO_ENTREGADO";
export type CondicionPago = "CTA_CTE" | "CONTRA_ENTREGA" | "ANTICIPADO";
export type MotivoDiferencia = "FALTANTE" | "ROTURA" | "VENCIDO" | "RECHAZO" | "ERROR_PEDIDO" | "OTRO";
export type MotivoNoEntrega = "CERRADO" | "NO_ATENDIO" | "RECHAZO_TOTAL" | "SIN_TIEMPO" | "OTRO";
export type OrdenHoja = "rubro" | "ubicacion";
export type EstadoVisibleFiscal =
  | "Sí"
  | "No"
  | "Pendiente"
  | "Procesando"
  | "Rechazada"
  | "Por verificar"
  | "Inconsistente"
  | "No aplica";

/** Tipos de pago del cobro de una entrega (`TIPO_PAGO`). El cheque va como medio y monto, igual que en Cuentas corrientes. */
export const TIPO_PAGO_EFECTIVO = 1;
export const TIPO_PAGO_CHEQUE = 3;
export const TIPO_PAGO_TRANSFERENCIA = 5;

/** Fila de "Para entregar" y "Para retirar" (`GET /entregas`). */
export interface FilaParaEntregar {
  pedidoId: number;
  numero: string;
  numeroPedido: number;
  estado: "FACTURADO" | "NO_ENTREGADO";
  formaEntrega: "REPARTO" | "RETIRO";
  /** "AAAA-MM-DD" */
  fechaEstimada: string | null;
  zona: { id: number; nombre: string } | null;
  localidad: { id: number; nombre: string } | null;
  cliente: { id: number; nombre: string };
  direccion: string | null;
  bultos: number;
  condicionPago: CondicionPago;
  montoACobrar: number;
  comprobante: { id: number; numero: string; tipo: string } | null;
  /** Renglones facturados (para un parcial en el local). */
  renglones: RenglonParada[];
}

/** Fila para `GenericCrud` (pide `Id`). */
export type FilaParaEntregarRow = FilaParaEntregar & { Id: number };

/** Fila del listado de cargas (`GET /entregas/cargas`). */
export interface FilaCarga {
  id: number;
  numero: number;
  fecha: string | null;
  estado: EstadoCarga;
  deposito: { id: number; nombre: string };
  zona: { id: number; nombre: string } | null;
  vehiculo: string | null;
  chofer: string | null;
  paradas: number;
  pendientes: number;
  fechaSalida: string | null;
  fechaCierre: string | null;
}

export type FilaCargaRow = FilaCarga & { Id: number };

export interface RenglonParada {
  detalleId: number;
  articuloId: number;
  descripcion: string;
  unidad: string;
  cantidadFacturada: number;
}

/** Lo que contó la tienda de un renglón (SPEC-PROV-009, D22), en las mismas unidades que lo facturado. */
export interface RenglonRecibidoTienda {
  detalleId: number;
  cantidadRecibida: number;
  /** Por qué recibió menos, si lo dijo. */
  motivo: MotivoDiferencia | null;
}

/** Lo que confirmó la tienda al recibir el pedido de la parada. Ausente si todavía no confirmó. */
export interface RecepcionTiendaParada {
  /** Cuándo confirmó (ISO). */
  fecha: string | null;
  renglones: RenglonRecibidoTienda[];
}

export interface ParadaHoja {
  paradaId: number;
  orden: number;
  pedido: { id: number; numero: string; numeroPedido: number };
  cliente: { id: number; nombre: string };
  direccion: string | null;
  localidad: string | null;
  telefono: string | null;
  comprobante: { id: number; numero: string; tipo: string } | null;
  bultos: number;
  renglones: RenglonParada[];
  condicionPago: CondicionPago;
  montoACobrar: number;
  notas: string | null;
  resultado: ResultadoParada;
  /** Lo que confirmó la tienda (SPEC-PROV-009, D22); ausente si no confirmó la recepción. */
  recepcionTienda?: RecepcionTiendaParada;
}

export interface ArticuloHoja {
  articuloId: number;
  codigo: number;
  descripcion: string;
  rubro: string | null;
  ubicacion: string | null;
  unidad: string;
  cantidad: number;
}

/** Detalle de una carga (`GET /entregas/cargas?Id=`). */
export interface DatosHoja {
  carga: {
    id: number;
    numero: number;
    fecha: string | null;
    estado: EstadoCarga;
    deposito: { id: number; nombre: string };
    zona: { id: number; nombre: string } | null;
    vehiculo: string | null;
    chofer: string | null;
    /** El repartidor elegido (SPEC-CALLE-003); no viene si es un nombre de afuera. */
    choferEmpleadoId?: number;
    observaciones: string | null;
    fechaSalida: string | null;
    fechaCierre: string | null;
  };
  totalPorArticulo: ArticuloHoja[];
  paradas: ParadaHoja[];
}

/** Lo que se carga en un renglón de un entregado parcial. */
export interface RenglonEnviado {
  detalleId: number;
  cantidadEntregada: number;
  motivo?: MotivoDiferencia;
}

export interface FormaPagoEnviada {
  tipoPago: number;
  monto: number;
}

export interface CobroEnviado {
  monto: number;
  formasPago: FormaPagoEnviada[];
}

/** Cuerpo de `PATCH /entregas/paradas` (marcar). */
export interface CuerpoMarcarParada {
  paradaId: number;
  resultado: "ENTREGADO" | "ENTREGADO_PARCIAL" | "NO_ENTREGADO";
  renglones?: RenglonEnviado[];
  motivoNoEntrega?: MotivoNoEntrega;
  detalle?: string;
  cobro?: CobroEnviado;
}

/** Cuerpo de `POST /entregas/local`. */
export interface CuerpoEntregaLocal {
  pedidoId: number;
  resultado: "ENTREGADO" | "ENTREGADO_PARCIAL";
  renglones?: RenglonEnviado[];
  cobro?: CobroEnviado;
  retiroNombre?: string;
}

/** Bloque `fiscal` de la NC emitida (`RespuestaFiscal`). */
export interface FiscalNotaCredito {
  estadoVisible: EstadoVisibleFiscal;
  mensaje: string;
  cae?: string;
}

/** Respuesta de marcar una parada o de entregar en el local. */
export interface ResultadoEntrega {
  paradaId: number | null;
  pedidoId: number;
  estadoPedido: string;
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    enviarAArca: boolean;
    fiscal?: FiscalNotaCredito;
  } | null;
  cobro: { aplicadoId: number | null; aplicado: number; excedenteId: number | null; excedente: number } | null;
  pendientes: { id: number; tipo: "NC_POR_EMITIR" | "COBRO_POR_REGISTRAR" | string; esperaArca: boolean }[];
  bajas: number;
  cargaCerrada: boolean;
}

/** Armar una carga (`POST /entregas/cargas`). */
export interface CuerpoArmarCarga {
  pedidoIds: number[];
  fecha: string;
  zonaRepartoId?: number;
  vehiculo?: string;
  /** Un repartidor o un nombre de afuera, no los dos (SPEC-CALLE-003 PQ6). */
  choferEmpleadoId?: number;
  chofer?: string;
  observaciones?: string;
}

export interface ResultadoArmarCarga {
  id: number;
  numero: number;
  pedidosConFechaNueva: number[];
}

export type CuerpoModificarCarga =
  | { id: number; accion: "AGREGAR"; pedidoIds: number[] }
  | { id: number; accion: "QUITAR"; pedidoId: number }
  | { id: number; accion: "ORDENAR"; ordenIds: number[] }
  | { id: number; accion: "SALIR" }
  | { id: number; accion: "CHOFER"; choferEmpleadoId?: number; chofer?: string };

/* ------------------------------ Textos ------------------------------ */

export const TEXTO_CONDICION_PAGO: Record<CondicionPago, string> = {
  CTA_CTE: "Cuenta corriente",
  CONTRA_ENTREGA: "Contra entrega",
  ANTICIPADO: "Pago anticipado",
};

export const TEXTO_ESTADO_CARGA: Record<EstadoCarga, string> = {
  ARMADO: "Armada",
  EN_CURSO: "En curso",
  CERRADO: "Cerrada",
};

export const COLOR_ESTADO_CARGA: Record<EstadoCarga, "warning" | "primary" | "success"> = {
  ARMADO: "warning",
  EN_CURSO: "primary",
  CERRADO: "success",
};

export const TEXTO_RESULTADO: Record<ResultadoParada, string> = {
  PENDIENTE: "Pendiente",
  ENTREGADO: "Entregado",
  ENTREGADO_PARCIAL: "Entregado parcial",
  NO_ENTREGADO: "No entregado",
};

export const COLOR_RESULTADO: Record<ResultadoParada, "default" | "success" | "warning" | "danger"> = {
  PENDIENTE: "default",
  ENTREGADO: "success",
  ENTREGADO_PARCIAL: "warning",
  NO_ENTREGADO: "danger",
};

export const TEXTO_MOTIVO_DIFERENCIA: Record<MotivoDiferencia, string> = {
  FALTANTE: "Faltante",
  ROTURA: "Rotura",
  VENCIDO: "Vencido",
  RECHAZO: "Lo rechazó el cliente",
  ERROR_PEDIDO: "Error en el pedido",
  OTRO: "Otro motivo",
};

export const TEXTO_MOTIVO_NO_ENTREGA: Record<MotivoNoEntrega, string> = {
  CERRADO: "Estaba cerrado",
  NO_ATENDIO: "No atendió",
  RECHAZO_TOTAL: "Rechazó todo el pedido",
  SIN_TIEMPO: "No hubo tiempo",
  OTRO: "Otro motivo",
};

export const MOTIVOS_DIFERENCIA = Object.keys(TEXTO_MOTIVO_DIFERENCIA) as MotivoDiferencia[];
export const MOTIVOS_NO_ENTREGA = Object.keys(TEXTO_MOTIVO_NO_ENTREGA) as MotivoNoEntrega[];

/** Cuántos días trae cada parte de un "AAAA-MM-DD". */
const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-12-15" → "15/12/2026" (sin pasar por `Date`: no hay corrimiento de zona). */
export function formatearDia(fecha: string | null | undefined): string {
  const m = fecha ? FECHA_ISO.exec(fecha) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/** Hoy en hora Argentina, "AAAA-MM-DD". */
export function hoyArgentinaTexto(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
  return partes;
}

/** Texto de "cuánto cobrar" de una parada o un pedido: "Cobrar $124.630", "Pago anticipado" o "Nada para cobrar". */
export function textoCobrar(p: { condicionPago: CondicionPago; montoACobrar: number }): string {
  if (p.condicionPago === "ANTICIPADO") return "Pago anticipado";
  if (p.montoACobrar > 0) return `Cobrar ${formatearPesos(p.montoACobrar)}`;
  return "Nada para cobrar";
}

/** Centavos enteros de un monto, para comparar sin errores de coma flotante. */
export const aCentavos = (monto: number) => Math.round(Number(monto) * 100);

/**
 * Aviso de cobro mayor (R4): si se cobra más de lo que debe la factura, lo que sobra va a la cuenta
 * corriente. "La factura debe $124.630: los $5.370 restantes van a cuenta". `null` si no sobra nada.
 */
export function avisoCobroMayor(debe: number, cobrado: number, queDebe = "La factura debe"): string | null {
  const sobra = aCentavos(cobrado) - aCentavos(debe);
  if (debe <= 0 || sobra <= 0) return null;
  return `${queDebe} ${formatearPesos(debe)}: los ${formatearPesos(sobra / 100)} restantes van a cuenta`;
}

/** Texto de lo que pasó con el cobro, con lo que quedó a cuenta si hubo excedente. */
export function textoCobroRegistrado(cobro: NonNullable<ResultadoEntrega["cobro"]>): string {
  const partes: string[] = [];
  if (cobro.aplicado > 0) partes.push(`${formatearPesos(cobro.aplicado)} aplicados a la factura`);
  if (cobro.excedente > 0) partes.push(`${formatearPesos(cobro.excedente)} a cuenta`);
  return partes.length > 0 ? `Cobro registrado: ${partes.join(" y ")}.` : "Cobro registrado.";
}

/** Una frase por cada pendiente para la caja ("La NC quedó pendiente para la caja"). */
export function textosPendientes(pendientes: ResultadoEntrega["pendientes"]): string[] {
  return pendientes.map((p) => {
    if (p.tipo === "NC_POR_EMITIR") {
      return p.esperaArca
        ? "La NC quedó pendiente para la caja: la factura todavía no tiene CAE, se emite cuando ARCA la autorice."
        : "La NC quedó pendiente para la caja.";
    }
    if (p.tipo === "COBRO_POR_REGISTRAR") return "El cobro quedó pendiente para la caja.";
    return "Quedó algo pendiente para la caja.";
  });
}

/** Lo que contó la tienda de un renglón; `null` si no contó ese renglón (o no confirmó). */
export function recibidoPorLaTienda(
  recepcion: RecepcionTiendaParada | null | undefined,
  detalleId: number,
): RenglonRecibidoTienda | null {
  return recepcion?.renglones.find((r) => r.detalleId === detalleId) ?? null;
}

/** ¿La tienda contó menos de lo facturado en este renglón? */
export function recibioMenos(recepcion: RecepcionTiendaParada | null | undefined, r: RenglonParada): boolean {
  const contado = recibidoPorLaTienda(recepcion, r.detalleId);
  return contado !== null && milesimas(contado.cantidadRecibida) < milesimas(r.cantidadFacturada);
}

/** ¿La tienda contó menos de lo facturado en algún renglón? */
export function hayMenosQueLoFacturado(
  recepcion: RecepcionTiendaParada | null | undefined,
  renglones: RenglonParada[],
): boolean {
  return renglones.some((r) => recibioMenos(recepcion, r));
}

/** "La tienda confirmó 4 de 5" para un renglón: lo que contó frente a lo facturado; `null` si no lo contó. */
export function textoTiendaConfirmoRenglon(
  recepcion: RecepcionTiendaParada | null | undefined,
  r: RenglonParada,
): string | null {
  const contado = recibidoPorLaTienda(recepcion, r.detalleId);
  return contado ? `La tienda confirmó ${textoCantidad(contado.cantidadRecibida)} de ${textoCantidad(r.cantidadFacturada)}` : null;
}

/**
 * Resumen de lo que confirmó la tienda en toda la parada: "La tienda confirmó 4 de 5" (suma de lo que
 * contó frente a lo facturado de esos renglones) o "La tienda confirmó la recepción" si no cargó
 * cantidades. `null` si todavía no confirmó.
 */
export function textoTiendaConfirmo(
  recepcion: RecepcionTiendaParada | null | undefined,
  renglones: RenglonParada[],
): string | null {
  if (!recepcion) return null;
  const contados = renglones.filter((r) => recibidoPorLaTienda(recepcion, r.detalleId) !== null);
  if (contados.length === 0) return "La tienda confirmó la recepción";
  const recibido = contados.reduce((s, r) => s + milesimas(recibidoPorLaTienda(recepcion, r.detalleId)!.cantidadRecibida), 0);
  const facturado = contados.reduce((s, r) => s + milesimas(r.cantidadFacturada), 0);
  return `La tienda confirmó ${textoCantidad(recibido / 1000)} de ${textoCantidad(facturado / 1000)}`;
}

/** Texto de por qué "No entregado" no se ofrece cuando la tienda ya confirmó la recepción (D17). */
export const TEXTO_NO_ENTREGADO_CON_RECEPCION =
  "La tienda ya confirmó la recepción: no se puede marcar como no entregado.";

/** Pasa un texto con coma o punto a número; `null` si no es un número. */
export function aNumero(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Mueve un elemento de la lista una posición (`-1` sube, `+1` baja). Devuelve una lista nueva. */
export function moverEn<T>(lista: T[], indice: number, delta: -1 | 1): T[] {
  const destino = indice + delta;
  if (indice < 0 || indice >= lista.length || destino < 0 || destino >= lista.length) return lista;
  const copia = [...lista];
  [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
  return copia;
}

/** Lo cobrado en una parada, para los totales de "Cerrar carga". */
export interface CobroDeParada {
  paradaId: number;
  formasPago: FormaPagoEnviada[];
}

export interface TotalesPorMedio {
  efectivo: number;
  transferencia: number;
  cheque: number;
  /** Cuántos cobros con cheque hubo ("1 cheque"). */
  cantidadCheques: number;
}

/** Suma lo cobrado por medio (D11): "Efectivo a rendir", "Transferencias" y "Cheques". */
export function totalesPorMedio(cobros: CobroDeParada[]): TotalesPorMedio {
  let efectivo = 0;
  let transferencia = 0;
  let cheque = 0;
  let cantidadCheques = 0;
  for (const c of cobros) {
    for (const f of c.formasPago) {
      if (f.tipoPago === TIPO_PAGO_EFECTIVO) efectivo += aCentavos(f.monto);
      else if (f.tipoPago === TIPO_PAGO_TRANSFERENCIA) transferencia += aCentavos(f.monto);
      else if (f.tipoPago === TIPO_PAGO_CHEQUE) {
        cheque += aCentavos(f.monto);
        cantidadCheques += 1;
      }
    }
  }
  return { efectivo: efectivo / 100, transferencia: transferencia / 100, cheque: cheque / 100, cantidadCheques };
}

/** Plural simple: `plural(2, "pedido", "pedidos")` → "2 pedidos". */
export function plural(n: number, singular: string, pluralTexto: string): string {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}
