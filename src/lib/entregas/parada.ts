/**
 * Paradas de la carga y entrega en el local (SPEC-PROV-008, PD6 y PD7).
 *
 * - `marcarParada()`: entregado, entregado parcial o no entregado de una parada (D5 a D8).
 * - `corregirParada()`: deshace el resultado de una parada sin consecuencias (D21, T13b).
 * - `entregarEnLocal()`: lo que el cliente pasa a buscar, sin carga ni parada (D18, R12).
 * - `recepcionDeLaTienda()`: lo que confirmó la tienda (D17/D19, SPEC-PROV-009 D22).
 *
 * Una parada, una transacción (R1): resultado, NC o devolución, baja, cobro, vencimiento,
 * estado del pedido y evento se confirman juntos o no queda nada. El estado del pedido lo
 * cambia solo `transicionarPedido()` (R2). Todo filtra por el comercio de la sesión (R8).
 *
 * Caja (D15, R6): la NC y el cobro van en la caja abierta del depósito del pedido que el
 * usuario puede usar. Sin ella —o con la factura sin CAE— quedan como `PendienteCaja`,
 * nunca en otra caja. ARCA va después del commit, en quien llama: acá solo se avisa si la NC
 * emitida hay que enviarla (`notaCredito.enviarAArca`).
 */
import type {
  CondicionPagoPedido,
  EstadoPedidoB2B,
  MotivoDiferencia,
  MotivoDiferenciaRecepcion,
  MotivoNoEntrega,
  Prisma,
  TipoPendienteCaja,
} from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import {
  acreditarComprobante,
  type ComprobanteAcreditado,
} from "@/lib/comprobantes/acreditar";
import { calcularNotaCredito, type PedidoNotaCredito } from "@/lib/comprobantes/notaCredito";
import { SELECT_LINEA, aLineaFactura } from "@/lib/comprobantes/notaCredito.db";
import { ESTADO_FACTURA, SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { ESTADO_FACTURA_ELECTRONICA } from "@/lib/constants/afip";
import {
  estadoCuentaCorriente,
  fijarVencimientoPago,
  hoyArgentina,
  leerMovimientosCtaCte,
} from "@/lib/cuentaCorriente";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass, createError } from "@/lib/errors/types";
import { validarLineasDePago } from "@/lib/pagos/lineas";
import {
  buscarTransicion,
  registrarEventoPedido,
  textoEstado,
  transicionarPedido,
} from "@/lib/pedidos/estado";
import { formatearNumeroPedido, formatearPesos } from "@/lib/pedidos/numero";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { registrarPagoCuentaCorriente } from "@/lib/services/comprobantes";
import { bloquearContador, getNextNumeroComprobante } from "@/lib/services/contadores";
import {
  MOTIVO_BAJA_ROTURA_REPARTO,
  MOTIVO_BAJA_VENCIDO_REPARTO,
  registrarBaja,
} from "@/lib/stock/bajas";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { fechaArgentina, fechaStringADb } from "@/lib/utils/rangoFechas";
import { cerrarCargaSiCorresponde } from "./carga";

type Tx = Prisma.TransactionClient;
type Id = bigint | number;

/** Margen para comparar cantidades con decimales. */
const TOLERANCIA = 0.0005;

/** Transacciones largas: el lock de caja espera hasta 5 s, más la NC, la baja y el cobro. */
export const OPCIONES_TX = { timeout: 30_000, maxWait: 10_000 } as const;

// ---------------------------------------------------------------------------
// Tipos de entrada y salida
// ---------------------------------------------------------------------------

/** Cuánto se entregó de un renglón de un parcial, con el motivo de la diferencia (D6). */
export interface RenglonEntrega {
  /** `DetallePedidoB2B.Id` */
  detalleId: Id;
  cantidadEntregada: number;
  /** Obligatorio si la cantidad es menor a la facturada. */
  motivo?: MotivoDiferencia | null;
}

/** Un medio del cobro: efectivo, transferencia o cheque (D8). */
export interface FormaPagoEntrega {
  tipoPago: number;
  monto: number;
  chequeId?: number;
}

/** Bloque "Cobro" del formulario (D8). */
export interface CobroEntrega {
  monto: number;
  formasPago: FormaPagoEntrega[];
}

/** Resultado que se puede marcar con cobro: la mercadería llegó, entera o en parte. */
export type ResultadoConEntrega = "ENTREGADO" | "ENTREGADO_PARCIAL";

export interface MarcarParadaParams {
  tenantId: Id;
  usuarioId: Id;
  paradaId: Id;
  resultado: ResultadoConEntrega | "NO_ENTREGADO";
  /** Solo en un parcial (D6). */
  renglones?: RenglonEntrega[];
  /** Solo en NO_ENTREGADO (D7). */
  motivoNoEntrega?: MotivoNoEntrega;
  detalle?: string | null;
  /** Solo en entregado o parcial, y no con `ANTICIPADO` (D8). */
  cobro?: CobroEntrega | null;
  /** Marcada por el repartidor desde su teléfono (SPEC-CALLE-003 D5). */
  calle?: ModoCalle;
}

/**
 * Lo que cambia al marcar desde la calle (SPEC-CALLE-003 D2, D3, PD5): nunca se usa una caja,
 * aunque la persona tenga una abierta. La NC queda por emitir y el cobro va a su rendición.
 */
export interface ModoCalle {
  /** Foto o firma ya subida. */
  comprobantePath: string | null;
  /** Emite el recibo a rendir (`calle/cobro.ts`). */
  cobrar: (
    tx: Prisma.TransactionClient,
    p: {
      pedidoId: bigint;
      clienteId: bigint;
      cobro: CobroEntrega;
      facturaId: bigint;
      ncPorEmitir: number;
    },
  ) => Promise<NonNullable<ResultadoEntrega["cobro"]>>;
}

export interface EntregarEnLocalParams {
  tenantId: Id;
  usuarioId: Id;
  pedidoId: Id;
  resultado: ResultadoConEntrega;
  renglones?: RenglonEntrega[];
  cobro?: CobroEntrega | null;
  /** Quién retiró (opcional, D18). */
  retiroNombre?: string | null;
}

export interface CorregirParadaParams {
  tenantId: Id;
  usuarioId: Id;
  paradaId: Id;
}

/** Lo que contó la tienda de un renglón (SPEC-PROV-009, D22). */
export interface RenglonRecepcionTienda {
  detalleId: bigint;
  /** En unidades del proveedor. */
  cantidadRecibida: number;
  /** Por qué recibió menos, si lo dijo (en reparto se guarda pero no es una diferencia). */
  motivo: MotivoDiferenciaRecepcion | null;
}

/** Lo que confirmó la tienda al recibir (spec 12, D17, D22). */
export interface RecepcionTienda {
  /** Cuándo confirmó la recepción. */
  fecha: Date | null;
  renglones: RenglonRecepcionTienda[];
}

/** Costuras para los tests (leer la recepción de la tienda). */
export interface DependenciasEntrega {
  recepcionDeLaTienda?: typeof recepcionDeLaTienda;
}

