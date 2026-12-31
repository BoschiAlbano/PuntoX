/**
 * Alta y cambios del pedido B2B (SPEC-PROV-005, D4 a D12, D14, D17, R1 a R5, R11, PD5).
 *
 * Cada función abre UNA transacción y ahí adentro hace todo: valida, toma el número,
 * reserva o libera stock (R1) y cambia el estado con `transicionarPedido()` (D18).
 * Los avisos (`notificarAdministradores`) salen DESPUÉS del commit: nunca hacen fallar
 * el pedido ni se mandan por un pedido que se deshizo.
 *
 * - `enviarPedido()`: la tienda envía el carrito (T1 o T2).
 * - `crearPedidoInterno()`: el proveedor carga un pedido (T2); con `validar` solo avisa.
 * - `crearPedidoPreventista()`: el preventista en la calle (T1 o T2), dentro de la transacción de
 *   `src/lib/calle/pedido.ts`.
 * - `crearPedidoAutoventa()`: la venta desde el vehículo, que nace entregada (T3), dentro de la
 *   transacción de `src/lib/calle/autoventa.ts`.
 * - `aceptarPedido()`, `rechazarPedido()`: el proveedor (T5, T6).
 * - `cancelarPedido()`: la tienda (T7).
 * - `cambiarFormaEntrega()`: el proveedor, un hecho sin cambio de estado (D17).
 *
 * Donde se fija `FechaReserva` se fija también `ReservaVenceEn` (SPEC-PROV-006, D11).
 * La fecha de entrega y la zona (SPEC-PROV-007, D8, D11, D12) se calculan en el servidor, dentro
 * de la transacción, con `fechaParaPedido()` (al enviar y al cargar un interno) y se corren con
 * `correrFechaSiHaceFalta()` (al cambiar la forma de entrega y al aceptar).
 *
 * Las promociones (SPEC-PROV-013) se calculan con el resto del pedido; el tope total se descuenta al
 * final de la transacción y vuelve al cancelar o rechazar (`topePromocion.ts`).
 *
 * No se re-exporta desde `index.ts`: depende de la base y de las notificaciones; lo
 * importan directo las rutas.
 */
import type {
  CondicionPagoPedido,
  EstadoPedidoB2B,
  FormaEntregaPedido,
  MotivoRevisionPedido,
  Prisma,
  PrismaClient,
} from "../../../prisma/generated/prisma";
import { resolverCobrosDelPedido } from "@/lib/cuentaCorriente";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass, createError, ErrorCode } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { correrFechaSiHaceFalta, fechaParaPedido } from "@/lib/reparto/contexto";
import { redondearCantidad } from "@/lib/stock/cantidad";
import {
  bloquearArticulosParaReserva,
  disponibleParaVenta,
  liberar,
  reservar,
  reservarHasta,
} from "@/lib/stock/disponible";
import {
  CODIGO_MONTO_MINIMO,
  contextoInterno,
  contextoTienda,
  evaluarPedido,
  lanzarErrorDePedido,
  nombreDelProveedor,
  textoStockInsuficiente,
  totalDeRenglones,
  tramosParaMostrar,
  type ContextoPedido,
  type DbCarrito,
  type ErrorPedido,
  type Evaluacion,
  type RenglonArmado,
  type RenglonEntrada,
  type TramoValidado,
} from "./carrito";
import {
  buscarTransicion,
  crearPedidoConEstadoInicial,
  exigirSinEntregar,
  registrarEventoPedido,
  textoEstado,
  transicionarPedido,
} from "./estado";
import { formatearNumeroPedido, formatearPesos, tomarNumeroPedido } from "./numero";
import { descontarTope, devolverTope, type UsoDePromocion } from "./topePromocion";
import { calcularReservaVenceEn, liberarReservas } from "./vencimiento";

/** Cliente de Prisma que abre transacciones y lee lo que usa el armado del pedido. */
export type DbPedidos = Pick<PrismaClient, "$transaction"> & DbCarrito;

/** Transacciones cortas, como las de caja y series fiscales. */
const OPCIONES_TX = { timeout: 15_000, maxWait: 10_000 } as const;

/** Estados en los que el proveedor todavía puede cambiar la forma de entrega (D17). */
const ESTADOS_FORMA_EDITABLE: EstadoPedidoB2B[] = ["EN_REVISION", "PENDIENTE"];

/** Largo máximo de las notas y del motivo (`VarChar(500)`). */
const LARGO_TEXTO = 500;

type Tx = Prisma.TransactionClient;

/** El estado como se lee en una frase ("pendiente"), igual que los 409 de `estado.ts`. */
export function estadoEnFrase(estado: EstadoPedidoB2B): string {
  const texto = textoEstado(estado);
  return texto.charAt(0).toLowerCase() + texto.slice(1);
}

export function enTransaccion<T>(db: DbPedidos, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    return fn(tx);
  }, OPCIONES_TX);
}

/** Texto opcional recortado; vacío es `null`. */
function textoOpcional(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  return limpio ? limpio.slice(0, LARGO_TEXTO) : null;
}

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------

export interface RenglonCreado {
  articuloId: number;
  descripcion: string;
  cantidad: number;
  /** Lo que quedó reservado en el depósito. */
  reservada: number;
  /** Lo que quedó sin reserva, "a reponer" (nunca para artículos que no descuentan stock). */
  aReponer: number;
  /** El del primer tramo, si hay una promoción con tope. */
  precioUnitario: number;
  subtotal: number;
}

export interface PedidoCreado {
  id: number;
  numero: number;
  /** `PED-000123`. */
  numeroTexto: string;
  estado: EstadoPedidoB2B;
  enRevision: boolean;
  motivoRevision: MotivoRevisionPedido | null;
  detalleRevision: string | null;
  total: number;
  montoMinimo: number;
  renglones: RenglonCreado[];
  /** `true` si algún renglón quedó "a reponer". */
  hayAReponer: boolean;
}

export interface AvisoPedido {
  codigo: MotivoRevisionPedido | "A_REPONER";
  texto: string;
  articuloId?: number;
}

export interface ValidacionInterna {
  /** Sin errores, el pedido se puede guardar (los avisos no lo impiden, Q3). */
  puedeGuardar: boolean;
  errores: ErrorPedido[];
  avisos: AvisoPedido[];
  renglones: Array<{
    articuloId: number;
    descripcion: string;
    cantidad: number;
    /** El del primer tramo si hay rebaja; si no, el de lista. */
    precioUnitario: number | null;
    /** SPEC-PROV-013: precio de lista, tramos de precio y lo que ahorra el cliente. */
    precioLista: number | null;
    tramos: TramoValidado[];
    ahorro: number;
    subtotal: number;
    disponible: number | null;
    aReponer: number;
    error: string | null;
  }>;
  total: number;
  montoMinimo: number;
  faltante: number;
  cliente: { id: number; nombre: string };
  /** `true` si el cliente usa PuntoX y la tienda va a ver el pedido. */
  tiendaVinculada: boolean;
}

