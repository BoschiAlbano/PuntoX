/**
 * Vencimiento de la reserva del pedido B2B (SPEC-PROV-006, D11 a D13, R5, R8).
 *
 * - `reservaVenceEn()`: las 23:59:59.999 (hora Argentina) del día de la reserva más los días.
 * - `calcularReservaVenceEn()`: lo mismo con los `DiasVigenciaReserva` del perfil del proveedor.
 * - `seleccionarVencidas()` y `seleccionarPorVencerHoy()`: lo que mira la tarea diaria.
 * - `liberarReservaVencida()`: libera la reserva de un pedido vencido, una sola vez (R5).
 * - `volverAReservar()`: el proveedor reserva de nuevo lo que alcance (D13).
 * - `liberarReservas()`: devuelve al depósito lo reservado de cada renglón (lo usan también
 *   rechazar y cancelar).
 *
 * Nada de acá cambia `PedidoB2B.Estado`: un pedido con la reserva vencida sigue `PENDIENTE`.
 * Todas las funciones que escriben van dentro de la transacción del llamador (o abren la suya).
 */
import type { Prisma, PrismaClient } from "../../../prisma/generated/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { bloquearArticulosParaReserva, liberar, reservarHasta } from "@/lib/stock/disponible";
import { redondearCantidad } from "@/lib/stock/cantidad";
import { fechaArgentina, parseFechaHasta, rangoDiaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { registrarEventoPedido, textoEstado } from "./estado";
import { formatearNumeroPedido } from "./numero";

type Tx = Prisma.TransactionClient;

/** Cliente de Prisma que abre transacciones. */
export type DbVencimiento = Pick<PrismaClient, "$transaction">;

/** Transacciones cortas, como las del resto de los pedidos. */
const OPCIONES_TX = { timeout: 15_000, maxWait: 10_000 } as const;

// ---------------------------------------------------------------------------
// Cálculo del vencimiento
// ---------------------------------------------------------------------------

/**
 * Cuándo vence una reserva hecha en `fechaReserva` (D11, R8): las 23:59:59.999 hora
 * Argentina del día de la reserva más `dias`. Con `dias` en 0 no vence (`null`).
 * El día se cuenta en Argentina: una reserva de las 23:30 (02:30 UTC del día siguiente)
 * es del día argentino, no del UTC.
 */
export function reservaVenceEn(fechaReserva: Date, dias: number): Date | null {
  if (!Number.isInteger(dias) || dias < 0) {
    throw createError.internal(`Días de vigencia de la reserva inválidos: ${dias}`);
  }
  if (dias === 0) return null;
  return parseFechaHasta(sumarDias(fechaArgentina(fechaReserva), dias));
}

/** `reservaVenceEn()` con los `DiasVigenciaReserva` del perfil del proveedor. */
export async function calcularReservaVenceEn(
  db: Pick<Tx, "perfilProveedor">,
  proveedorTenantId: number | bigint,
  fechaReserva: Date,
): Promise<Date | null> {
  const perfil = await db.perfilProveedor.findFirst({
    where: { TenantId: BigInt(proveedorTenantId) },
    select: { DiasVigenciaReserva: true },
  });
  if (!perfil) throw createError.conflict("Este proveedor todavía no está listo para recibir pedidos");
  return reservaVenceEn(fechaReserva, perfil.DiasVigenciaReserva);
}

// ---------------------------------------------------------------------------
// Selección para la tarea diaria
// ---------------------------------------------------------------------------

/** Lo que necesita la tarea diaria de cada pedido para liberar y avisar. */
const SELECT_SELECCION = {
  Id: true,
  ProveedorTenantId: true,
  TiendaTenantId: true,
  NumeroPedido: true,
  ReservaVenceEn: true,
} satisfies Prisma.PedidoB2BSelect;

export type PedidoPorVencimiento = Prisma.PedidoB2BGetPayload<{ select: typeof SELECT_SELECCION }>;

/**
 * Pedidos `PENDIENTE` cuya reserva ya venció y todavía no se liberó (usa el índice
 * `[Estado, ReservaVencida, ReservaVenceEn]`). Es solo una lista: cada uno se libera después
 * con `liberarReservaVencida()`, que vuelve a comprobar todo.
 */
export function seleccionarVencidas(
  db: Pick<Tx, "pedidoB2B">,
  ahora: Date,
): Promise<PedidoPorVencimiento[]> {
  return db.pedidoB2B.findMany({
    where: { Estado: "PENDIENTE", ReservaVencida: false, ReservaVenceEn: { lt: ahora } },
    select: SELECT_SELECCION,
    orderBy: { Id: "asc" },
  });
}

/**
 * Pedidos `PENDIENTE` con la reserva vigente que vence hoy (día argentino de `ahora`,
 * R8). Con `proveedorTenantId` se limita a un proveedor.
 */
export function seleccionarPorVencerHoy(
  db: Pick<Tx, "pedidoB2B">,
  ahora: Date,
  proveedorTenantId?: number | bigint,
): Promise<PedidoPorVencimiento[]> {
  const { desde, hasta } = rangoDiaArgentina(ahora);
  return db.pedidoB2B.findMany({
    where: {
      Estado: "PENDIENTE",
      ReservaVencida: false,
      ReservaVenceEn: { gte: desde, lt: hasta },
      ...(proveedorTenantId !== undefined ? { ProveedorTenantId: BigInt(proveedorTenantId) } : {}),
    },
    select: SELECT_SELECCION,
    orderBy: { Id: "asc" },
  });
}

// ---------------------------------------------------------------------------
// Liberar
// ---------------------------------------------------------------------------

/** Lo mínimo de un pedido para devolver su reserva al depósito. */
export interface PedidoConReservas {
  Id: bigint;
  ProveedorTenantId: bigint;
  DepositoId: bigint;
  Detalles: ReadonlyArray<{ ArticuloId: bigint; CantidadReservada: unknown }>;
}

/**
 * Libera lo reservado de cada renglón y lo deja en 0 (R1). Devuelve `true` si había algo
 * reservado. Quien la llama garantiza que una sola operación libera (estado o marca
 * condicional antes).
 */
export async function liberarReservas(tx: Tx, pedido: PedidoConReservas): Promise<boolean> {
  let huboReserva = false;
  for (const d of pedido.Detalles) {
    const reservada = Number(d.CantidadReservada);
    if (reservada <= 0) continue;
    huboReserva = true;
    await liberar(tx, {
      tenantId: pedido.ProveedorTenantId,
      articuloId: d.ArticuloId,
      sucursalId: pedido.DepositoId,
      cantidad: reservada,
    });
  }
  if (huboReserva) {
    await tx.detallePedidoB2B.updateMany({
      where: { PedidoId: pedido.Id },
      data: { CantidadReservada: 0 },
    });
  }
  return huboReserva;
}

export type ResultadoLiberacion =
  | { liberado: false }
  | {
      liberado: true;
      pedidoId: bigint;
      proveedorTenantId: bigint;
      tiendaTenantId: bigint | null;
      numeroPedido: number;
      numeroTexto: string;
    };

/**
 * Libera la reserva de un pedido vencido (D11, D12, R5). Va dentro de la transacción del
 * llamador (una por pedido).
 *
 * Marca `ReservaVencida` con una actualización condicional (`PENDIENTE`, sin marcar y
 * con el vencimiento cumplido): si otra corrida ya lo hizo, o el pedido cambió, devuelve
 * `{ liberado: false }` sin tocar nada. Si la gana, libera las reservas de los renglones
 * y registra `RESERVA_VENCIDA`. El pedido sigue `PENDIENTE`.
 */
export async function liberarReservaVencida(
  tx: Tx,
  pedidoId: number | bigint,
  ahora: Date = new Date(),
): Promise<ResultadoLiberacion> {
  const id = BigInt(pedidoId);
  const { count } = await tx.pedidoB2B.updateMany({
    where: { Id: id, Estado: "PENDIENTE", ReservaVencida: false, ReservaVenceEn: { lt: ahora } },
    data: { ReservaVencida: true },
  });
  if (count === 0) return { liberado: false };

  const pedido = await tx.pedidoB2B.findFirst({
    where: { Id: id },
    select: {
      Id: true,
      ProveedorTenantId: true,
      TiendaTenantId: true,
      NumeroPedido: true,
      DepositoId: true,
      Detalles: {
        orderBy: { ArticuloId: "asc" },
        select: { ArticuloId: true, CantidadReservada: true },
      },
    },
  });
  if (!pedido) throw createError.notFound("Pedido no encontrado");

  await liberarReservas(tx, pedido);
  await registrarEventoPedido(tx, {
    pedidoId: pedido.Id,
    tenantId: pedido.ProveedorTenantId,
    accion: "RESERVA_VENCIDA",
    detalle: "Venció la reserva: se liberó la mercadería",
  });

  return {
    liberado: true,
    pedidoId: pedido.Id,
    proveedorTenantId: pedido.ProveedorTenantId,
    tiendaTenantId: pedido.TiendaTenantId,
    numeroPedido: pedido.NumeroPedido,
    numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
  };
}

// ---------------------------------------------------------------------------
// Volver a reservar (D13)
// ---------------------------------------------------------------------------

export interface ResultadoVolverAReservar {
  id: number;
  numeroTexto: string;
  /** El vencimiento nuevo; `null` si el proveedor no vence las reservas. */
  reservaVenceEn: Date | null;
  renglones: Array<{
    articuloId: number;
    descripcion: string;
    cantidad: number;
    reservada: number;
    /** Lo que no alcanzó (nunca para artículos que no descuentan stock). */
    aReponer: number;
  }>;
  hayAReponer: boolean;
}

/**
 * El proveedor vuelve a reservar un pedido `PENDIENTE` con la reserva vencida (D13).
 *
 * En una transacción, con la fila bloqueada: reserva lo que alcance de cada renglón (lo que
 * falta queda "a reponer", como al aceptar), fija `FechaReserva` en ahora, calcula el
 * vencimiento nuevo con `DiasVigenciaReserva`, apaga `ReservaVencida` y registra
 * `VOLVER_A_RESERVAR`. Si el pedido no está `PENDIENTE` o la reserva no venció, 409.
 */
export async function volverAReservar(
  db: DbVencimiento,
  params: { pedidoId: number | bigint; tenantId: number | bigint; usuarioId: number | bigint },
): Promise<ResultadoVolverAReservar> {
  const ahora = new Date();
  const pedidoId = BigInt(params.pedidoId);
  const tenantId = BigInt(params.tenantId);

  return db.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    // Bloquea la fila: dos "volver a reservar" a la vez no reservan dos veces
    await tx.$queryRaw`SELECT "Id" FROM "PedidoB2B" WHERE "Id" = ${pedidoId} AND "ProveedorTenantId" = ${tenantId} FOR UPDATE`;

    const pedido = await tx.pedidoB2B.findFirst({
      where: { Id: pedidoId, ProveedorTenantId: tenantId },
      select: {
        Id: true,
        Estado: true,
        ReservaVencida: true,
        NumeroPedido: true,
        DepositoId: true,
        Detalles: {
          orderBy: { ArticuloId: "asc" },
          select: {
            Id: true,
            ArticuloId: true,
            DescripcionSnapshot: true,
            CantidadPedida: true,
            Articulo: { select: { DescuentaStock: true } },
          },
        },
      },
    });
    if (!pedido) throw createError.notFound("Pedido no encontrado");
    if (pedido.Estado !== "PENDIENTE") {
      const texto = textoEstado(pedido.Estado);
      throw createError.conflict(
        `El pedido está ${texto.charAt(0).toLowerCase()}${texto.slice(1)}: no se puede volver a reservar`,
        { estado: pedido.Estado },
      );
    }
    if (!pedido.ReservaVencida) {
      throw createError.conflict("La reserva de este pedido no está vencida: no hace falta volver a reservar", {
        estado: pedido.Estado,
      });
    }

    const vence = await calcularReservaVenceEn(tx, tenantId, ahora);
    // Condicional: si algo cambió entre la lectura y acá (no debería, la fila está bloqueada), 409
    const { count } = await tx.pedidoB2B.updateMany({
      where: { Id: pedidoId, ProveedorTenantId: tenantId, Estado: "PENDIENTE", ReservaVencida: true },
      data: { FechaReserva: ahora, ReservaVenceEn: vence, ReservaVencida: false },
    });
    if (count === 0) {
      throw createError.conflict("El pedido cambió: no se puede volver a reservar");
    }

    // SPEC-PROV-011: lock de los artículos (los renglones ya vienen por ArticuloId ascendente);
    // un producto dado de baja frena el "volver a reservar" con 409
    await bloquearArticulosParaReserva(
      tx,
      tenantId,
      pedido.Detalles.map((d) => d.ArticuloId),
    );
    const renglones: ResultadoVolverAReservar["renglones"] = [];
    for (const d of pedido.Detalles) {
      const pedida = Number(d.CantidadPedida);
      const descuenta = d.Articulo.DescuentaStock;
      const reservada = descuenta
        ? await reservarHasta(tx, {
            tenantId,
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
        aReponer: descuenta ? Math.max(redondearCantidad(pedida - reservada), 0) : 0,
      });
    }

    const sinReserva = renglones
      .filter((r) => r.aReponer > 0)
      .map((r) => `${r.aReponer} de ${r.descripcion}`)
      .join(", ");
    await registrarEventoPedido(tx, {
      pedidoId,
      tenantId,
      accion: "VOLVER_A_RESERVAR",
      usuarioId: params.usuarioId,
      detalle: sinReserva ? `Sin reserva (a reponer): ${sinReserva}` : "Se volvió a reservar la mercadería",
    });

    return {
      id: Number(pedido.Id),
      numeroTexto: formatearNumeroPedido(pedido.NumeroPedido),
      reservaVenceEn: vence,
      renglones,
      hayAReponer: renglones.some((r) => r.aReponer > 0),
    };
  }, OPCIONES_TX);
}