export interface ResultadoEntrega {
  paradaId: number | null;
  pedidoId: number;
  estadoPedido: EstadoPedidoB2B;
  /** La NC o la devolución emitida en esta parada, si la hubo. */
  notaCredito: {
    id: number;
    numero: number;
    total: number;
    esDevolucion: boolean;
    /** La ruta la envía a ARCA después del commit (no va dentro de la transacción). */
    enviarAArca: boolean;
  } | null;
  /** El cobro registrado en la caja del depósito, si lo hubo. */
  cobro: {
    /** Recibo aplicado a la factura (null si la factura no debía nada). */
    aplicadoId: number | null;
    aplicado: number;
    /** Segundo recibo, sin factura, por lo cobrado de más (R4). */
    excedenteId: number | null;
    excedente: number;
  } | null;
  /** Lo que quedó esperando a la caja del depósito (D15). */
  pendientes: { id: number; tipo: TipoPendienteCaja; esperaArca: boolean }[];
  /** Cantidad de bajas registradas por rotura o vencido (R11). */
  bajas: number;
  /** La carga se cerró sola con esta parada (D3). Siempre `false` en una entrega en el local. */
  cargaCerrada: boolean;
  /**
   * La tienda ya había confirmado la recepción y contó menos de lo entregado: la parada dejó la
   * diferencia `INFORMADA` y el evento `DIFERENCIA_INFORMADA` (SPEC-PROV-009 D22). Quien llama
   * avisa al proveedor en la campanita (D23, T10).
   */
  diferenciaInformada: boolean;
}

export interface ResultadoCorreccion {
  paradaId: number;
  pedidoId: number;
  estadoPedido: EstadoPedidoB2B;
}

// ---------------------------------------------------------------------------
// Recepción de la tienda (D17, D19)
// ---------------------------------------------------------------------------

/**
 * Lo que confirmó la tienda del pedido, o `null` si todavía no confirmó la recepción
 * (`RecepcionConfirmada = false`). Con recepción, la parada no se puede marcar "No entregado"
 * (D17) y la pantalla de la parada muestra y precarga lo que contó la tienda (D22). Solo lee los
 * campos de recepción del pedido compartido (R4): nunca toca el comercio de la tienda. Quien llama
 * ya filtró el pedido por el comercio de la sesión.
 */
export async function recepcionDeLaTienda(
  pedido: { Id: bigint },
  tx?: Tx,
): Promise<RecepcionTienda | null> {
  const db: Pick<Tx, "pedidoB2B"> = tx ?? prisma;
  const leido = await db.pedidoB2B.findFirst({
    where: { Id: pedido.Id },
    select: {
      RecepcionConfirmada: true,
      FechaRecepcion: true,
      Detalles: {
        orderBy: { Id: "asc" },
        select: { Id: true, CantidadRecibida: true, MotivoDiferenciaRecepcion: true },
      },
    },
  });
  if (!leido?.RecepcionConfirmada) return null;
  return {
    fecha: leido.FechaRecepcion,
    // Un renglón que la tienda no contó (por ejemplo, si marcó recibido sin cargar la compra) no suma
    renglones: leido.Detalles.filter((d) => d.CantidadRecibida !== null).map((d) => ({
      detalleId: d.Id,
      cantidadRecibida: Number(d.CantidadRecibida),
      motivo: d.MotivoDiferenciaRecepcion,
    })),
  };
}

// ---------------------------------------------------------------------------
// Textos (puros)
// ---------------------------------------------------------------------------

/** Motivo de un no entregado en una frase ("No entregado: cerrado"). */
const TEXTO_MOTIVO_NO_ENTREGA: Record<MotivoNoEntrega, string> = {
  CERRADO: "cerrado",
  NO_ATENDIO: "no atendió",
  RECHAZO_TOTAL: "rechazó el pedido",
  SIN_TIEMPO: "sin tiempo",
  OTRO: "otro motivo",
};

/** Plural simple de una unidad de venta ("Caja" → "cajas", "Unidad" → "unidades"). */
function pluralizar(unidad: string, cantidad: number): string {
  const u = unidad.trim().toLowerCase();
  if (cantidad === 1 || !u) return u;
  if (/[aeiou]$/.test(u)) return `${u}s`;
  if (/[dlrnz]$/.test(u)) return `${u}es`;
  return u;
}

/** Lo mínimo de un renglón para decir "2 cajas de Coca-Cola". */
type FilaConDiferencia = Pick<FilaEntrega, "diferencia" | "unidad" | "descripcion">;

/** "2 cajas de Coca-Cola" */
function cantidadYUnidad(fila: FilaConDiferencia): string {
  return `${fila.diferencia} ${pluralizar(fila.unidad, fila.diferencia)} de ${fila.descripcion}`;
}

/** "2 cajas de Coca-Cola, 1 unidad de Sprite y otros 2" (para los avisos, hasta 3 renglones). */
export function resumenDiferencias(filas: FilaConDiferencia[]): string {
  const textos = filas.filter((f) => f.diferencia > 0).map(cantidadYUnidad);
  if (textos.length <= 3) {
    return textos.length > 1 ? `${textos.slice(0, -1).join(", ")} y ${textos[textos.length - 1]}` : textos[0] ?? "";
  }
  return `${textos.slice(0, 3).join(", ")} y otros ${textos.length - 3}`;
}

// ---------------------------------------------------------------------------
// Cantidades por renglón (D5, D6, R3)
// ---------------------------------------------------------------------------

export interface FilaEntrega {
  detalleId: bigint;
  articuloId: bigint;
  descripcion: string;
  unidad: string;
  facturada: number;
  entregada: number;
  /** Facturado menos entregado (R3). */
  diferencia: number;
  motivo: MotivoDiferencia | null;
}

interface DetallePedido {
  Id: bigint;
  ArticuloId: bigint;
  DescripcionSnapshot: string;
  NombreUnidadVentaSnapshot: string;
  CantidadFacturada: unknown;
}

/**
 * Arma lo entregado de cada renglón. Un entregado lleva todo lo facturado; en un parcial, los
 * renglones que no vienen se entregaron completos y los que tienen diferencia necesitan motivo.
 * Un parcial sin diferencia no existe: sería un entregado.
 */
function calcularFilas(
  detalles: DetallePedido[],
  renglones: RenglonEntrega[] | undefined,
  resultado: ResultadoConEntrega,
): { filas: FilaEntrega[]; hayDiferencia: boolean } {
  if (resultado === "ENTREGADO" && renglones && renglones.length > 0) {
    throw createError.validation("Un entregado no lleva renglones: para una diferencia marcá un entregado parcial");
  }
  if (resultado === "ENTREGADO_PARCIAL" && (!renglones || renglones.length === 0)) {
    throw createError.validation("Un entregado parcial necesita los renglones con lo que se entregó");
  }

  const porDetalle = new Map<string, RenglonEntrega>();
  for (const r of renglones ?? []) {
    const clave = BigInt(r.detalleId).toString();
    if (porDetalle.has(clave)) throw createError.validation("Hay un renglón repetido");
    if (!detalles.some((d) => d.Id.toString() === clave)) {
      throw createError.validation("Un renglón no es de este pedido");
    }
    porDetalle.set(clave, r);
  }

  const filas: FilaEntrega[] = detalles.map((d) => {
    const facturada = Number(d.CantidadFacturada);
    const r = porDetalle.get(d.Id.toString());
    const entregada = r ? redondearCantidad(Number(r.cantidadEntregada)) : facturada;
    if (!Number.isFinite(entregada) || entregada < 0) {
      throw createError.validation(`La cantidad entregada de "${d.DescripcionSnapshot}" no es válida`);
    }
    if (entregada > facturada + TOLERANCIA) {
      throw createError.validation(
        `De "${d.DescripcionSnapshot}" no se puede entregar más de lo facturado (${facturada})`,
      );
    }
    const diferencia = redondearCantidad(Math.max(facturada - entregada, 0));
    if (diferencia > 0 && !r?.motivo) {
      throw createError.validation(`Falta el motivo de la diferencia de "${d.DescripcionSnapshot}"`);
    }
    return {
      detalleId: d.Id,
      articuloId: d.ArticuloId,
      descripcion: d.DescripcionSnapshot,
      unidad: d.NombreUnidadVentaSnapshot,
      facturada,
      entregada: diferencia > 0 ? entregada : facturada,
      diferencia,
      motivo: diferencia > 0 ? (r?.motivo ?? null) : null,
    };
  });

  const hayDiferencia = filas.some((f) => f.diferencia > 0);
  if (resultado === "ENTREGADO_PARCIAL" && !hayDiferencia) {
    throw createError.validation("Un entregado parcial necesita al menos un renglón con diferencia: marcalo como entregado");
  }
  return { filas, hayDiferencia };
}

