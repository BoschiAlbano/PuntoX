/**
 * Ciclo de vida del pedido B2B (SPEC-PROV-005, D18 a D20, PD3).
 *
 * Es el ÚNICO lugar que escribe `PedidoB2B.Estado`: ninguna ruta ni función lo cambia
 * directo (`SIS-5`). Hay un test que recorre `src/` y falla si encuentra otra escritura.
 *
 * - `TRANSICIONES`: la tabla de flujo-y-reglas §4.1 como datos (hoy T1, T2, T4 a T17;
 *   las demás las suman las specs 19, 20, 22 y 24).
 * - `transicionarPedido()`: cambia el estado con una actualización condicional y deja el
 *   evento en la misma transacción.
 * - `crearPedidoConEstadoInicial()`: T1, T2 y T4, el único alta de un pedido (no hay estado de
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
  // T3: la autoventa nace entregada desde la carga y nunca va a revisión (SPEC-CALLE-004 D6)
  { id: "T3", desde: null, accion: "AUTOVENTA", hacia: "PENDIENTE", lado: ["PROVEEDOR"] },
  // T4: una factura del POS que sale en el reparto nace ya facturada (SPEC-PROV-008, D13)
  { id: "T4", desde: null, accion: "ENVIAR_A_ENTREGAS", hacia: "FACTURADO", lado: ["PROVEEDOR"] },
  // T5: el proveedor acepta el pedido en revisión
  { id: "T5", desde: ["EN_REVISION"], accion: "ACEPTAR", hacia: "PENDIENTE", lado: ["PROVEEDOR"] },
  // T6: el proveedor rechaza (con motivo)
  { id: "T6", desde: ["EN_REVISION", "PENDIENTE"], accion: "RECHAZAR", hacia: "RECHAZADO", lado: ["PROVEEDOR"] },
  // T7: la tienda cancela
  { id: "T7", desde: ["EN_REVISION", "PENDIENTE"], accion: "CANCELAR", hacia: "CANCELADO", lado: ["TIENDA"] },
  // T8: el proveedor factura el pedido (venta, D16: también desde revisión); el evento guarda el comprobante
  { id: "T8", desde: ["PENDIENTE", "EN_REVISION"], accion: "FACTURAR", hacia: "FACTURADO", lado: ["PROVEEDOR"] },

  // SPEC-CALLE-002: lo que el preventista ya entregó en el momento. T9: se factura y queda entregado,
  // sin pasar por el reparto (con `EntregadoEnCalle`, lo elige `transicionarPedido`). T10: la
  // administración deshace la entrega y el pedido sigue pendiente (D19); una autoventa se cancela,
  // porque antes de la venta no había pedido (SPEC-CALLE-004 D10)
  { id: "T9", desde: ["PENDIENTE"], accion: "FACTURAR", hacia: "ENTREGADO", lado: ["PROVEEDOR"] },
  { id: "T10", desde: ["PENDIENTE"], accion: "DESHACER_ENTREGA", hacia: "PENDIENTE", lado: ["PROVEEDOR"] },
  { id: "T10", desde: ["PENDIENTE"], accion: "DESHACER_ENTREGA", hacia: "CANCELADO", lado: ["PROVEEDOR"] },
  // Entregas (SPEC-PROV-008, spec 11). Las condiciones extra de cada fila NO se controlan acá, las
  // controla el dominio de `src/lib/entregas`: la carga EN_CURSO y que la parada no haya generado
  // NC, devolución, cobro, baja ni pendiente (T13b, D21), la forma de entrega reparto (T11, R13),
  // que la tienda no haya confirmado la recepción (T15) y estar fuera de una carga (T16).
  // T11: se arma la carga (el pedido sale a reparto; vuelve a salir si no se entregó)
  { id: "T11", desde: ["FACTURADO", "NO_ENTREGADO"], accion: "ARMAR_CARGA", hacia: "EN_REPARTO", lado: ["PROVEEDOR"] },
  // T12: se quita de la carga armada y vuelve al estado anterior; son dos filas y el llamador
  // pasa el destino en `hacia` (FACTURADO o NO_ENTREGADO)
  { id: "T12", desde: ["EN_REPARTO"], accion: "QUITAR_DE_CARGA", hacia: "FACTURADO", lado: ["PROVEEDOR"] },
  { id: "T12", desde: ["EN_REPARTO"], accion: "QUITAR_DE_CARGA", hacia: "NO_ENTREGADO", lado: ["PROVEEDOR"] },
  // T13: el repartidor o la administración marca la parada entregada
  { id: "T13", desde: ["EN_REPARTO"], accion: "ENTREGAR", hacia: "ENTREGADO", lado: ["PROVEEDOR"] },
  // T13b: se deshace una parada entregada o no entregada y el pedido vuelve a reparto (D21)
  { id: "T13b", desde: ["ENTREGADO", "NO_ENTREGADO"], accion: "DESHACER_ENTREGA", hacia: "EN_REPARTO", lado: ["PROVEEDOR"] },
  // T14: entrega parcial, con motivo (NC o devolución por la diferencia)
  { id: "T14", desde: ["EN_REPARTO"], accion: "ENTREGAR_PARCIAL", hacia: "ENTREGADO_PARCIAL", lado: ["PROVEEDOR"] },
  // T15: no se entregó, con motivo
  { id: "T15", desde: ["EN_REPARTO"], accion: "NO_ENTREGAR", hacia: "NO_ENTREGADO", lado: ["PROVEEDOR"] },
  // T16: entrega en el local fuera de una carga; entera o parcial (dos filas, el llamador pasa `hacia`)
  { id: "T16", desde: ["FACTURADO", "NO_ENTREGADO"], accion: "ENTREGAR_EN_LOCAL", hacia: "ENTREGADO", lado: ["PROVEEDOR"] },
  { id: "T16", desde: ["FACTURADO", "NO_ENTREGADO"], accion: "ENTREGAR_EN_LOCAL", hacia: "ENTREGADO_PARCIAL", lado: ["PROVEEDOR"] },
  // T17: se anula el pedido (NC o devolución por el total)
  { id: "T17", desde: ["FACTURADO", "NO_ENTREGADO"], accion: "ANULAR", hacia: "ANULADO", lado: ["PROVEEDOR"] },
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
  // SPEC-PROV-009 (D14 y D16): la diferencia de la recepción no cambia el estado del pedido
  "DIFERENCIA_INFORMADA",
  "ACEPTAR_DIFERENCIA",
  "RECHAZAR_DIFERENCIA",
];

/**
 * D19: acciones que la tienda ve en "Mis pedidos" (enviado, aceptado, rechazado,
 * facturado, fecha de entrega, en reparto, entregado, no entregado, anulado y cobro
 * registrado, más la cancelación que ella misma hizo). El resto es solo del proveedor.
 * SPEC-PROV-009 (D23) suma la recepción confirmada y el ciclo de la diferencia.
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
  "RECEPCION_CONFIRMADA",
  "DIFERENCIA_INFORMADA",
  "ACEPTAR_DIFERENCIA",
  "RECHAZAR_DIFERENCIA",
]);

/** ¿El evento de esta acción lo ve la tienda? (D19) */
export function esVisibleParaTienda(accion: AccionPedidoB2B): boolean {
  return VISIBLES_PARA_LA_TIENDA.has(accion);
}