// ---------------------------------------------------------------------------
// Reserva (R1)
// ---------------------------------------------------------------------------

/**
 * Reserva el stock de los renglones dentro de la transacción del pedido (R1).
 *
 * - Artículo que no descuenta stock: no reserva (`STOCK-11`).
 * - Con "pedir sin stock": reserva lo que haya y el resto queda "a reponer" (D4).
 * - Con lo que falta en la carga del preventista: igual, si alcanza (SPEC-CALLE-002 PQ1).
 * - Si no: todo o nada; si no alcanza, 400 con el texto de D23 y el pedido no se crea.
 *
 * Reserva en orden de artículo, para que dos pedidos simultáneos no se bloqueen entre sí.
 * Devuelve lo reservado por id de artículo.
 */
export async function reservarRenglones(
  tx: Tx,
  params: { proveedorTenantId: number; depositoId: number; armados: readonly RenglonArmado[] },
): Promise<Map<number, number>> {
  const reservados = new Map<number, number>();
  const ordenados = [...params.armados].sort((a, b) => a.articuloId - b.articuloId);

  // SPEC-PROV-011: lock de todos los artículos (también los que no reservan), ascendente y antes
  // del stock; rechaza con 409 los dados de baja
  await bloquearArticulosParaReserva(
    tx,
    params.proveedorTenantId,
    ordenados.map((r) => r.articuloId),
  );

  for (const r of ordenados) {
    if (!r.articulo?.descuentaStock) {
      reservados.set(r.articuloId, 0);
      continue;
    }
    const base = {
      tenantId: params.proveedorTenantId,
      articuloId: r.articuloId,
      sucursalId: params.depositoId,
      cantidad: r.cantidad,
    };
    if (r.permitePedirSinStock) {
      reservados.set(r.articuloId, await reservarHasta(tx, base));
      continue;
    }
    const deLaCarga = r.enCarga > 0 ? await reservarHasta(tx, base) : null;
    if (deLaCarga !== null && redondearCantidad(r.cantidad - deLaCarga) <= r.enCarga) {
      reservados.set(r.articuloId, deLaCarga);
      continue;
    }
    const resultado =
      deLaCarga === null ? await reservar(tx, base) : { alcanzo: false, reservado: deLaCarga };
    if (!resultado.alcanzo) {
      // Otro pedido se llevó el stock entre el control y la reserva: se vuelve a mirar el disponible
      const actual = await disponibleParaVenta(tx, {
        tenantId: params.proveedorTenantId,
        sucursalId: params.depositoId,
        articuloIds: [r.articuloId],
      });
      const texto = textoStockInsuficiente({
        mostrarStock: r.mostrarStock,
        // Con carga, lo recién reservado sigue siendo para este pedido
        disponible: (actual.get(r.articuloId)?.disponible ?? 0) + (deLaCarga ?? 0) + r.enCarga,
        descripcion: r.descripcion,
        nombreUnidad: r.unidad.nombre,
      });
      throw createError.validation(texto, {
        codigo: "SIN_STOCK",
        errores: [{ codigo: "SIN_STOCK", texto, articuloId: r.articuloId }],
      });
    }
    reservados.set(r.articuloId, resultado.reservado);
  }
  return reservados;
}

/** Renglones de un pedido recién armado, con lo reservado y lo que queda "a reponer". */
export function renglonesCreados(
  armados: readonly RenglonArmado[],
  reservados: ReadonlyMap<number, number>,
): RenglonCreado[] {
  return armados.map((r) => {
    const reservada = reservados.get(r.articuloId) ?? 0;
    return {
      articuloId: r.articuloId,
      descripcion: r.descripcion,
      cantidad: r.cantidad,
      reservada,
      // STOCK-11: lo que no descuenta stock nunca queda "a reponer"
      aReponer: r.articulo?.descuentaStock ? Math.max(redondearCantidad(r.cantidad - reservada), 0) : 0,
      precioUnitario: r.precioUnitario ?? 0,
      subtotal: r.subtotal,
    };
  });
}

/**
 * D11: los renglones del pedido con la foto del artículo y el precio del momento. Un artículo que
 * pasa el tope de su promoción se guarda en dos (SPEC-PROV-013, PD5): lo reservado se reparte
 * empezando por el de promoción.
 */
export function detallesDelPedido(
  armados: readonly RenglonArmado[],
  reservados: ReadonlyMap<number, number>,
): Prisma.DetallePedidoB2BUncheckedCreateWithoutPedidoInput[] {
  return armados.flatMap((r) => {
    let porRepartir = reservados.get(r.articuloId) ?? 0;
    return r.tramos.map((tramo) => {
      const reservada = Math.min(porRepartir, tramo.cantidad);
      porRepartir = redondearCantidad(porRepartir - reservada);
      return {
        ArticuloId: BigInt(r.articuloId),
        CodigoSnapshot: r.articulo?.codigo ?? 0,
        DescripcionSnapshot: r.descripcion.slice(0, 250),
        CodigoBarraSnapshot: (r.articulo?.codigoBarra ?? "").slice(0, 100),
        CodigoBarraGeneradoSnapshot: r.articulo?.codigoBarraGenerado ?? false,
        NombreUnidadVentaSnapshot: r.unidad.nombre.slice(0, 30),
        UnidadesPorBultoSnapshot: r.unidad.unidades,
        CantidadPedida: tramo.cantidad,
        CantidadReservada: reservada,
        PrecioListaSnapshot: r.precioLista,
        PrecioUnitario: tramo.precioUnitario,
        Subtotal: tramo.subtotal,
        PromocionId: tramo.promocionId === null ? null : BigInt(tramo.promocionId),
        PromocionCantidadId:
          tramo.promocionCantidadId === null ? null : BigInt(tramo.promocionCantidadId),
        PorcentajeDescuento: tramo.porcentaje,
      };
    });
  });
}

/** Unidades que el pedido lleva con cada promoción del proveedor. */
export function usosDePromocion(armados: readonly RenglonArmado[]): UsoDePromocion[] {
  return armados.flatMap((r) =>
    r.tramos.flatMap((t) =>
      t.promocionId === null
        ? []
        : [{ promocionId: t.promocionId, cantidad: t.cantidad, nombre: t.promocion?.nombre }],
    ),
  );
}