// ---------------------------------------------------------------------------
// Cobro (D8, R4)
// ---------------------------------------------------------------------------

export const aCentavos = (monto: number) => Math.round(Number(monto) * 100);

const MEDIOS_DE_ENTREGA: readonly number[] = [
  TIPO_PAGO.EFECTIVO,
  TIPO_PAGO.TRANSFERENCIA,
  TIPO_PAGO.CHEQUE,
];

/** Controles del cobro antes de tocar nada: medios, importes y condición de pago. */
export function validarCobro(cobro: CobroEntrega, condicion: CondicionPagoPedido): void {
  if (condicion === "ANTICIPADO") {
    throw createError.validation("Este pedido es anticipado: ya está cobrado, no se registra otro cobro");
  }
  if (!Number.isFinite(cobro.monto) || aCentavos(cobro.monto) <= 0) {
    throw createError.validation("El monto del cobro tiene que ser mayor a 0");
  }
  if (!cobro.formasPago || cobro.formasPago.length === 0) {
    throw createError.validation("Indicá con qué medio se cobró");
  }
  let suma = 0;
  for (const fp of cobro.formasPago) {
    if (!MEDIOS_DE_ENTREGA.includes(fp.tipoPago)) {
      throw createError.validation("El cobro de una entrega es en efectivo, transferencia o cheque");
    }
    if (!Number.isFinite(fp.monto) || aCentavos(fp.monto) <= 0) {
      throw createError.validation("Cada medio de cobro tiene que ser mayor a 0");
    }
    suma += aCentavos(fp.monto);
  }
  if (Math.abs(suma - aCentavos(cobro.monto)) > 1) {
    throw createError.validation(
      `El total de los medios de cobro (${formatearPesos(suma / 100)}) no coincide con el monto (${formatearPesos(cobro.monto)})`,
    );
  }
}

/**
 * Parte los medios de cobro en dos recibos: los primeros `primeroCentavos` y el resto (R4).
 * Un cheque no se puede dividir entre los dos.
 */
export function repartirFormasPago(
  formas: FormaPagoEntrega[],
  primeroCentavos: number,
): [FormaPagoEntrega[], FormaPagoEntrega[]] {
  let resto = primeroCentavos;
  const primero: FormaPagoEntrega[] = [];
  const segundo: FormaPagoEntrega[] = [];
  for (const f of formas) {
    const centavos = aCentavos(f.monto);
    if (resto >= centavos) {
      primero.push(f);
      resto -= centavos;
    } else if (resto <= 0) {
      segundo.push(f);
    } else {
      if (f.chequeId) {
        throw createError.validation(
          "Un cheque no se puede dividir entre la factura y la cuenta: ajustá el monto o los medios",
        );
      }
      primero.push({ ...f, monto: resto / 100 });
      segundo.push({ ...f, monto: (centavos - resto) / 100 });
      resto = 0;
    }
  }
  return [primero, segundo];
}

// ---------------------------------------------------------------------------
// Caja del depósito (D15, R6)
// ---------------------------------------------------------------------------

export interface CajaDelDeposito {
  cajaId: bigint;
  empleadoId: bigint;
}

/**
 * La caja abierta del depósito en la que el usuario puede escribir, o `null` si no puede usar
 * una (sin caja abierta, caja de otro, sin permiso). Nunca cae a otra caja (CAJA-3). Los errores
 * que no son de permiso o de estado de la caja (por ejemplo, un lock vencido) se propagan.
 */
export async function cajaDelDeposito(
  tx: Tx,
  tenantId: bigint,
  usuarioId: bigint,
  sucursalId: bigint,
): Promise<CajaDelDeposito | null> {
  let cajaId: bigint;
  try {
    const { caja } = await exigirCajaParaEscritura(
      tx,
      { tenantId, usuarioId, sucursalId },
      { permisoDominio: SET_PERMISSIONS.VENTAS },
    );
    cajaId = caja.Id;
  } catch (error) {
    if (error instanceof AppErrorClass && (error.statusCode === 403 || error.statusCode === 409)) {
      return null;
    }
    throw error;
  }
  const usuario = await tx.usuario.findFirst({
    where: { Id: usuarioId, TenantId: tenantId, EstaEliminado: false },
    select: { EmpleadoId: true },
  });
  return usuario ? { cajaId, empleadoId: usuario.EmpleadoId } : null;
}

// ---------------------------------------------------------------------------
// Pedido
// ---------------------------------------------------------------------------

const SELECT_PEDIDO = {
  Id: true,
  NumeroPedido: true,
  Estado: true,
  DepositoId: true,
  CondicionPago: true,
  PersonaClienteId: true,
  ComprobanteVentaId: true,
  RepartoId: true,
  /** SPEC-PROV-009: la diferencia que informó la tienda (D10, D11). */
  EstadoDiferencia: true,
  PersonaCliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
  Detalles: {
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      ArticuloId: true,
      DescripcionSnapshot: true,
      NombreUnidadVentaSnapshot: true,
      CantidadFacturada: true,
      CantidadEntregada: true,
      CantidadRecibida: true,
      MotivoDiferenciaRecepcion: true,
    },
  },
} satisfies Prisma.PedidoB2BSelect;

export type PedidoEntrega = Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_PEDIDO }>;

/**
 * Bloquea la fila del pedido y lo lee con sus renglones: dos marcas o dos entregas del mismo
 * pedido a la vez se esperan (R9, R12) y la segunda ve el estado nuevo.
 */