export const MENSAJE_YA_ENTREGADO = "Ya se entregó: se factura o se deshace la entrega";

/**
 * 400 si el preventista ya lo entregó en el momento (SPEC-CALLE-002 D9, PD6): no se cancela, no se
 * rechaza, no se le agrega ni cambia la forma de entrega.
 */
export function exigirSinEntregar(pedido: { EntregadoEnCalle?: boolean }): void {
  if (pedido.EntregadoEnCalle) {
    throw createError.validation(MENSAJE_YA_ENTREGADO, { codigo: "YA_ENTREGADO" });
  }
}

const ACCIONES_SIN_ENTREGAR: readonly AccionPedidoB2B[] = ["CANCELAR", "RECHAZAR"];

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
  ARMAR_CARGA: "armar en una carga",
  QUITAR_DE_CARGA: "quitar de la carga",
  DESHACER_ENTREGA: "deshacer la entrega",
  ENTREGAR_PARCIAL: "entregar parcialmente",
  NO_ENTREGAR: "marcar como no entregado",
  ENTREGAR_EN_LOCAL: "entregar en el local",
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
  EN_REPARTO: "En reparto",
  ENTREGADO: "Entregado",
  ENTREGADO_PARCIAL: "Entregado parcial",
  NO_ENTREGADO: "No entregado",
  ANULADO: "Anulado",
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

/** Todas las filas de la tabla para un estado de origen y una acción (más de una si la acción tiene varios destinos). */
export function buscarTransiciones(
  desde: EstadoPedidoB2B | null,
  accion: AccionPedidoB2B,
): Transicion[] {
  return TRANSICIONES.filter(
    (t) =>
      t.accion === accion &&
      (desde === null ? t.desde === null : t.desde !== null && t.desde.includes(desde)),
  );
}

/**
 * Fila de la tabla para un estado de origen y una acción, o `undefined` si no hay.
 * Si la acción tiene varios destinos, `hacia` elige cuál; sin él devuelve el primero.
 */