/**
 * PQ1: si el total subió desde el que mostraba el carrito, 409 `PRECIOS_CAMBIARON`. Va antes que el
 * monto mínimo y después de los demás errores, que se informan como siempre.
 */
export function controlarTotalVisto(evaluacion: Evaluacion, totalVisto: number | undefined): void {
  if (totalVisto === undefined) return;
  if (evaluacion.errores.some((e) => e.codigo !== CODIGO_MONTO_MINIMO)) return;
  if (Math.round(evaluacion.total * 100) <= Math.round(totalVisto * 100)) return;
  throw new AppErrorClass(
    ErrorCode.PRECIOS_CAMBIARON,
    `Cambiaron los precios o se agotó una promoción: el total ahora es ${formatearPesos(evaluacion.total)}. Revisá el carrito y volvé a enviarlo`,
    409,
    { totalVisto, total: evaluacion.total },
  );
}

/** Texto de "N de X, M de Y" con lo que quedó sin reserva, sumado por artículo. */
function textoSinReserva(
  renglones: ReadonlyArray<{ articuloId: number; descripcion: string; aReponer: number }>,
): string {
  const porArticulo = new Map<number, { descripcion: string; aReponer: number }>();
  for (const { articuloId, descripcion, aReponer } of renglones) {
    if (aReponer <= 0) continue;
    const previo = porArticulo.get(articuloId)?.aReponer ?? 0;
    porArticulo.set(articuloId, { descripcion, aReponer: redondearCantidad(previo + aReponer) });
  }
  return [...porArticulo.values()].map((r) => `${r.aReponer} de ${r.descripcion}`).join(", ");
}

// ---------------------------------------------------------------------------
// Guardar un pedido nuevo (tienda, interno y preventista)
// ---------------------------------------------------------------------------

interface PedidoNuevo {
  contexto: ContextoPedido;
  /** Ya sin errores. */
  evaluacion: Evaluacion;
  numero: number;
  accion: "ENVIAR" | "CREAR_INTERNO" | "AUTOVENTA";
  origen: "MARKETPLACE" | "INTERNO" | "PREVENTISTA" | "AUTOVENTA";
  enRevision: boolean;
  usuarioId: number | bigint;
  /** Quién lo tomó en la calle, con origen `PREVENTISTA` o `AUTOVENTA`. */
  preventistaUsuarioId?: number | bigint;
  tiendaTenantId: number | bigint | null;
  sucursalEntregaId: number | bigint | null;
  condicionPago: CondicionPagoPedido;
  formaEntrega: FormaEntregaPedido;
  notas?: { NotasTienda: string | null } | { NotasProveedor: string | null };
  /** Ya entregado al nacer: no reserva en el depósito ni lleva fecha de entrega. */
  entregado?: PedidoYaEntregado;
  ahora: Date;
}

/** Lo que deja la entrega de una autoventa, para guardarlo con el pedido. */
export interface PedidoYaEntregado {
  /** Lo que salió de la carga y ya quedó reservado, por artículo */
  reservados: ReadonlyMap<number, number>;
  datos: Pick<
    Prisma.PedidoB2BUncheckedCreateInput,
    "CargaPreventistaId" | "RemitoComprobanteId" | "PapelesPendientes"
  >;
  detalle: string;
}

/**
 * Reserva y guarda un pedido ya evaluado, con la foto de cada renglón, dentro de la transacción
 * del llamador. En revisión no reserva. Es el único alta con reserva: lo comparten la tienda, el
 * pedido interno y el del preventista (SPEC-CALLE-002, R2).
 */
async function guardarPedidoNuevo(tx: Tx, p: PedidoNuevo): Promise<PedidoCreado> {
  const { contexto, evaluacion, enRevision, ahora } = p;
  const proveedorTenantId = BigInt(contexto.proveedorTenantId);

  if (enRevision) {
    // SPEC-PROV-011: en revisión no se reserva, pero el producto no puede darse de baja a mitad del alta
    await bloquearArticulosParaReserva(
      tx,
      contexto.proveedorTenantId,
      evaluacion.armados.map((r) => r.articuloId),
    );
  }
  const reservados = p.entregado
    ? p.entregado.reservados
    : enRevision
      ? new Map<number, number>()
      : await reservarRenglones(tx, {
          proveedorTenantId: contexto.proveedorTenantId,
          depositoId: contexto.perfil.depositoId,
          armados: evaluacion.armados,
        });

  // SPEC-PROV-007 D3, D8, R3: la fecha y la zona las calcula el servidor (también si va a
  // revisión), con la sucursal de la tienda si hay; si no, con la localidad del cliente
  const entrega = p.entregado
    ? { fechaDb: null, zonaIdDb: null }
    : await fechaParaPedido(tx, {
        proveedorTenantId,
        sucursalEntregaId: p.sucursalEntregaId,
        personaClienteId: contexto.personaClienteId,
        formaEntrega: p.formaEntrega,
        ahora,
      });

  const detalles = detallesDelPedido(evaluacion.armados, reservados);
  const motivoRevision = enRevision ? evaluacion.revision.motivo : null;
  const detalleRevision = enRevision ? evaluacion.revision.detalle : null;
  const { pedido, estado } = await crearPedidoConEstadoInicial(tx, {
    accion: p.accion,
    enRevision,
    usuarioId: p.usuarioId,
    detalle: p.entregado?.detalle ?? detalleRevision,
    comprobanteId: p.entregado?.datos.RemitoComprobanteId,
    datos: {
      ProveedorTenantId: proveedorTenantId,
      PersonaClienteId: BigInt(contexto.personaClienteId),
      TiendaTenantId: p.tiendaTenantId === null ? null : BigInt(p.tiendaTenantId),
      SucursalEntregaId: p.sucursalEntregaId === null ? null : BigInt(p.sucursalEntregaId),
      NumeroPedido: p.numero,
      Origen: p.origen,
      DepositoId: BigInt(contexto.perfil.depositoId),
      CondicionPago: p.condicionPago,
      FormaEntrega: p.formaEntrega,
      FechaEntregaEstimada: entrega.fechaDb,
      ZonaRepartoId: entrega.zonaIdDb,
      Total: evaluacion.total,
      MontoMinimoAplicado: evaluacion.montoMinimo,
      ...p.notas,
      // El interno nunca entra en revisión (Q3)
      ...(p.accion === "ENVIAR" && {
        MotivoRevision: motivoRevision,
        DetalleRevision: detalleRevision,
      }),
      FechaReserva: enRevision ? null : ahora,
      // D11: la reserva vence a las 23:59 (hora Argentina) del día de la reserva más los días del perfil
      // Lo ya entregado no vence: la reserva sigue hasta que se facture (`STOCK-7`)
      ReservaVenceEn:
        enRevision || p.entregado
          ? null
          : await calcularReservaVenceEn(tx, proveedorTenantId, ahora),
      UsuarioCreadorId: BigInt(p.usuarioId),
      ...(p.entregado && {
        ...p.entregado.datos,
        EntregadoEnCalle: true,
        FechaEntregaCalle: ahora,
        EntregadoPorUsuarioId: BigInt(p.usuarioId),
      }),
      ...(p.preventistaUsuarioId !== undefined && {
        PreventistaUsuarioId: BigInt(p.preventistaUsuarioId),
      }),
      Detalles: {
        create: p.entregado
          ? detalles.map((d) => ({ ...d, CantidadEntregada: d.CantidadPedida }))
          : detalles,
      },
    },
  });

  // R6: al final, así la fila de la promoción queda bloqueada lo menos posible
  await descontarTope(tx, { proveedorTenantId, usos: usosDePromocion(evaluacion.armados) });

  const renglones = renglonesCreados(evaluacion.armados, reservados);
  return {
    id: Number(pedido.Id),
    numero: p.numero,
    numeroTexto: formatearNumeroPedido(p.numero),
    estado,
    enRevision,
    motivoRevision,
    detalleRevision,
    total: evaluacion.total,
    montoMinimo: evaluacion.montoMinimo,
    renglones,
    hayAReponer: renglones.some((r) => r.aReponer > 0),
  };
}