export async function leerPedidoBloqueado(tx: Tx, tenantId: bigint, pedidoId: bigint): Promise<PedidoEntrega> {
  await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${pedidoId} AND "ProveedorTenantId" = ${tenantId} FOR UPDATE`;
  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: pedidoId, ProveedorTenantId: tenantId },
    select: SELECT_PEDIDO,
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  return pedido;
}

/** " a las 10:42", en hora Argentina. */
const aLas = (fecha: Date | null | undefined) =>
  fecha
    ? ` a las ${fecha.toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "America/Argentina/Buenos_Aires",
      })}`
    : "";

/** Nombre de quien marcó una parada, para "Ya estaba marcada por Juan". */
async function nombreDeUsuario(tx: Tx, tenantId: bigint, usuarioId: bigint | null): Promise<string> {
  if (usuarioId === null) return "otra persona";
  const usuario = await tx.usuario.findFirst({
    where: { Id: usuarioId, TenantId: tenantId },
    select: {
      Nombre: true,
      Persona_Empleado: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
    },
  });
  if (!usuario) return "otra persona";
  const persona = usuario.Persona_Empleado?.Persona;
  const completo = [persona?.Nombre, persona?.Apellido].filter(Boolean).join(" ").trim();
  return completo || usuario.Nombre;
}

// ---------------------------------------------------------------------------
// Entrega: lo que comparten la parada y el local (PD6, PD7)
// ---------------------------------------------------------------------------

interface ContextoEntrega {
  tenantId: bigint;
  usuarioId: bigint;
  pedido: PedidoEntrega;
  resultado: ResultadoConEntrega;
  renglones?: RenglonEntrega[];
  cobro?: CobroEntrega | null;
  /** Null si es una entrega en el local (sin parada). */
  paradaId: bigint | null;
  repartoId: bigint | null;
  enLocal: boolean;
  retiroNombre?: string | null;
  /** Lo que confirmó la tienda antes de esta entrega (D22); `null` si no confirmó o es en el local. */
  recepcion?: RecepcionTienda | null;
  arcaHabilitada: boolean;
  ahora: Date;
  calle?: ModoCalle;
}

/** Una sola lectura del comprobante de venta del pedido, con lo que piden los controles de NC. */
export async function leerOrigen(tx: Tx, tenantId: bigint, comprobanteId: bigint | null) {
  if (comprobanteId === null) {
    throw createError.conflict("El pedido no tiene comprobante de venta: no se puede acreditar la diferencia");
  }
  const origen = await tx.comprobante.findFirst({
    where: { Id: comprobanteId, TenantId: tenantId, EstaEliminado: false },
    select: {
      Id: true,
      TipoComprobante: true,
      SubTotal: true,
      Descuento: true,
      DescontoStock: true,
      Comprobante_Factura: { select: { Estado: true } },
      FacturaElectronica: { select: { Estado: true } },
      DetalleComprobante: { where: { EstaEliminado: false }, select: SELECT_LINEA },
    },
  });
  if (!origen) throw createError.notFound("Comprobante del pedido no encontrado");
  return origen;
}

export type OrigenPedido = Awaited<ReturnType<typeof leerOrigen>>;

export const TIPOS_FACTURA: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
];

/**
 * Pasa las diferencias del pedido (por artículo) a los renglones del comprobante de venta, con
 * los precios de ese comprobante. Si el artículo está en más de un renglón, empieza por el de
 * mayor precio, como el cálculo de la NC. Con `restantes` (si ya pudo haber otra NC), de esos
 * renglones usa solo lo que queda sin acreditar.
 */
export function itemsDeAcreditacion(
  filas: FilaEntrega[],
  origen: OrigenPedido,
  restantes?: PedidoNotaCredito[],
): PedidoNotaCredito[] {
  const disponible = restantes && new Map(restantes.map((i) => [i.detalleId, i.cantidad]));
  const porArticulo = new Map<string, number>();
  for (const f of filas) {
    if (f.diferencia <= 0) continue;
    const clave = f.articuloId.toString();
    porArticulo.set(clave, redondearCantidad((porArticulo.get(clave) ?? 0) + f.diferencia));
  }

  const items: PedidoNotaCredito[] = [];
  for (const [articuloId, cantidad] of porArticulo) {
    let resto = cantidad;
    const lineas = origen.DetalleComprobante.filter((l) => l.ArticuloId?.toString() === articuloId).sort(
      (a, b) => Number(b.Precio) - Number(a.Precio),
    );
    for (const linea of lineas) {
      if (resto <= TOLERANCIA) break;
      // Con un solo renglón no hay de dónde elegir: el tope lo controla el cálculo de la NC
      const tope =
        disponible && lineas.length > 1 ? (disponible.get(Number(linea.Id)) ?? 0) : Number(linea.Cantidad);
      const usar = Math.min(resto, tope);
      if (usar <= 0) continue;
      items.push({ detalleId: Number(linea.Id), cantidad: usar });
      resto = redondearCantidad(resto - usar);
    }
    if (resto > TOLERANCIA) {
      throw createError.conflict("El comprobante del pedido no tiene la mercadería que hay que acreditar");
    }
  }
  return items;
}

/** Total de la NC o la devolución que falta emitir por esos renglones. */
function totalPorAcreditar(
  origen: OrigenPedido,
  items: PedidoNotaCredito[],
  modo: "nota-credito" | "devolucion",
): number {
  const calculo = calcularNotaCredito(
    {
      subtotal: Number(origen.SubTotal),
      descuento: Number(origen.Descuento),
      lineas: origen.DetalleComprobante.map(aLineaFactura),
    },
    [],
    items,
    modo,
  );
  if (!calculo.ok) throw createError.validation(calculo.error);
  return calculo.total;
}

/** Lo que queda guardado de un renglón con diferencia en un pendiente "NC por emitir" (D15). */
function datosRenglones(filas: FilaEntrega[]) {
  return filas
    .filter((f) => f.diferencia > 0)
    .map((f) => ({
      detalleId: Number(f.detalleId),
      articuloId: Number(f.articuloId),
      descripcion: f.descripcion,
      cantidadFacturada: f.facturada,
      cantidadEntregada: f.entregada,
      cantidad: f.diferencia,
      motivo: f.motivo,
    }));
}

/** Registra las bajas de lo roto o vencido de la parada (R11). Devuelve cuántas hizo. */
async function registrarBajasDeRepartoRoto(tx: Tx, c: ContextoEntrega, filas: FilaEntrega[]): Promise<number> {
  let bajas = 0;
  for (const f of filas) {
    if (f.diferencia <= 0) continue;
    if (f.motivo !== "ROTURA" && f.motivo !== "VENCIDO") continue;
    await registrarBaja(tx, {
      tenantId: c.tenantId,
      sucursalId: c.pedido.DepositoId,
      articuloId: f.articuloId,
      cantidad: f.diferencia,
      motivo: f.motivo === "ROTURA" ? MOTIVO_BAJA_ROTURA_REPARTO : MOTIVO_BAJA_VENCIDO_REPARTO,
      usuarioId: c.usuarioId,
      observacion: formatearNumeroPedido(c.pedido.NumeroPedido),
    });
    bajas += 1;
  }
  return bajas;
}

/**
 * Lo que entregó el proveedor y la tienda contó de menos, por renglón (SPEC-PROV-009, D22).
 * Se compara con lo entregado final del renglón: un parcial ya descontó lo que cubre su NC, así que
 * la diferencia es solo lo que ninguna NC cubre. Un renglón que la tienda no contó no cuenta, y
 * contar de más no es una diferencia.
 */
export function diferenciasDeRecepcion(
  filas: FilaEntrega[],
  recepcion: RecepcionTienda | null | undefined,
): FilaEntrega[] {
  if (!recepcion) return [];
  const contado = new Map(recepcion.renglones.map((r) => [r.detalleId.toString(), r.cantidadRecibida]));
  const resultado: FilaEntrega[] = [];
  for (const f of filas) {
    const recibida = contado.get(f.detalleId.toString());
    if (recibida === undefined) continue;
    const diferencia = redondearCantidad(Math.max(f.entregada - recibida, 0));
    if (diferencia > TOLERANCIA) resultado.push({ ...f, diferencia });
  }
  return resultado;
}

/**
 * Hace todo lo de una entrega (entera o parcial) dentro de la transacción del llamador:
 * cantidades, NC o devolución con su baja, cobro, vencimiento del contra entrega, estado del
 * pedido y eventos. Ver PD6.
 */
async function aplicarEntrega(
  tx: Tx,
  c: ContextoEntrega,
): Promise<Omit<ResultadoEntrega, "paradaId" | "pedidoId" | "estadoPedido" | "cargaCerrada"> & {
  estadoNuevo: EstadoPedidoB2B;
}> {
  const { pedido, tenantId, usuarioId } = c;
  const numeroPedido = formatearNumeroPedido(pedido.NumeroPedido);
  const esParcial = c.resultado === "ENTREGADO_PARCIAL";

  // 1. Cantidades (controles antes de escribir)
  const { filas, hayDiferencia } = calcularFilas(pedido.Detalles, c.renglones, c.resultado);
  if (c.cobro) validarCobro(c.cobro, pedido.CondicionPago);
  // D22: lo que la tienda contó de menos que lo entregado y ninguna NC cubre
  const diferenciasTienda = diferenciasDeRecepcion(filas, c.recepcion);

  // Antes de cualquier escritura de caja: el orden de locks es timeout → caja → origen → contador
  const caja =
    !c.calle && (hayDiferencia || c.cobro)
      ? await cajaDelDeposito(tx, tenantId, usuarioId, pedido.DepositoId)
      : null;
  // R4: serializa con los demás cobros antes de leer lo que debe la factura, y mantiene el orden
  // contador de recibos → fila de la caja también cuando antes se emite una NC
  if (caja && c.cobro) {
    await bloquearContador(tx, tenantId, TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE);
  }

  // 2. CantidadEntregada y motivo de cada renglón (D5, D6)
  for (const f of filas) {
    await tx.detallePedidoB2B.update({
      where: { Id: f.detalleId },
      data: { CantidadEntregada: f.entregada, MotivoDiferencia: f.motivo },
    });
  }

  // 3. R10: el contra entrega vence el día de la entrega (hora Argentina)
  if (pedido.CondicionPago === "CONTRA_ENTREGA" && pedido.ComprobanteVentaId !== null) {
    await fijarVencimientoPago(tx, {
      tenantId,
      comprobanteId: pedido.ComprobanteVentaId,
      fecha: hoyArgentina(c.ahora),
    });
  }

  const pendientes: ResultadoEntrega["pendientes"] = [];
  const crearPendiente = async (
    tipo: TipoPendienteCaja,
    datos: Prisma.InputJsonObject,
    esperaArca = false,
  ) => {
    const creado = await tx.pendienteCaja.create({
      data: {
        TenantId: tenantId,
        SucursalId: pedido.DepositoId,
        Tipo: tipo,
        PedidoId: pedido.Id,
        ParadaId: c.paradaId,
        Datos: datos,
        EsperaArca: esperaArca,
        UsuarioCreadorId: usuarioId,
      },
      select: { Id: true },
    });
    pendientes.push({ id: Number(creado.Id), tipo, esperaArca });
  };

  // 4. NC o devolución por la diferencia (D6, R3, R11)
  let notaCredito: ResultadoEntrega["notaCredito"] = null;
  let ncEmitida: ComprobanteAcreditado | null = null;
  let textoNc = "";
  let totalNcPendiente = 0;
  let bajas = 0;
  if (hayDiferencia) {
    const origen = await leerOrigen(tx, tenantId, pedido.ComprobanteVentaId);
    const esFactura = TIPOS_FACTURA.includes(origen.TipoComprobante);
    const esPresupuestoORemito =
      origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.PRESUPUESTO ||
      origen.TipoComprobante === TIPO_COMPROBANTE_VENTA.REMITO;
    if (!esFactura && !esPresupuestoORemito) {
      throw createError.validation("El comprobante del pedido no se puede acreditar");
    }
    if (esFactura) {
      if (!origen.Comprobante_Factura) throw createError.notFound("Factura no encontrada");
      if (origen.Comprobante_Factura.Estado === ESTADO_FACTURA.PENDIENTE) {
        throw createError.validation(
          "La factura todavía está pendiente de cobro: cobrala antes de emitir una Nota de Crédito.",
        );
      }
      if (origen.Comprobante_Factura.Estado === ESTADO_FACTURA.ANULADO) {
        throw createError.validation("La factura está anulada.");
      }
    }

    // D15 y COMP-3: sin CAE no se puede emitir la NC todavía, queda esperando a ARCA
    const esperaArca =
      esFactura &&
      c.arcaHabilitada &&
      origen.FacturaElectronica?.Estado !== ESTADO_FACTURA_ELECTRONICA.AUTORIZADO;
    const items = itemsDeAcreditacion(filas, origen);
    const modo = esFactura ? "nota-credito" : "devolucion";
    const cliente = {
      id: pedido.PersonaClienteId,
      persona: pedido.PersonaCliente.Persona,
    };

    if (caja && !esperaArca) {
      ncEmitida = await acreditarComprobante(tx, {
        tipo: modo,
        origen,
        cliente,
        items,
        formaDevolucion: TIPO_PAGO.CUENTA_CORRIENTE,
        tenantId,
        usuarioId,
        empleadoId: caja.empleadoId,
        sucursalId: pedido.DepositoId,
        cajaId: caja.cajaId,
      });
      notaCredito = {
        id: Number(ncEmitida.Id),
        numero: ncEmitida.Numero,
        total: Number(ncEmitida.Total),
        esDevolucion: !esFactura,
        enviarAArca: esFactura && c.arcaHabilitada,
      };
      bajas = await registrarBajasDeRepartoRoto(tx, c, filas);
      textoNc = `Se emitió ${esFactura ? "la nota de crédito" : "la devolución"} por ${formatearPesos(Number(ncEmitida.Total))}.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_EMITIDA",
        usuarioId,
        comprobanteId: ncEmitida.Id,
        repartoId: c.repartoId,
        detalle: `Se emitió ${esFactura ? "la nota de crédito" : "la devolución"} por ${formatearPesos(Number(ncEmitida.Total))} (${resumenDiferencias(filas)})`,
      });
    } else {
      // Se valida ahora para que el pendiente no falle recién cuando la caja lo resuelva
      totalNcPendiente = totalPorAcreditar(origen, items, modo);

      await crearPendiente(
        "NC_POR_EMITIR",
        {
          tipo: modo,
          comprobanteOrigenId: Number(origen.Id),
          renglones: datosRenglones(filas),
        },
        esperaArca,
      );
      textoNc = `El proveedor va a emitir una NC por ${resumenDiferencias(filas)}.`;
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "NC_POR_EMITIR",
        usuarioId,
        repartoId: c.repartoId,
        detalle: esperaArca
          ? `NC por emitir (esperando a ARCA): ${resumenDiferencias(filas)}`
          : `NC por emitir: ${resumenDiferencias(filas)}`,
      });
    }
  }

  // 5. Cobro aplicado a la factura (D8, R4, R6)
  let cobro: ResultadoEntrega["cobro"] = null;
  let cobroId: bigint | null = null;
  if (c.cobro) {
    const facturaId = pedido.ComprobanteVentaId;
    if (facturaId === null) {
      throw createError.conflict("El pedido no tiene comprobante de venta: no hay a qué aplicar el cobro");
    }
    const montoCentavos = aCentavos(c.cobro.monto);
    // También si queda pendiente para la caja: después ese medio ya no se rechaza (SPEC-PAGO-001 PD9)
    await validarLineasDePago(tx, c.cobro.formasPago, { tenantId, operacion: "ENTREGA" });

    if (c.calle) {
      cobro = await c.calle.cobrar(tx, {
        pedidoId: pedido.Id,
        clienteId: pedido.PersonaClienteId,
        cobro: c.cobro,
        facturaId,
        ncPorEmitir: totalNcPendiente,
      });
    } else if (!caja) {
      await crearPendiente("COBRO_POR_REGISTRAR", {
        monto: c.cobro.monto,
        formasPago: c.cobro.formasPago.map((f) => ({
          tipoPago: f.tipoPago,
          monto: f.monto,
          ...(f.chequeId ? { chequeId: f.chequeId } : {}),
        })),
        facturaImputadaId: Number(facturaId),
        clienteId: Number(pedido.PersonaClienteId),
      });
    } else {
      // Lo pendiente de la factura DESPUÉS de la NC (la que acaba de emitirse ya está en la lectura)
      const movimientos =
        (await leerMovimientosCtaCte(tx, tenantId, [pedido.PersonaClienteId])).get(
          pedido.PersonaClienteId.toString(),
        ) ?? [];
      const estado = estadoCuentaCorriente(movimientos, hoyArgentina(c.ahora));
      const deLaFactura = estado.estadosPago.find((e) => e.comprobanteId === Number(facturaId));
      const pendienteCentavos = Math.max(
        aCentavos(deLaFactura?.pendiente ?? 0) - aCentavos(totalNcPendiente),
        0,
      );
      const aplicadoCentavos = Math.min(montoCentavos, pendienteCentavos);
      const excedenteCentavos = montoCentavos - aplicadoCentavos;
      const [formasAplicado, formasExcedente] = repartirFormasPago(c.cobro.formasPago, aplicadoCentavos);

      const registrarRecibo = async (formas: FormaPagoEntrega[], centavos: number, factura?: bigint) => {
        const numero = await getNextNumeroComprobante(
          tenantId,
          TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
          pedido.DepositoId,
          tx,
        );
        return registrarPagoCuentaCorriente(
          tx,
          tenantId,
          usuarioId,
          caja.empleadoId,
          pedido.DepositoId,
          caja.cajaId,
          Number(pedido.PersonaClienteId),
          centavos / 100,
          formas,
          numero,
          { operacion: "ENTREGA", ...(factura !== undefined ? { facturaImputadaId: factura } : {}) },
        );
      };

      const aplicado = aplicadoCentavos > 0 ? await registrarRecibo(formasAplicado, aplicadoCentavos, facturaId) : null;
      const excedente = excedenteCentavos > 0 ? await registrarRecibo(formasExcedente, excedenteCentavos) : null;
      cobro = {
        aplicadoId: aplicado ? Number(aplicado.Id) : null,
        aplicado: aplicadoCentavos / 100,
        excedenteId: excedente ? Number(excedente.Id) : null,
        excedente: excedenteCentavos / 100,
      };
    }
    if (cobro) {
      const recibo = cobro.aplicadoId ?? cobro.excedenteId;
      cobroId = recibo === null ? null : BigInt(recibo);
      await registrarEventoPedido(tx, {
        pedidoId: pedido.Id,
        tenantId,
        accion: "COBRO_REGISTRADO",
        usuarioId,
        comprobanteId: cobroId,
        repartoId: c.repartoId,
        detalle: `Cobro de ${formatearPesos(montoCentavos / 100)} registrado`,
      });
    }
  }

  // 6. Estado del pedido (T13, T14 o T16) y aviso para la tienda (D22: el aviso es el evento)
  let textoTienda: string;
  let accion: "ENTREGAR" | "ENTREGAR_PARCIAL" | "ENTREGAR_EN_LOCAL";
  if (c.enLocal) {
    const deposito = await tx.sucursal.findFirst({
      where: { Id: pedido.DepositoId, TenantId: tenantId },
      select: { Nombre: true },
    });
    textoTienda = `Retiraste tu pedido ${numeroPedido} en ${deposito?.Nombre ?? "el local"}`;
    accion = "ENTREGAR_EN_LOCAL";
  } else {
    textoTienda = `Tu pedido ${numeroPedido} fue entregado`;
    accion = "ENTREGAR";
  }
  if (esParcial) {
    textoTienda += c.enLocal ? ", con una diferencia." : " parcialmente.";
    if (!c.enLocal) accion = "ENTREGAR_PARCIAL";
  }
  if (textoNc) textoTienda += ` ${textoNc}`;

  const { estadoNuevo } = await transicionarPedido(tx, {
    pedidoId: pedido.Id,
    tenantId,
    tenantLado: "PROVEEDOR",
    accion,
    hacia: esParcial ? "ENTREGADO_PARCIAL" : "ENTREGADO",
    usuarioId,
    repartoId: c.repartoId,
    detalle: textoTienda,
    datos: {
      FechaEntrega: c.ahora,
      UsuarioEntregaId: usuarioId,
      // PROV-D24/PD8: la NC de la entrega parcial queda también en el pedido
      ...(ncEmitida ? { NotaCreditoId: ncEmitida.Id } : {}),
      // SPEC-PROV-009 D22: la tienda contó menos de lo entregado → diferencia para resolver
      ...(diferenciasTienda.length > 0 ? { EstadoDiferencia: "INFORMADA" as const } : {}),
      ...(c.enLocal
        ? { EntregaEnLocal: true, RetiroNombre: c.retiroNombre?.trim() ? c.retiroNombre.trim().slice(0, 100) : null }
        : {}),
    },
  });

  // La diferencia de la tienda es un hecho aparte (D22): el motivo que contó la tienda está en el renglón
  if (diferenciasTienda.length > 0) {
    await registrarEventoPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      accion: "DIFERENCIA_INFORMADA",
      usuarioId,
      repartoId: c.repartoId,
      detalle: `La tienda informó una diferencia: ${resumenDiferencias(diferenciasTienda)}`,
    });
  }

  // 7. La parada guarda la NC y el cobro (D12 mira estos campos para corregir)
  if (c.paradaId !== null) {
    await tx.paradaReparto.updateMany({
      where: { Id: c.paradaId, TenantId: tenantId },
      data: {
        NotaCreditoId: ncEmitida?.Id ?? null,
        CobroId: cobroId,
      },
    });
  }

  return {
    notaCredito,
    cobro,
    pendientes,
    bajas,
    estadoNuevo,
    diferenciaInformada: diferenciasTienda.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Marcar una parada
// ---------------------------------------------------------------------------

/** El pedido no puede hacer esta acción desde su estado actual: 409 con el estado. */
export function exigirTransicion(
  pedido: Pick<PedidoEntrega, "Estado">,
  accion: Parameters<typeof buscarTransicion>[1],
  hacia?: EstadoPedidoB2B,
  frase = "marcar la parada",
): void {
  if (!buscarTransicion(pedido.Estado, accion, hacia)) {
    const texto = textoEstado(pedido.Estado);
    throw createError.conflict(
      `El pedido está ${texto.charAt(0).toLowerCase()}${texto.slice(1)}: no se puede ${frase}`,
      { estado: pedido.Estado },
    );
  }
}

/**
 * Marca una parada: entregado (T13), entregado parcial (T14) o no entregado (T15), en una
 * transacción (R1). Marcar es una actualización condicional sobre `Resultado = PENDIENTE` (R9):
 * si otra persona ya la marcó, 409 "Ya estaba marcada por Juan".
 */
export async function marcarParada(
  params: MarcarParadaParams,
  deps: DependenciasEntrega = {},
): Promise<ResultadoEntrega> {
  const arcaHabilitada = await prepararMarca(params);
  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    return marcarParadaEnTx(tx, { ...params, arcaHabilitada }, deps);
  }, OPCIONES_TX);
}

