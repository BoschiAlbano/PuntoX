/**
 * Ciclo de vida del pedido B2B (SPEC-PROV-005, D18 a D20, PD3).
 *
 * Es el ÚNICO lugar que escribe `PedidoB2B.Estado`: ninguna ruta ni función lo cambia
 * directo (`SIS-5`). Hay un test que recorre `src/` y falla si encuentra otra escritura.
 *
 * - `TRANSICIONES`: la tabla de flujo-y-reglas §4.1 como datos (hoy T1, T2, T5, T6, T7 y T8;
 *   las demás las suman las specs 11, 19, 20, 22 y 24).
 * - `transicionarPedido()`: cambia el estado con una actualización condicional y deja el
 *   evento en la misma transacción.
 * - `crearPedidoConEstadoInicial()`: T1 y T2, el único alta de un pedido (no hay estado de
 *   origen, así que no pasa por `transicionarPedido`).
 * - `registrarEventoPedido()`: los hechos que no cambian el estado.
 * - `resumenPedido()` y `textoEstado()`: lo que muestran las pantallas.
 *
 * Todas reciben la transacción del llamador: si algo falla, no queda ni el cambio ni el evento.
 */
import type { Prisma } from "../../../prisma/generated/prisma";
import type { AccionPedidoB2B, EstadoPedidoB2B } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

/** Transacción (o cliente) con solo lo que usa el ciclo de vida. */
export type DbPedidos = Pick<Prisma.TransactionClient, "pedidoB2B" | "pedidoB2BEvento">;

/** Id que acepta Prisma para un `BigInt`. */
type IdBigInt = bigint | number;

/** Desde qué comercio actúa quien transiciona: el proveedor o la tienda del pedido. */
export type LadoPedido = "PROVEEDOR" | "TIENDA";

/** Una fila de la tabla única de transiciones (flujo-y-reglas §4.1). */
export interface Transicion {
  /** Número de la tabla (T1, T2, T5…). */
  id: string;
  /** Estados de origen; `null` es el alta (no hay estado previo). */
  desde: readonly EstadoPedidoB2B[] | null;
  accion: AccionPedidoB2B;
  hacia: EstadoPedidoB2B;
  /** Lados que pueden hacerlo (el preventista y la administración son del lado proveedor). */
  lado: readonly LadoPedido[];
}

/** La tabla única de estados, como datos. Cualquier otra combinación es 409. */
export const TRANSICIONES: readonly Transicion[] = [
  // T1: se envía con un motivo de revisión (CTA-8)
  { id: "T1", desde: null, accion: "ENVIAR", hacia: "EN_REVISION", lado: ["TIENDA", "PROVEEDOR"] },
  // T2: se envía o se carga sin motivo de revisión
  { id: "T2", desde: null, accion: "ENVIAR", hacia: "PENDIENTE", lado: ["TIENDA", "PROVEEDOR"] },
  { id: "T2", desde: null, accion: "CREAR_INTERNO", hacia: "PENDIENTE", lado: ["PROVEEDOR"] },
  // T5: el proveedor acepta el pedido en revisión
  { id: "T5", desde: ["EN_REVISION"], accion: "ACEPTAR", hacia: "PENDIENTE", lado: ["PROVEEDOR"] },
  // T6: el proveedor rechaza (con motivo)
  { id: "T6", desde: ["EN_REVISION", "PENDIENTE"], accion: "RECHAZAR", hacia: "RECHAZADO", lado: ["PROVEEDOR"] },
  // T7: la tienda cancela
  { id: "T7", desde: ["EN_REVISION", "PENDIENTE"], accion: "CANCELAR", hacia: "CANCELADO", lado: ["TIENDA"] },
  // T8: el proveedor factura el pedido (venta, D16: también desde revisión); el evento guarda el comprobante
  { id: "T8", desde: ["PENDIENTE", "EN_REVISION"], accion: "FACTURAR", hacia: "FACTURADO", lado: ["PROVEEDOR"] },
];

/** Hechos sin cambio de estado (flujo-y-reglas §4.1): van por `registrarEventoPedido`. */
export const ACCIONES_HECHO: readonly AccionPedidoB2B[] = [
  "ENTREGADO_EN_CALLE",
  "AGREGAR",
  "CAMBIAR_FORMA_ENTREGA",
  "FECHA_ENTREGA",
  "RESERVA_VENCIDA",
  "VOLVER_A_RESERVAR",
  "AVISO_FACTURA",
  "COBRO_REGISTRADO",
  "NC_POR_EMITIR",
  "NC_EMITIDA",
  "PAPELES_ENTREGADOS",
  "RECEPCION_CONFIRMADA",
];