// ---------------------------------------------------------------------------
// Enviar (tienda)
// ---------------------------------------------------------------------------

export interface EnviarPedidoParams {
  /** Comercio de la sesión (la tienda). */
  tiendaTenantId: number | bigint;
  usuarioId: number | bigint;
  /** El otro comercio: solo vale con un vínculo que deje pedir. */
  proveedorId: number | bigint;
  renglones: readonly RenglonEntrada[];
  condicionPago: CondicionPagoPedido;
  sucursalEntregaId: number | bigint;
  notas?: string | null;
  formaEntrega?: FormaEntregaPedido;
  /** Total que mostraba el carrito, solo para comparar (SPEC-PROV-013, PQ1). */
  totalVisto?: number;
}

/**
 * La tienda envía su carrito (D3 a D7, D11, D12, D17).
 *
 * En una transacción: revalida todo con los datos de ese momento (vínculo, condición,
 * retiro, renglones y monto mínimo con precios del envío), toma el número, calcula los
 * motivos de revisión (R5) y crea el pedido con la foto de cada renglón. Sin motivos
 * reserva (queda `PENDIENTE`); con alguno queda `EN_REVISION` y no reserva. Avisa al
 * proveedor después del commit.
 *
 * Errores: 404 sin vínculo, 409 si el vínculo no deja pedir, 400 con el primer problema
 * (R11, condición, renglón, `MONTO_MINIMO_NO_ALCANZADO`), 409 `PRECIOS_CAMBIARON` si el total
 * subió desde `totalVisto` o si una promoción se agotó en el medio.
 */
export async function enviarPedido(db: DbPedidos, params: EnviarPedidoParams): Promise<PedidoCreado> {
  const ahora = new Date();
  const tiendaTenantId = BigInt(params.tiendaTenantId);
  const proveedorTenantId = BigInt(params.proveedorId);
  const formaEntrega = params.formaEntrega ?? "REPARTO";

  const { creado, nombreCliente } = await enTransaccion(db, async (tx) => {
    const contexto = await contextoTienda(tx, { tiendaTenantId, proveedorId: proveedorTenantId, ahora });

    // La sucursal de entrega es de la tienda de la sesión, nunca de otro comercio
    const sucursal = await tx.sucursal.findFirst({
      where: {
        Id: BigInt(params.sucursalEntregaId),
        TenantId: tiendaTenantId,
        EstaEliminado: false,
        EstaActiva: true,
      },
      select: { Id: true },
    });
    if (!sucursal) throw createError.validation("La sucursal de entrega no es válida");

    // El número toma el lock del perfil: lo que se lee después ya ve a los pedidos anteriores (R5)
    const numero = await tomarNumeroPedido(tx, proveedorTenantId);

    const evaluacion = await evaluarPedido(tx, {
      contexto,
      renglones: params.renglones,
      condicionPago: params.condicionPago,
      formaEntrega,
      modo: "TIENDA",
      ahora,
    });
    controlarTotalVisto(evaluacion, params.totalVisto);
    if (evaluacion.errores.length > 0) lanzarErrorDePedido(evaluacion.errores);

    const creado = await guardarPedidoNuevo(tx, {
      contexto,
      evaluacion,
      numero,
      accion: "ENVIAR",
      origen: "MARKETPLACE",
      enRevision: evaluacion.revision.motivo !== null,
      usuarioId: params.usuarioId,
      tiendaTenantId,
      sucursalEntregaId: params.sucursalEntregaId,
      condicionPago: params.condicionPago,
      formaEntrega,
      notas: { NotasTienda: textoOpcional(params.notas) },
      ahora,
    });
    return { creado, nombreCliente: contexto.cliente.nombre };
  });

  // D14: aviso al proveedor (pedido nuevo; en revisión, con el motivo)
  await notificarAdministradores(proveedorTenantId, {
    tipo: creado.enRevision ? "WARNING" : "INFO",
    titulo: creado.enRevision
      ? `Pedido ${creado.numeroTexto} en revisión`
      : `Pedido nuevo ${creado.numeroTexto}`,
    mensaje: creado.enRevision
      ? `${nombreCliente} envió un pedido por ${formatearPesos(creado.total)} y necesita tu revisión: ${creado.detalleRevision}`
      : `${nombreCliente} envió un pedido por ${formatearPesos(creado.total)}`,
    accionUrl: `/portal-proveedor/pedidos/${creado.id}`,
    entidadTipo: "PEDIDO_B2B",
    entidadId: String(creado.id),
  });
  return creado;
}

// ---------------------------------------------------------------------------
// Pedido interno (proveedor)
// ---------------------------------------------------------------------------

export interface CrearPedidoInternoParams {
  /** Comercio de la sesión (el proveedor). */
  proveedorTenantId: number | bigint;
  usuarioId: number | bigint;
  /** Cliente del proveedor (se valida que sea suyo). */
  clienteId: number | bigint;
  renglones: readonly RenglonEntrada[];
  condicionPago: CondicionPagoPedido;
  formaEntrega?: FormaEntregaPedido;
  notas?: string | null;
  /** `true`: devuelve los avisos y errores sin guardar nada (D10, Q3). */
  validar?: boolean;
}