/** Controles y lectura sin bloqueos, antes de abrir la transacción: si el comercio usa ARCA. */
export async function prepararMarca(params: MarcarParadaParams): Promise<boolean> {
  const { resultado } = params;
  if (resultado === "NO_ENTREGADO") {
    if (!params.motivoNoEntrega) throw createError.validation("Indicá por qué no se entregó");
    if (params.cobro) throw createError.validation("Un pedido no entregado no lleva cobro");
    if (params.renglones && params.renglones.length > 0) {
      throw createError.validation("Un pedido no entregado no lleva renglones");
    }
  } else if (params.motivoNoEntrega) {
    throw createError.validation("El motivo de no entrega es solo para un pedido no entregado");
  }

  return resultado === "ENTREGADO_PARCIAL"
    ? isFacturacionElectronicaHabilitada(BigInt(params.tenantId))
    : false;
}

/** `marcarParada()` dentro de la transacción de quien llama, con `prepararMarca()` ya hecho. */
export async function marcarParadaEnTx(
  tx: Tx,
  params: MarcarParadaParams & { arcaHabilitada: boolean },
  deps: DependenciasEntrega = {},
): Promise<ResultadoEntrega> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const paradaId = BigInt(params.paradaId);
  const { resultado, arcaHabilitada, calle } = params;
  const recepcion = deps.recepcionDeLaTienda ?? recepcionDeLaTienda;
  const ahora = new Date();

  // R9: la gana quien la marca primero
  const { count } = await tx.paradaReparto.updateMany({
    where: { Id: paradaId, TenantId: tenantId, Resultado: "PENDIENTE" },
    data: {
      Resultado: resultado,
      MotivoNoEntrega: resultado === "NO_ENTREGADO" ? params.motivoNoEntrega : null,
      Detalle: params.detalle?.trim() ? params.detalle.trim().slice(0, 500) : null,
      FechaResultado: ahora,
      UsuarioResultadoId: usuarioId,
      ...(calle && { MarcadaDesdeCalle: true, ComprobanteEntregaPath: calle.comprobantePath }),
    },
  });
  if (count === 0) {
    const actual = await tx.paradaReparto.findFirst({
      where: { Id: paradaId, TenantId: tenantId },
      select: { Resultado: true, UsuarioResultadoId: true, FechaResultado: true },
    });
    if (!actual) throw createError.notFound("Parada no encontrada");
    if (actual.Resultado !== "PENDIENTE") {
      const nombre = await nombreDeUsuario(tx, tenantId, actual.UsuarioResultadoId);
      throw createError.conflict(`Ya estaba marcada por ${nombre}${aLas(actual.FechaResultado)}`);
    }
    throw createError.conflict("La parada cambió: intentá de nuevo");
  }

  const parada = await tx.paradaReparto.findFirst({
    where: { Id: paradaId, TenantId: tenantId },
    select: {
      Id: true,
      RepartoId: true,
      PedidoId: true,
      Reparto: { select: { Numero: true, Estado: true } },
    },
  });
  if (!parada) throw createError.notFound("Parada no encontrada");
  if (parada.Reparto.Estado !== "EN_CURSO") {
    throw createError.conflict(
      parada.Reparto.Estado === "ARMADO"
        ? `La carga N.º ${parada.Reparto.Numero} todavía no salió: marcala como "Salió" antes de cerrar paradas`
        : `La carga N.º ${parada.Reparto.Numero} ya está cerrada`,
      { estado: parada.Reparto.Estado },
    );
  }

  const pedido = await leerPedidoBloqueado(tx, tenantId, parada.PedidoId);

  if (resultado === "NO_ENTREGADO") {
    exigirTransicion(pedido, "NO_ENTREGAR");
    // D17/D19: si la tienda ya confirmó la recepción, la mercadería llegó
    if (await recepcion({ Id: pedido.Id }, tx)) {
      throw createError.conflict(
        "La tienda ya confirmó la recepción de este pedido: no se puede marcar como no entregado",
      );
    }
    const motivo = TEXTO_MOTIVO_NO_ENTREGA[params.motivoNoEntrega!];
    const { estadoNuevo } = await transicionarPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      tenantLado: "PROVEEDOR",
      accion: "NO_ENTREGAR",
      usuarioId,
      repartoId: parada.RepartoId,
      detalle: `No entregado: ${motivo}`,
      // Vuelve a "Para entregar": ya no está en esta carga
      datos: { RepartoId: null },
    });
    const cargaCerrada = await cerrarCargaSiCorresponde(tx, parada.RepartoId, tenantId);
    return {
      paradaId: Number(paradaId),
      pedidoId: Number(pedido.Id),
      estadoPedido: estadoNuevo,
      notaCredito: null,
      cobro: null,
      pendientes: [],
      bajas: 0,
      cargaCerrada,
      diferenciaInformada: false,
    };
  }

  exigirTransicion(pedido, resultado === "ENTREGADO" ? "ENTREGAR" : "ENTREGAR_PARCIAL");
  // D22: si la tienda ya confirmó, lo que contó puede dejar una diferencia por resolver
  const recepcionTienda = await recepcion({ Id: pedido.Id }, tx);
  const hecho = await aplicarEntrega(tx, {
    tenantId,
    usuarioId,
    pedido,
    resultado,
    renglones: params.renglones,
    cobro: params.cobro,
    paradaId,
    repartoId: parada.RepartoId,
    enLocal: false,
    recepcion: recepcionTienda,
    arcaHabilitada,
    ahora,
    calle,
  });
  const cargaCerrada = await cerrarCargaSiCorresponde(tx, parada.RepartoId, tenantId);

  const { estadoNuevo, ...resto } = hecho;
  return {
    paradaId: Number(paradaId),
    pedidoId: Number(pedido.Id),
    estadoPedido: estadoNuevo,
    ...resto,
    cargaCerrada,
  };
}