/**
 * D19: acciones que la tienda ve en "Mis pedidos" (enviado, aceptado, rechazado,
 * facturado, fecha de entrega, en reparto, entregado, no entregado, anulado y cobro
 * registrado, más la cancelación que ella misma hizo). El resto es solo del proveedor.
 */
const VISIBLES_PARA_LA_TIENDA: ReadonlySet<AccionPedidoB2B> = new Set<AccionPedidoB2B>([
  "ENVIAR",
  "CREAR_INTERNO",
  "ACEPTAR",
  "RECHAZAR",
  "CANCELAR",
  "ENVIAR_A_ENTREGAS",
  "FACTURAR",
  "FECHA_ENTREGA",
  "ARMAR_CARGA",
  "ENTREGAR",
  "ENTREGAR_PARCIAL",
  "ENTREGAR_EN_LOCAL",
  "ENTREGAR_SIN_SENAL",
  "AUTOVENTA",
  "NO_ENTREGAR",
  "ANULAR",
  "COBRO_REGISTRADO",
]);

/** ¿El evento de esta acción lo ve la tienda? (D19) */
export function esVisibleParaTienda(accion: AccionPedidoB2B): boolean {
  return VISIBLES_PARA_LA_TIENDA.has(accion);
}

/** Largo máximo del detalle de un evento (`VarChar(300)`). */
const LARGO_DETALLE = 300;

/** Verbo para el mensaje de "no se puede …". */
const VERBOS: Partial<Record<AccionPedidoB2B, string>> = {
  ENVIAR: "enviar",
  CREAR_INTERNO: "crear",
  ACEPTAR: "aceptar",
  RECHAZAR: "rechazar",
  CANCELAR: "cancelar",
  FACTURAR: "facturar",
  ANULAR: "anular",
  ENTREGAR: "entregar",
};

function verbo(accion: AccionPedidoB2B): string {
  return VERBOS[accion] ?? accion.toLowerCase().replace(/_/g, " ");
}

const TEXTOS_ESTADO: Record<EstadoPedidoB2B, string> = {
  EN_REVISION: "En revisión del proveedor",
  PENDIENTE: "Pendiente",
  RECHAZADO: "Rechazado",
  CANCELADO: "Cancelado",
  FACTURADO: "Facturado",
};

/** Texto del estado para las pantallas. */
export function textoEstado(estado: EstadoPedidoB2B): string {
  return TEXTOS_ESTADO[estado] ?? estado;
}

/** Lo que muestran las pantallas: la mercadería, el pago y la plata de la calle (D20). */
export interface ResumenPedido {
  mercaderia: { estado: EstadoPedidoB2B; texto: string };
  /** Se lee de la factura (spec 9 y 11); hasta entonces, "Sin factura". */
  pago: { codigo: "SIN_FACTURA"; texto: string };
  /** Se lee de la rendición (spec 20); hasta entonces, nada. */
  rendicion: null;
  /** Los tres juntos, por ejemplo "Pendiente · Sin factura". */
  texto: string;
}

/** Arma los tres estados del pedido (D20). El pago y la rendición se completan con las specs 9 y 20. */
export function resumenPedido(pedido: { Estado: EstadoPedidoB2B }): ResumenPedido {
  const mercaderia = { estado: pedido.Estado, texto: textoEstado(pedido.Estado) };
  const pago = { codigo: "SIN_FACTURA" as const, texto: "Sin factura" };
  return { mercaderia, pago, rendicion: null, texto: [mercaderia.texto, pago.texto].join(" · ") };
}

/** Recorta el detalle al largo de la columna. */
function recortar(detalle: string | null | undefined): string | null {
  if (!detalle) return null;
  return detalle.length > LARGO_DETALLE ? detalle.slice(0, LARGO_DETALLE) : detalle;
}

/** Datos opcionales de un evento. */
export interface DatosEvento {
  /** Usuario que lo hizo; vacío si fue una tarea automática. */
  usuarioId?: IdBigInt | null;
  comprobanteId?: IdBigInt | null;
  repartoId?: IdBigInt | null;
  /** Texto corto (hasta 300 caracteres). */
  detalle?: string | null;
}