export function buscarTransicion(
  desde: EstadoPedidoB2B | null,
  accion: AccionPedidoB2B,
  hacia?: EstadoPedidoB2B,
): Transicion | undefined {
  const filas = buscarTransiciones(desde, accion);
  return hacia ? filas.find((t) => t.hacia === hacia) : filas[0];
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
  /**
   * Estado de destino. Obligatorio solo si la acción tiene más de un destino desde el estado
   * actual: `QUITAR_DE_CARGA` (T12: el estado anterior, `FACTURADO` o `NO_ENTREGADO`) y
   * `ENTREGAR_EN_LOCAL` (T16: `ENTREGADO` o `ENTREGADO_PARCIAL`). Si no es uno de los destinos
   * de la tabla, es un error de programación (500).
   */
  hacia?: EstadoPedidoB2B;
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
 * 2. Busca la fila para (estado actual, acción, destino); si no hay, 409 "El pedido está X: no se puede Y".
 *    Con varios destinos posibles (T12, T16), el llamador pasa `hacia`.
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
    select: { Estado: true, ProveedorTenantId: true, EntregadoEnCalle: true, Origen: true },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  if (ACCIONES_SIN_ENTREGAR.includes(accion) && pedido.Estado === "PENDIENTE") exigirSinEntregar(pedido);
  // T10 es solo de lo que el preventista entregó en el momento
  if (accion === "DESHACER_ENTREGA" && pedido.Estado === "PENDIENTE" && !pedido.EntregadoEnCalle) {
    throw errorTransicion(pedido.Estado, accion);
  }
  // T8 o T9, según ya esté entregado; T10, según sea una autoventa
  let hacia = args.hacia;
  if (accion === "FACTURAR") hacia ??= pedido.EntregadoEnCalle ? "ENTREGADO" : "FACTURADO";
  if (accion === "DESHACER_ENTREGA" && pedido.Estado === "PENDIENTE") {
    hacia ??= pedido.Origen === "AUTOVENTA" ? "CANCELADO" : "PENDIENTE";
  }

  const filas = buscarTransiciones(pedido.Estado, accion);
  if (filas.length === 0) throw errorTransicion(pedido.Estado, accion);
  const destinos = filas.map((t) => t.hacia).join(", ");
  if (!hacia && filas.length > 1) {
    throw createError.internal(`${accion} tiene varios destinos (${destinos}): indicá \`hacia\``);
  }
  const transicion = hacia ? filas.find((t) => t.hacia === hacia) : filas[0];
  if (!transicion) {
    throw createError.internal(`${accion} no lleva a ${hacia}: los destinos son ${destinos}`);
  }
  if (!transicion.lado.includes(tenantLado)) {
    throw createError.forbidden("Esta acción no corresponde a este lado del pedido");
  }

  const { count } = await tx.pedidoB2B.updateMany({
    // La entrega en el momento no cambia el estado: también tiene que seguir como se leyó
    where: {
      Id: pedidoId,
      ...filtroTenant,
      Estado: pedido.Estado,
      EntregadoEnCalle: pedido.EntregadoEnCalle,
    },
    data: { ...datos, Estado: transicion.hacia },
  });
  if (count === 0) {
    // Otro usuario lo cambió entre la lectura y la escritura
    const actual = await tx.pedidoB2B.findFirst({
      where: { Id: pedidoId, ...filtroTenant },
      select: { Estado: true, EntregadoEnCalle: true },
    });
    if (!actual) throw createError.notFound("Pedido no encontrado");
    if (actual.EntregadoEnCalle !== pedido.EntregadoEnCalle) {
      throw createError.conflict("El pedido cambió: volvé a abrirlo", { estado: actual.Estado, accion });
    }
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
      // Que el pedido se canceló lo ve siempre, también al deshacer una autoventa
      VisibleTienda: esVisibleParaTienda(accion) || transicion.hacia === "CANCELADO",
    },
  });

  return { transicion, estadoAnterior: pedido.Estado, estadoNuevo: transicion.hacia };
}

/** Cómo nace un pedido. */
type AccionAlta = "ENVIAR" | "CREAR_INTERNO" | "AUTOVENTA" | "ENVIAR_A_ENTREGAS";

/** Estado con el que nace un pedido (T1 a T4). */
export function estadoInicial(
  accion: AccionAlta,
  enRevision: boolean,
): EstadoPedidoB2B {
  if (enRevision && accion !== "ENVIAR") {
    throw createError.internal("Solo un pedido enviado puede ir a revisión");
  }
  const fila = TRANSICIONES.find(
    (t) => t.desde === null && t.accion === accion && (t.hacia === "EN_REVISION") === enRevision,
  );
  if (!fila) throw createError.internal(`No hay estado inicial para ${accion}`);
  return fila.hacia;
}

export interface CrearPedidoArgs extends DatosEvento {
  /** Cómo se envía: `ENVIAR` (tienda o preventista), `CREAR_INTERNO` (administración), `AUTOVENTA` (ya entregada) o `ENVIAR_A_ENTREGAS` (factura del POS, ya facturada). */
  accion: AccionAlta;
  /** `true` si hay un motivo de revisión (T1); `false` si queda pendiente (T2). */
  enRevision: boolean;
  /** Campos del pedido, con sus renglones si hace falta. Sin `Estado`: lo fija la tabla. */
  datos: Omit<Prisma.PedidoB2BUncheckedCreateInput, "Estado">;
}

/**
 * Alta de un pedido (T1 a T4): el estado inicial sale de la tabla y el evento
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