/**
 * Cuánto hay que cobrar en una parada con lo que se entrega (SPEC-CALLE-003 D5): lo que debe la
 * factura, menos la NC que va a salir por la diferencia. Con las mismas cuentas que al marcarla.
 */
export async function montoACobrarEnParada(
  db: Tx,
  p: { tenantId: bigint; pedidoId: bigint; resultado: ResultadoConEntrega; renglones?: RenglonEntrega[] },
): Promise<{ debe: number; notaCredito: number; aCobrar: number }> {
  const pedido = await db.pedidoB2B.findFirst({
    where: { Id: p.pedidoId, ProveedorTenantId: p.tenantId },
    select: SELECT_PEDIDO,
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  const { filas, hayDiferencia } = calcularFilas(pedido.Detalles, p.renglones, p.resultado);
  let notaCredito = 0;
  if (hayDiferencia) {
    const origen = await leerOrigen(db, p.tenantId, pedido.ComprobanteVentaId);
    const modo = TIPOS_FACTURA.includes(origen.TipoComprobante) ? "nota-credito" : "devolucion";
    notaCredito = totalPorAcreditar(origen, itemsDeAcreditacion(filas, origen), modo);
  }
  const debe = pedido.CondicionPago === "ANTICIPADO" ? 0 : await deudaDeLaFactura(db, p.tenantId, pedido);
  return { debe, notaCredito, aCobrar: Math.max(aCentavos(debe) - aCentavos(notaCredito), 0) / 100 };
}

async function deudaDeLaFactura(
  db: Tx,
  tenantId: bigint,
  pedido: Pick<PedidoEntrega, "PersonaClienteId" | "ComprobanteVentaId">,
): Promise<number> {
  const movimientos = await leerMovimientosCtaCte(db, tenantId, [pedido.PersonaClienteId]);
  const estado = estadoCuentaCorriente(
    movimientos.get(pedido.PersonaClienteId.toString()) ?? [],
    hoyArgentina(),
  );
  return (
    estado.estadosPago.find((e) => e.comprobanteId === Number(pedido.ComprobanteVentaId))?.pendiente ?? 0
  );
}

// ---------------------------------------------------------------------------
// Entregar en el local
// ---------------------------------------------------------------------------

/**
 * Entrega en el local un pedido `FACTURADO` o `NO_ENTREGADO` que no esté en una carga abierta
 * (D18, R12, T16): sin carga ni parada, con las mismas reglas que una parada. No hay "No
 * entregado": si el cliente no retira, el pedido sigue esperando.
 */
export async function entregarEnLocal(params: EntregarEnLocalParams): Promise<ResultadoEntrega> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const pedidoId = BigInt(params.pedidoId);
  const { resultado } = params;

  if (resultado !== "ENTREGADO" && resultado !== "ENTREGADO_PARCIAL") {
    throw createError.validation("En el local solo se puede entregar o entregar parcialmente");
  }
  const arcaHabilitada =
    resultado === "ENTREGADO_PARCIAL" ? await isFacturacionElectronicaHabilitada(tenantId) : false;
  const ahora = new Date();

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const pedido = await leerPedidoBloqueado(tx, tenantId, pedidoId);

    // R12: en una carga abierta se quita antes de entregarlo en el local
    if (pedido.Estado === "EN_REPARTO") {
      const reparto = pedido.RepartoId
        ? await tx.reparto.findFirst({
            where: { Id: pedido.RepartoId, TenantId: tenantId },
            select: { Numero: true },
          })
        : null;
      throw createError.conflict(
        reparto
          ? `El pedido está en la carga N.º ${reparto.Numero}: quitalo antes de entregarlo en el local`
          : "El pedido está en una carga: quitalo antes de entregarlo en el local",
        { estado: pedido.Estado },
      );
    }
    exigirTransicion(pedido, "ENTREGAR_EN_LOCAL", resultado, "entregar en el local");

    const { estadoNuevo, ...resto } = await aplicarEntrega(tx, {
      tenantId,
      usuarioId,
      pedido,
      resultado,
      renglones: params.renglones,
      cobro: params.cobro,
      paradaId: null,
      repartoId: null,
      enLocal: true,
      retiroNombre: params.retiroNombre,
      arcaHabilitada,
      ahora,
    });
    return {
      paradaId: null,
      pedidoId: Number(pedido.Id),
      estadoPedido: estadoNuevo,
      ...resto,
      cargaCerrada: false,
    };
  }, OPCIONES_TX);
}