export type ResultadoInterno =
  | { guardado: false; validacion: ValidacionInterna }
  | { guardado: true; pedido: PedidoCreado; avisos: AvisoPedido[] };

/** Los motivos de D7 y lo que quedaría "a reponer", como avisos (no impiden guardar). */
function avisosDeEvaluacion(
  revision: { todos: ReadonlyArray<{ motivo: MotivoRevisionPedido; detalle: string }> },
  armados: readonly RenglonArmado[],
): AvisoPedido[] {
  const avisos: AvisoPedido[] = revision.todos.map((t) => ({ codigo: t.motivo, texto: t.detalle }));
  for (const r of armados) {
    if (!r.error && r.aReponer > 0) {
      avisos.push({
        codigo: "A_REPONER",
        texto: `${r.aReponer} de ${r.descripcion} van a quedar sin reserva (a reponer)`,
        articuloId: r.articuloId,
      });
    }
  }
  return avisos;
}

/** Lo que se muestra de un pedido evaluado, sin guardarlo. */
export function validacionDe(contexto: ContextoPedido, evaluacion: Evaluacion): ValidacionInterna {
  return {
    puedeGuardar: evaluacion.errores.length === 0,
    errores: evaluacion.errores,
    avisos: avisosDeEvaluacion(evaluacion.revision, evaluacion.armados),
    renglones: evaluacion.armados.map((r) => ({
      articuloId: r.articuloId,
      descripcion: r.descripcion,
      cantidad: r.cantidad,
      precioUnitario: r.precioUnitario,
      precioLista: r.precioLista,
      tramos: tramosParaMostrar(r.tramos),
      ahorro: r.ahorro,
      subtotal: r.subtotal,
      disponible: r.disponible,
      aReponer: r.aReponer,
      // SPEC-CALLE-002 PQ1: solo si el preventista lo lleva encima
      ...(r.enCarga > 0 && { enTuCarga: r.enCarga }),
      error: r.error?.texto ?? null,
    })),
    total: evaluacion.total,
    montoMinimo: evaluacion.montoMinimo,
    faltante: evaluacion.faltante,
    cliente: { id: contexto.personaClienteId, nombre: contexto.cliente.nombre },
    tiendaVinculada: contexto.vinculo !== null,
  };
}

/**
 * El proveedor carga un pedido `INTERNO` para un cliente suyo (D10, Q3).
 *
 * Usa cualquier artículo activo por unidad (los publicados respetan su mínimo y
 * múltiplo) y respeta el monto mínimo. Nunca entra en revisión: si hay un motivo de D7
 * lo devuelve como aviso y el proveedor decide; al guardar queda `PENDIENTE` y reserva.
 * Si el cliente está vinculado, el pedido queda a nombre de esa tienda y ella lo ve.
 *
 * Con `validar: true` devuelve los errores y avisos sin guardar nada.
 */