/** Fila de la tabla para un estado de origen y una acción, o `undefined` si no hay. */
export function buscarTransicion(
  desde: EstadoPedidoB2B | null,
  accion: AccionPedidoB2B,
): Transicion | undefined {
  return TRANSICIONES.find(
    (t) =>
      t.accion === accion &&
      (desde === null ? t.desde === null : t.desde !== null && t.desde.includes(desde)),
  );
}

/** El estado como se lee en una frase: "cancelado", "en revisión del proveedor". */
function estadoEnFrase(estado: EstadoPedidoB2B): string {
  const texto = textoEstado(estado);
  return texto.charAt(0).toLowerCase() + texto.slice(1);
}

/** 409 "El pedido está cancelado: no se puede aceptar" (con el texto de pantalla, 1.7.3). */
function errorTransicion(estado: EstadoPedidoB2B, accion: AccionPedidoB2B) {
  return createError.conflict(`El pedido está ${estadoEnFrase(estado)}: no se puede ${verbo(accion)}`, {
    estado,
    accion,
  });
}

export interface TransicionarArgs extends DatosEvento {
  pedidoId: IdBigInt;
  /** Comercio de la sesión: se filtra siempre por él. */
  tenantId: IdBigInt;
  /** Si la sesión es la del proveedor o la de la tienda del pedido. */
  tenantLado: LadoPedido;
  accion: AccionPedidoB2B;
  /** Otros campos del pedido que cambian con la transición (motivo de rechazo, aceptación…). Nunca `Estado`. */
  datos?: Omit<Prisma.PedidoB2BUncheckedUpdateManyInput, "Estado">;
}

export interface ResultadoTransicion {
  transicion: Transicion;
  estadoAnterior: EstadoPedidoB2B;
  estadoNuevo: EstadoPedidoB2B;
}

/**
 * Cambia el estado de un pedido según la tabla única (D18).
 *
 * 1. Lee el pedido del comercio; si no es suyo, 404.
 * 2. Busca la fila para (estado actual, acción); si no hay, 409 "El pedido está X: no se puede Y".
 * 3. Actualiza con `where { Id, tenant, Estado: actual }`: si otro usuario lo cambió antes
 *    (0 filas), 409 con el estado nuevo y no hace nada más.
 * 4. Registra el evento en la misma transacción.
 */
export async function transicionarPedido(
  tx: DbPedidos,
  args: TransicionarArgs,
): Promise<ResultadoTransicion> {
  const { pedidoId, tenantId, tenantLado, accion, usuarioId, datos } = args;
  if (datos && "Estado" in datos) {
    throw createError.internal("`datos` no puede traer `Estado`: lo fija la tabla de transiciones");
  }

  const filtroTenant =
    tenantLado === "PROVEEDOR" ? { ProveedorTenantId: tenantId } : { TiendaTenantId: tenantId };

  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: pedidoId, ...filtroTenant },
    select: { Estado: true, ProveedorTenantId: true },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  const transicion = buscarTransicion(pedido.Estado, accion);
  if (!transicion) throw errorTransicion(pedido.Estado, accion);
  if (!transicion.lado.includes(tenantLado)) {
    throw createError.forbidden("Esta acción no corresponde a este lado del pedido");
  }

  const { count } = await tx.pedidoB2B.updateMany({
    where: { Id: pedidoId, ...filtroTenant, Estado: pedido.Estado },
    data: { ...datos, Estado: transicion.hacia },
  });
  if (count === 0) {
    // Otro usuario lo cambió entre la lectura y la escritura
    const actual = await tx.pedidoB2B.findFirst({
      where: { Id: pedidoId, ...filtroTenant },
      select: { Estado: true },
    });
    if (!actual) throw createError.notFound("Pedido no encontrado");
    throw createError.conflict(
      `El pedido cambió de estado: ahora está ${estadoEnFrase(actual.Estado)}, no se puede ${verbo(accion)}`,
      { estado: actual.Estado, accion },
    );
  }

  await tx.pedidoB2BEvento.create({
    data: {
      TenantId: pedido.ProveedorTenantId,
      PedidoId: pedidoId,
      Accion: accion,
      EstadoAnterior: pedido.Estado,
      EstadoNuevo: transicion.hacia,
      UsuarioId: usuarioId ?? null,
      ComprobanteId: args.comprobanteId ?? null,
      RepartoId: args.repartoId ?? null,
      Detalle: recortar(args.detalle),
      VisibleTienda: esVisibleParaTienda(accion),
    },
  });

  return { transicion, estadoAnterior: pedido.Estado, estadoNuevo: transicion.hacia };
}