// ---------------------------------------------------------------------------
// Corregir una parada
// ---------------------------------------------------------------------------

/**
 * Deshace el resultado de una parada (D21, T13b): vuelve a "Pendiente" y el pedido a
 * `EN_REPARTO`. Solo con la carga `EN_CURSO` y si la parada no generó NC, devolución, cobro,
 * baja ni pendiente para la caja. Un contra entrega vuelve a "sin vencimiento". Después se
 * marca de nuevo con `marcarParada()`. Un cobro de la calle ya anulado no la bloquea
 * (SPEC-CALLE-003 D16).
 */
export async function corregirParada(params: CorregirParadaParams): Promise<ResultadoCorreccion> {
  const tenantId = BigInt(params.tenantId);
  const usuarioId = BigInt(params.usuarioId);
  const paradaId = BigInt(params.paradaId);

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);

    // Bloquea la carga: si otra persona marca la última parada a la vez, no se cierra con ésta
    // recién vuelta a "Pendiente" (el pedido quedaría trabado en reparto)
    await tx.$queryRaw`
      SELECT "Id" FROM "Reparto"
      WHERE "Id" = (
        SELECT "RepartoId" FROM "ParadaReparto" WHERE "Id" = ${paradaId} AND "TenantId" = ${tenantId}
      ) AND "TenantId" = ${tenantId}
      FOR UPDATE`;
    const parada = await tx.paradaReparto.findFirst({
      where: { Id: paradaId, TenantId: tenantId },
      select: {
        Id: true,
        RepartoId: true,
        PedidoId: true,
        Resultado: true,
        NotaCreditoId: true,
        MarcadaDesdeCalle: true,
        CobroId: true,
        Cobro: { select: { EstaEliminado: true } },
        FechaResultado: true,
        Reparto: { select: { Numero: true, Estado: true } },
      },
    });
    if (!parada) throw createError.notFound("Parada no encontrada");
    if (parada.Reparto.Estado !== "EN_CURSO") {
      throw createError.conflict(
        `La carga N.º ${parada.Reparto.Numero} no está en curso: no se puede corregir la parada`,
        { estado: parada.Reparto.Estado },
      );
    }
    if (parada.Resultado === "PENDIENTE") {
      throw createError.conflict("La parada todavía no tiene resultado: no hay nada que corregir");
    }

    const pedido = await leerPedidoBloqueado(tx, tenantId, parada.PedidoId);
    const pendientes = await tx.pendienteCaja.count({
      where: {
        TenantId: tenantId,
        ParadaId: parada.Id,
        Estado: { in: ["PENDIENTE", "RESUELTO"] },
      },
    });
    const cobroAnulado = parada.CobroId !== null && parada.Cobro?.EstaEliminado === true;
    // Un cobro que pasó lo que debía la factura dejó dos recibos: tienen que estar anulados los dos
    const cobroVigente = cobroAnulado
      ? (await tx.comprobante_CuentaCorriente.count({
          where: { PedidoB2BId: pedido.Id, Comprobante: { TenantId: tenantId, EstaEliminado: false } },
        })) > 0
      : parada.CobroId !== null;
    if (parada.NotaCreditoId !== null || cobroVigente || pendientes > 0) {
      throw createError.conflict(
        "La parada generó una nota de crédito, un cobro o un pendiente para la caja: no se puede deshacer. Corregilo anulando el cobro o con una nota de débito",
      );
    }
    exigirTransicion(pedido, "DESHACER_ENTREGA", undefined, "deshacer la entrega");
    // El pedido siguió después de esta parada (se entregó en el local o en otra carga): el
    // resultado que vale ya no es el suyo y deshacerla borraría esa entrega
    if (pedido.Estado !== parada.Resultado) {
      const texto = textoEstado(pedido.Estado);
      throw createError.conflict(
        `Después de esta parada el pedido cambió y ahora está ${texto.charAt(0).toLowerCase()}${texto.slice(1)}: la parada ya no se puede corregir`,
        { estado: pedido.Estado },
      );
    }

    // Actualización condicional: si otro la corrigió o la cambió antes, no hace nada más
    const { count } = await tx.paradaReparto.updateMany({
      where: { Id: parada.Id, TenantId: tenantId, Resultado: parada.Resultado },
      data: {
        Resultado: "PENDIENTE",
        MotivoNoEntrega: null,
        Detalle: null,
        FechaResultado: null,
        UsuarioResultadoId: null,
        ...(cobroAnulado && { CobroId: null }),
        ...(parada.MarcadaDesdeCalle && { MarcadaDesdeCalle: false, ComprobanteEntregaPath: null }),
      },
    });
    if (count === 0) throw createError.conflict("La parada cambió: intentá de nuevo");

    // Lo entregado vuelve a "sin cargar" y la carga vuelve a ser la de esta parada
    await tx.detallePedidoB2B.updateMany({
      where: { PedidoId: pedido.Id },
      data: { CantidadEntregada: null, MotivoDiferencia: null },
    });
    const { estadoNuevo } = await transicionarPedido(tx, {
      pedidoId: pedido.Id,
      tenantId,
      tenantLado: "PROVEEDOR",
      accion: "DESHACER_ENTREGA",
      usuarioId,
      repartoId: parada.RepartoId,
      detalle: "Se corrigió el resultado de la parada: el pedido vuelve a estar en reparto",
      datos: { RepartoId: parada.RepartoId, FechaEntrega: null, UsuarioEntregaId: null },
    });

    // Contra entrega: el vencimiento lo fijó la parada, con el día del resultado (R10)
    if (
      pedido.CondicionPago === "CONTRA_ENTREGA" &&
      pedido.ComprobanteVentaId !== null &&
      parada.Resultado !== "NO_ENTREGADO" &&
      parada.FechaResultado
    ) {
      await tx.comprobante.updateMany({
        where: {
          Id: pedido.ComprobanteVentaId,
          TenantId: tenantId,
          FechaVencimientoPago: fechaStringADb(fechaArgentina(parada.FechaResultado)),
        },
        data: { FechaVencimientoPago: null },
      });
    }

    return { paradaId: Number(parada.Id), pedidoId: Number(pedido.Id), estadoPedido: estadoNuevo };
  }, OPCIONES_TX);
}