export async function crearPedidoInterno(
  db: DbPedidos,
  params: CrearPedidoInternoParams,
): Promise<ResultadoInterno> {
  const ahora = new Date();
  const proveedorTenantId = BigInt(params.proveedorTenantId);
  const formaEntrega = params.formaEntrega ?? "REPARTO";

  if (params.validar) {
    const contexto = await contextoInterno(db, { proveedorTenantId, clienteId: params.clienteId });
    const evaluacion = await evaluarPedido(db, {
      contexto,
      renglones: params.renglones,
      condicionPago: params.condicionPago,
      formaEntrega,
      modo: "INTERNO",
      ahora,
    });
    return {
      guardado: false,
      validacion: validacionDe(contexto, evaluacion),
    };
  }

  const { creado, avisos, contexto } = await enTransaccion(db, async (tx) => {
    const contexto = await contextoInterno(tx, { proveedorTenantId, clienteId: params.clienteId });
    const numero = await tomarNumeroPedido(tx, proveedorTenantId);

    const evaluacion = await evaluarPedido(tx, {
      contexto,
      renglones: params.renglones,
      condicionPago: params.condicionPago,
      formaEntrega,
      modo: "INTERNO",
      ahora,
    });
    if (evaluacion.errores.length > 0) lanzarErrorDePedido(evaluacion.errores);

    // Q3: el interno no entra en revisión, aunque haya motivos: se avisaron antes de guardar
    const creado = await guardarPedidoNuevo(tx, {
      contexto,
      evaluacion,
      numero,
      accion: "CREAR_INTERNO",
      origen: "INTERNO",
      enRevision: false,
      usuarioId: params.usuarioId,
      tiendaTenantId: contexto.vinculo?.tiendaTenantId ?? null,
      sucursalEntregaId: contexto.vinculo?.sucursalEntregaId ?? null,
      condicionPago: params.condicionPago,
      formaEntrega,
      notas: { NotasProveedor: textoOpcional(params.notas) },
      ahora,
    });
    return { creado, avisos: avisosDeEvaluacion(evaluacion.revision, evaluacion.armados), contexto };
  });

  // D14: si el cliente usa PuntoX, la tienda ve el pedido cargado a su nombre
  if (contexto.vinculo) {
    await notificarAdministradores(BigInt(contexto.vinculo.tiendaTenantId), {
      tipo: "INFO",
      titulo: `Pedido ${creado.numeroTexto} cargado a tu nombre`,
      mensaje: `${contexto.proveedorNombre} cargó un pedido por ${formatearPesos(creado.total)}`,
      accionUrl: `/compras/marketplace/pedidos/${creado.id}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(creado.id),
    });
  }
  return { guardado: true, pedido: creado, avisos };
}

// ---------------------------------------------------------------------------
// Pedido del preventista (SPEC-CALLE-002)
// ---------------------------------------------------------------------------

export interface PedidoPreventistaParams {
  proveedorTenantId: number | bigint;
  /** El preventista de la sesión; que el cliente sea de su cartera lo controla el llamador. */
  usuarioId: number | bigint;
  clienteId: number | bigint;
  renglones: readonly RenglonEntrada[];
  condicionPago: CondicionPagoPedido;
  formaEntrega: FormaEntregaPedido;
  notas?: string | null;
  /** Total que mostraba el teléfono, solo para comparar. */
  totalVisto?: number;
}

/** Lo que vería el preventista si lo enviara ahora, sin guardar nada. */
export async function validarPedidoPreventista(
  db: DbCarrito,
  params: PedidoPreventistaParams,
): Promise<ValidacionInterna & { detalleRevision: string | null }> {
  const contexto = await contextoInterno(db, params);
  const evaluacion = await evaluarPedido(db, {
    ...params,
    contexto,
    modo: "PREVENTISTA",
    preventistaUsuarioId: params.usuarioId,
  });
  return {
    ...validacionDe(contexto, evaluacion),
    detalleRevision: evaluacion.revision.detalle,
  };
}

/**
 * Crea el pedido `PREVENTISTA` dentro de la transacción del llamador (D7, R2, R3): los artículos
 * del pedido interno, con la condición de pago, el total a la vista y la revisión del de la
 * tienda. Con un motivo queda `EN_REVISION`: el preventista no lo puede aceptar.
 */
export async function crearPedidoPreventista(tx: Tx, params: PedidoPreventistaParams) {
  const ahora = new Date();
  const contexto = await contextoInterno(tx, params);
  const numero = await tomarNumeroPedido(tx, BigInt(params.proveedorTenantId));
  const evaluacion = await evaluarPedido(tx, {
    ...params,
    contexto,
    modo: "PREVENTISTA",
    preventistaUsuarioId: params.usuarioId,
    ahora,
  });
  controlarTotalVisto(evaluacion, params.totalVisto);
  if (evaluacion.errores.length > 0) lanzarErrorDePedido(evaluacion.errores);

  const pedido = await guardarPedidoNuevo(tx, {
    contexto,
    evaluacion,
    numero,
    accion: "ENVIAR",
    origen: "PREVENTISTA",
    enRevision: evaluacion.revision.motivo !== null,
    usuarioId: params.usuarioId,
    preventistaUsuarioId: params.usuarioId,
    tiendaTenantId: contexto.vinculo?.tiendaTenantId ?? null,
    sucursalEntregaId: contexto.vinculo?.sucursalEntregaId ?? null,
    condicionPago: params.condicionPago,
    formaEntrega: params.formaEntrega,
    notas: { NotasProveedor: textoOpcional(params.notas) },
    ahora,
  });
  return { pedido, contexto };
}

// ---------------------------------------------------------------------------
// Autoventa (SPEC-CALLE-004)
// ---------------------------------------------------------------------------

export interface PedidoAutoventaParams {
  proveedorTenantId: number | bigint;
  usuarioId: number | bigint;
  clienteId: number | bigint;
  renglones: readonly RenglonEntrada[];
  /** Contado es `CONTRA_ENTREGA`, cobrado entero en el momento (D7) */
  condicionPago: "CTA_CTE" | "CONTRA_ENTREGA";
}

/** Arma la venta con los precios del cliente y lo que lleva en la carga, sin guardar nada. */
export async function evaluarAutoventa(
  db: DbCarrito,
  params: PedidoAutoventaParams,
  ahora = new Date(),
): Promise<{ contexto: ContextoPedido; evaluacion: Evaluacion }> {
  const contexto = await contextoInterno(db, params);
  const evaluacion = await evaluarPedido(db, {
    contexto,
    renglones: params.renglones,
    condicionPago: params.condicionPago,
    formaEntrega: "REPARTO",
    modo: "AUTOVENTA",
    preventistaUsuarioId: params.usuarioId,
    ahora,
  });
  return { contexto, evaluacion };
}

/**
 * Crea el pedido `AUTOVENTA`, ya entregado (T3), dentro de la transacción del llamador. Con el
 * número toma el perfil: dos ventas a la vez no usan el mismo crédito. `entregar` controla la
 * condición de pago, saca la mercadería de la carga y emite el remito.
 */
export async function crearPedidoAutoventa(
  tx: Tx,
  params: PedidoAutoventaParams,
  entregar: (contexto: ContextoPedido, evaluacion: Evaluacion) => Promise<PedidoYaEntregado>,
) {
  const ahora = new Date();
  const numero = await tomarNumeroPedido(tx, BigInt(params.proveedorTenantId));
  const { contexto, evaluacion } = await evaluarAutoventa(tx, params, ahora);
  if (evaluacion.errores.length > 0) lanzarErrorDePedido(evaluacion.errores);

  const pedido = await guardarPedidoNuevo(tx, {
    contexto,
    evaluacion,
    numero,
    accion: "AUTOVENTA",
    origen: "AUTOVENTA",
    enRevision: false,
    usuarioId: params.usuarioId,
    preventistaUsuarioId: params.usuarioId,
    tiendaTenantId: contexto.vinculo?.tiendaTenantId ?? null,
    sucursalEntregaId: contexto.vinculo?.sucursalEntregaId ?? null,
    condicionPago: params.condicionPago,
    formaEntrega: "REPARTO",
    entregado: await entregar(contexto, evaluacion),
    ahora,
  });
  return { pedido, contexto };
}

// ---------------------------------------------------------------------------
// Aceptar, rechazar y cancelar
// ---------------------------------------------------------------------------

/** Pedido con sus renglones, para reservar o liberar. */
async function leerPedidoConRenglones(
  tx: Tx,
  where: Prisma.PedidoB2BWhereInput,
) {
  const pedido = await tx.pedidoB2B.findFirst({
    where,
    select: {
      Id: true,
      Estado: true,
      NumeroPedido: true,
      ProveedorTenantId: true,
      TiendaTenantId: true,
      DepositoId: true,
      Detalles: {
        // Con dos renglones del mismo artículo, primero el de promoción
        orderBy: [{ ArticuloId: "asc" }, { Id: "asc" }],
        select: {
          Id: true,
          ArticuloId: true,
          DescripcionSnapshot: true,
          CantidadPedida: true,
          CantidadReservada: true,
          Articulo: { select: { DescuentaStock: true } },
        },
      },
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");
  return pedido;
}

export interface ResultadoAceptar {
  id: number;
  numeroTexto: string;
  estado: EstadoPedidoB2B;
  renglones: Array<{ articuloId: number; descripcion: string; cantidad: number; reservada: number; aReponer: number }>;
  hayAReponer: boolean;
}

/**
 * El proveedor acepta un pedido `EN_REVISION` (D8, Q6, T5): reserva lo disponible de
 * cada renglón y lo que falta queda "a reponer" (nunca para artículos que no descuentan
 * stock). Pasa a `PENDIENTE`. Si otro cambió el pedido antes, 409 y no se reserva nada.
 */
export async function aceptarPedido(
  db: DbPedidos,
  params: { pedidoId: number | bigint; proveedorTenantId: number | bigint; usuarioId: number | bigint },
): Promise<ResultadoAceptar> {
  const ahora = new Date();
  const proveedorTenantId = BigInt(params.proveedorTenantId);

  const { resultado, tiendaTenantId, nombreProveedor } = await enTransaccion(db, async (tx) => {
    // SPEC-CALLE-002 D12: si el preventista le está agregando artículos, espera y los lee
    await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${BigInt(params.pedidoId)} AND "ProveedorTenantId" = ${proveedorTenantId} FOR UPDATE`;
    const pedido = await leerPedidoConRenglones(tx, {
      Id: BigInt(params.pedidoId),
      ProveedorTenantId: proveedorTenantId,
    });

    const base = {
      pedidoId: pedido.Id,
      tenantId: proveedorTenantId,
      tenantLado: "PROVEEDOR" as const,
      accion: "ACEPTAR" as const,
      usuarioId: params.usuarioId,
    };
    // Antes de reservar nada: si la tabla única no lo permite, responde su 409
    if (!buscarTransicion(pedido.Estado, "ACEPTAR")) await transicionarPedido(tx, base);

    // SPEC-PROV-011: lock de los artículos (los renglones ya vienen por ArticuloId ascendente);
    // un producto dado de baja frena la aceptación con 409
    await bloquearArticulosParaReserva(
      tx,
      proveedorTenantId,
      pedido.Detalles.map((d) => d.ArticuloId),
    );
    const renglones: ResultadoAceptar["renglones"] = [];
    for (const d of pedido.Detalles) {
      const pedida = Number(d.CantidadPedida);
      const reservada = d.Articulo.DescuentaStock
        ? await reservarHasta(tx, {
            tenantId: proveedorTenantId,
            articuloId: d.ArticuloId,
            sucursalId: pedido.DepositoId,
            cantidad: pedida,
          })
        : 0;
      if (reservada > 0) {
        await tx.detallePedidoB2B.update({ where: { Id: d.Id }, data: { CantidadReservada: reservada } });
      }
      renglones.push({
        articuloId: Number(d.ArticuloId),
        descripcion: d.DescripcionSnapshot,
        cantidad: pedida,
        reservada,
        aReponer: d.Articulo.DescuentaStock ? Math.max(redondearCantidad(pedida - reservada), 0) : 0,
      });
    }

    const sinReserva = textoSinReserva(renglones);
    const reservaVenceEn = await calcularReservaVenceEn(tx, proveedorTenantId, ahora);
    await transicionarPedido(tx, {
      ...base,
      detalle: sinReserva ? `Sin reserva (a reponer): ${sinReserva}` : null,
      datos: {
        FechaReserva: ahora,
        ReservaVenceEn: reservaVenceEn,
        FechaAceptacion: ahora,
        UsuarioAceptacionId: BigInt(params.usuarioId),
      },
    });

    // SPEC-PROV-007 D12, R5: el pedido estuvo en revisión, así que la fecha guardada al enviar
    // puede haber quedado atrás: se recalcula solo para adelante (hecho FECHA_ENTREGA, sin aviso)
    await correrFechaSiHaceFalta(tx, {
      pedidoId: pedido.Id,
      proveedorTenantId,
      usuarioId: params.usuarioId,
      soloAdelante: true,
      ahora,
    });

    return {
      resultado: {
        id: Number(pedido.Id),
        numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
        estado: "PENDIENTE" as EstadoPedidoB2B,
        renglones,
        hayAReponer: renglones.some((r) => r.aReponer > 0),
      },
      tiendaTenantId: pedido.TiendaTenantId,
      nombreProveedor: await nombreDelProveedor(tx, proveedorTenantId),
    };
  });

  // D14: la tienda se entera, con lo que quedó sin reserva
  if (tiendaTenantId !== null) {
    const sinReserva = textoSinReserva(resultado.renglones);
    await notificarAdministradores(tiendaTenantId, {
      tipo: sinReserva ? "WARNING" : "SUCCESS",
      titulo: `Pedido ${resultado.numeroTexto} aceptado`,
      mensaje: sinReserva
        ? `${nombreProveedor} aceptó tu pedido. Quedó sin reserva (a reponer): ${sinReserva}`
        : `${nombreProveedor} aceptó tu pedido`,
      accionUrl: `/compras/marketplace/pedidos/${resultado.id}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(resultado.id),
    });
  }
  return resultado;
}

export interface ResultadoCambio {
  id: number;
  numeroTexto: string;
  estado: EstadoPedidoB2B;
}

/**
 * El proveedor rechaza un pedido `EN_REVISION` o `PENDIENTE` con motivo (D8, T6) y se
 * libera lo reservado de cada renglón (R1). La tienda ve el motivo.
 */
export async function rechazarPedido(
  db: DbPedidos,
  params: {
    pedidoId: number | bigint;
    proveedorTenantId: number | bigint;
    usuarioId: number | bigint;
    motivo: string;
  },
): Promise<ResultadoCambio> {
  const proveedorTenantId = BigInt(params.proveedorTenantId);
  const motivo = textoOpcional(params.motivo);
  if (!motivo) throw createError.validation("Indicá el motivo del rechazo");

  const { resultado, tiendaTenantId, nombreProveedor } = await enTransaccion(db, async (tx) => {
    await transicionarPedido(tx, {
      pedidoId: BigInt(params.pedidoId),
      tenantId: proveedorTenantId,
      tenantLado: "PROVEEDOR",
      accion: "RECHAZAR",
      usuarioId: params.usuarioId,
      detalle: motivo,
      datos: { MotivoRechazo: motivo },
    });
    // Ya cambió de estado: nadie más puede liberar ni aceptar este pedido
    const pedido = await leerPedidoConRenglones(tx, {
      Id: BigInt(params.pedidoId),
      ProveedorTenantId: proveedorTenantId,
    });
    await liberarReservas(tx, pedido);
    await devolverTope(tx, { proveedorTenantId: pedido.ProveedorTenantId, pedidoId: pedido.Id });
    await resolverCobrosDelPedido(tx, {
      tenantId: pedido.ProveedorTenantId,
      pedidoId: pedido.Id,
      facturaId: null,
    });
    return {
      resultado: {
        id: Number(pedido.Id),
        numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
        estado: "RECHAZADO" as EstadoPedidoB2B,
      },
      tiendaTenantId: pedido.TiendaTenantId,
      nombreProveedor: await nombreDelProveedor(tx, proveedorTenantId),
    };
  });

  // D14: la tienda ve el rechazo con el motivo
  if (tiendaTenantId !== null) {
    await notificarAdministradores(tiendaTenantId, {
      tipo: "ERROR",
      titulo: `Pedido ${resultado.numeroTexto} rechazado`,
      mensaje: `${nombreProveedor} rechazó tu pedido: ${motivo}`,
      accionUrl: `/compras/marketplace/pedidos/${resultado.id}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(resultado.id),
    });
  }
  return resultado;
}

/**
 * La tienda cancela un pedido suyo `EN_REVISION` o `PENDIENTE` (D9, T7, R4) y se libera
 * lo reservado. No puede editar un pedido enviado. Avisa al proveedor.
 */
export async function cancelarPedido(
  db: DbPedidos,
  params: { pedidoId: number | bigint; tiendaTenantId: number | bigint; usuarioId: number | bigint },
): Promise<ResultadoCambio> {
  const tiendaTenantId = BigInt(params.tiendaTenantId);

  const { resultado, proveedorTenantId } = await enTransaccion(db, async (tx) => {
    await transicionarPedido(tx, {
      pedidoId: BigInt(params.pedidoId),
      tenantId: tiendaTenantId,
      tenantLado: "TIENDA",
      accion: "CANCELAR",
      usuarioId: params.usuarioId,
    });
    const pedido = await leerPedidoConRenglones(tx, {
      Id: BigInt(params.pedidoId),
      TiendaTenantId: tiendaTenantId,
    });
    await liberarReservas(tx, pedido);
    await devolverTope(tx, { proveedorTenantId: pedido.ProveedorTenantId, pedidoId: pedido.Id });
    await resolverCobrosDelPedido(tx, {
      tenantId: pedido.ProveedorTenantId,
      pedidoId: pedido.Id,
      facturaId: null,
    });
    return {
      resultado: {
        id: Number(pedido.Id),
        numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
        estado: "CANCELADO" as EstadoPedidoB2B,
      },
      proveedorTenantId: pedido.ProveedorTenantId,
    };
  });

  // D14: el proveedor se entera de la cancelación
  await notificarAdministradores(proveedorTenantId, {
    tipo: "WARNING",
    titulo: `Pedido ${resultado.numeroTexto} cancelado`,
    mensaje: "La tienda canceló el pedido y se liberó la mercadería reservada",
    accionUrl: `/portal-proveedor/pedidos/${resultado.id}`,
    entidadTipo: "PEDIDO_B2B",
    entidadId: String(resultado.id),
  });
  return resultado;
}

// ---------------------------------------------------------------------------
// Forma de entrega (D17, R11)
// ---------------------------------------------------------------------------

/**
 * El proveedor cambia la forma de entrega de un pedido (D17): de reparto a retiro en el
 * local o al revés. Solo mientras el pedido no esté en una carga ni entregado (hoy,
 * `EN_REVISION` o `PENDIENTE`: otro estado, 409). `RETIRO` exige que el proveedor lo
 * ofrezca (R11, 400). No cambia el estado: deja un evento `CAMBIAR_FORMA_ENTREGA` y avisa
 * a la tienda.
 */
export async function cambiarFormaEntrega(
  db: DbPedidos,
  params: {
    pedidoId: number | bigint;
    proveedorTenantId: number | bigint;
    usuarioId: number | bigint;
    formaEntrega: FormaEntregaPedido;
  },
): Promise<ResultadoCambio & { formaEntrega: FormaEntregaPedido }> {
  const proveedorTenantId = BigInt(params.proveedorTenantId);
  const pedidoId = BigInt(params.pedidoId);

  const { resultado, tiendaTenantId } = await enTransaccion(db, async (tx) => {
    const pedido = await tx.pedidoB2B.findFirst({
      where: { Id: pedidoId, ProveedorTenantId: proveedorTenantId },
      select: {
        Id: true,
        Estado: true,
        EntregadoEnCalle: true,
        FormaEntrega: true,
        NumeroPedido: true,
        TiendaTenantId: true,
      },
    });
    if (!pedido) throw createError.notFound("Pedido no encontrado");
    if (!ESTADOS_FORMA_EDITABLE.includes(pedido.Estado)) {
      throw createError.conflict(
        `El pedido está ${estadoEnFrase(pedido.Estado)}: no se puede cambiar la forma de entrega`,
        { estado: pedido.Estado },
      );
    }
    exigirSinEntregar(pedido);
    if (pedido.FormaEntrega === params.formaEntrega) {
      throw createError.validation(
        params.formaEntrega === "RETIRO"
          ? "El pedido ya es para retirar en el local"
          : "El pedido ya es para reparto",
      );
    }
    if (params.formaEntrega === "RETIRO") {
      const perfil = await tx.perfilProveedor.findFirst({
        where: { TenantId: proveedorTenantId },
        select: { PermiteRetiro: true },
      });
      if (!perfil?.PermiteRetiro) {
        throw createError.validation("Este proveedor no ofrece retiro en el local");
      }
    }

    const { count } = await tx.pedidoB2B.updateMany({
      where: { Id: pedidoId, ProveedorTenantId: proveedorTenantId, Estado: { in: ESTADOS_FORMA_EDITABLE }, EntregadoEnCalle: pedido.EntregadoEnCalle },
      data: { FormaEntrega: params.formaEntrega },
    });
    if (count === 0) {
      throw createError.conflict("El pedido cambió de estado: no se puede cambiar la forma de entrega");
    }
    await registrarEventoPedido(tx, {
      pedidoId,
      tenantId: proveedorTenantId,
      accion: "CAMBIAR_FORMA_ENTREGA",
      usuarioId: params.usuarioId,
      detalle:
        params.formaEntrega === "RETIRO"
          ? "Cambió de reparto a retiro en el local"
          : "Cambió de retiro en el local a reparto",
    });
    // SPEC-PROV-007 D11: cambia el tipo de entrega, así que la fecha se recalcula en cualquier
    // sentido (también puede quedar sin fecha o sin zona)
    await correrFechaSiHaceFalta(tx, {
      pedidoId,
      proveedorTenantId,
      usuarioId: params.usuarioId,
      soloAdelante: false,
    });
    return {
      resultado: {
        id: Number(pedido.Id),
        numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
        estado: pedido.Estado,
        formaEntrega: params.formaEntrega,
      },
      tiendaTenantId: pedido.TiendaTenantId,
    };
  });

  // D17: la tienda recibe el aviso
  if (tiendaTenantId !== null) {
    await notificarAdministradores(tiendaTenantId, {
      tipo: "INFO",
      titulo: `Pedido ${resultado.numeroTexto}: cambió la entrega`,
      mensaje:
        resultado.formaEntrega === "RETIRO"
          ? "Ahora lo retirás en el local del proveedor"
          : "Ahora te lo llevan por reparto",
      accionUrl: `/compras/marketplace/pedidos/${resultado.id}`,
      entidadTipo: "PEDIDO_B2B",
      entidadId: String(resultado.id),
    });
  }
  return resultado;
}

export type { ContextoPedido };
export { totalDeRenglones };