/** Estado con el que nace un pedido (T1 o T2). */
export function estadoInicial(
  accion: "ENVIAR" | "CREAR_INTERNO",
  enRevision: boolean,
): EstadoPedidoB2B {
  if (enRevision && accion === "CREAR_INTERNO") {
    throw createError.internal("Un pedido interno nunca va a revisión");
  }
  const fila = TRANSICIONES.find(
    (t) => t.desde === null && t.accion === accion && (t.hacia === "EN_REVISION") === enRevision,
  );
  if (!fila) throw createError.internal(`No hay estado inicial para ${accion}`);
  return fila.hacia;
}

export interface CrearPedidoArgs extends DatosEvento {
  /** Cómo se envía: `ENVIAR` (tienda o preventista) o `CREAR_INTERNO` (administración). */
  accion: "ENVIAR" | "CREAR_INTERNO";
  /** `true` si hay un motivo de revisión (T1); `false` si queda pendiente (T2). */
  enRevision: boolean;
  /** Campos del pedido, con sus renglones si hace falta. Sin `Estado`: lo fija la tabla. */
  datos: Omit<Prisma.PedidoB2BUncheckedCreateInput, "Estado">;
}

/**
 * Alta de un pedido (T1 y T2): el estado inicial sale de la tabla y el evento
 * se registra en la misma transacción. Es la única forma de crear un `PedidoB2B`.
 */
export async function crearPedidoConEstadoInicial(tx: DbPedidos, args: CrearPedidoArgs) {
  const { accion, enRevision, datos } = args;
  if ("Estado" in datos) {
    throw createError.internal("`datos` no puede traer `Estado`: lo fija la tabla de transiciones");
  }
  const estado = estadoInicial(accion, enRevision);

  const pedido = await tx.pedidoB2B.create({ data: { ...datos, Estado: estado } });

  await tx.pedidoB2BEvento.create({
    data: {
      TenantId: pedido.ProveedorTenantId,
      PedidoId: pedido.Id,
      Accion: accion,
      EstadoAnterior: null,
      EstadoNuevo: estado,
      UsuarioId: args.usuarioId ?? null,
      ComprobanteId: args.comprobanteId ?? null,
      RepartoId: args.repartoId ?? null,
      Detalle: recortar(args.detalle),
      VisibleTienda: esVisibleParaTienda(accion),
    },
  });

  return { pedido, estado };
}

export interface RegistrarEventoArgs extends DatosEvento {
  pedidoId: IdBigInt;
  /** El proveedor dueño del pedido. */
  tenantId: IdBigInt;
  /** Un hecho de `ACCIONES_HECHO` (los que cambian el estado van por `transicionarPedido`). */
  accion: AccionPedidoB2B;
}

/**
 * Registra un hecho que no cambia el estado (D19): fecha de entrega, cambio de forma de
 * entrega, cobro, etc. Comprueba que el pedido sea del proveedor.
 */
export async function registrarEventoPedido(tx: DbPedidos, args: RegistrarEventoArgs) {
  const { pedidoId, tenantId, accion } = args;
  if (!ACCIONES_HECHO.includes(accion)) {
    throw createError.internal(`${accion} cambia el estado: usá transicionarPedido()`);
  }
  const existe = await tx.pedidoB2B.count({ where: { Id: pedidoId, ProveedorTenantId: tenantId } });
  if (existe === 0) throw createError.notFound("Pedido no encontrado");

  return tx.pedidoB2BEvento.create({
    data: {
      TenantId: tenantId,
      PedidoId: pedidoId,
      Accion: accion,
      EstadoAnterior: null,
      EstadoNuevo: null,
      UsuarioId: args.usuarioId ?? null,
      ComprobanteId: args.comprobanteId ?? null,
      RepartoId: args.repartoId ?? null,
      Detalle: recortar(args.detalle),
      VisibleTienda: esVisibleParaTienda(accion),
    },
  });
}
