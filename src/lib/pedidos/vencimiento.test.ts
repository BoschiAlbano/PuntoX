/**
 * Tests del vencimiento de la reserva (SPEC-PROV-006, T03): cálculo en hora Argentina,
 * selección, liberación idempotente y volver a reservar. Con Prisma mockeado y la hora fijada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { reservarHasta, liberar, bloquearArticulosParaReserva } = vi.hoisted(() => ({
  reservarHasta: vi.fn(),
  liberar: vi.fn(),
  bloquearArticulosParaReserva: vi.fn(),
}));
vi.mock("@/lib/stock/disponible", () => ({ reservarHasta, liberar, bloquearArticulosParaReserva }));
vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));

import {
  calcularReservaVenceEn,
  liberarReservaVencida,
  liberarReservas,
  reservaVenceEn,
  seleccionarPorVencerHoy,
  seleccionarVencidas,
  volverAReservar,
} from "./vencimiento";

const PROVEEDOR = 7n;

/** Base falsa con solo lo que usa el vencimiento. */
function crearDb() {
  const db = {
    pedidoB2B: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn(),
      count: vi.fn().mockResolvedValue(1),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pedidoB2BEvento: { create: vi.fn().mockResolvedValue({}) },
    detallePedidoB2B: {
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    perfilProveedor: { findFirst: vi.fn().mockResolvedValue({ DiasVigenciaReserva: 3 }) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  return db;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  reservarHasta.mockImplementation(async (_tx, p: { cantidad: number }) => p.cantidad);
  liberar.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reservaVenceEn (D11, R8)", () => {
  it("vence a las 23:59:59.999 hora Argentina del día de la reserva más los días", () => {
    // 16/12 12:00 AR
    const r = reservaVenceEn(new Date("2026-12-16T15:00:00.000Z"), 3);
    expect(r?.toISOString()).toBe("2026-12-20T02:59:59.999Z"); // 19/12 23:59:59.999 AR
  });

  it("borde: reserva a las 23:30 AR (02:30 UTC del día siguiente) cuenta como el día argentino", () => {
    const r = reservaVenceEn(new Date("2026-12-17T02:30:00.000Z"), 3);
    // El día AR es el 16/12: vence el 19/12 a las 23:59:59.999 AR, no el 20/12
    expect(r?.toISOString()).toBe("2026-12-20T02:59:59.999Z");
  });

  it("borde: reserva a las 00:30 UTC es del día argentino anterior (21:30 AR)", () => {
    const r = reservaVenceEn(new Date("2026-12-16T00:30:00.000Z"), 1);
    // día AR 15/12 + 1 = 16/12 23:59:59.999 AR
    expect(r?.toISOString()).toBe("2026-12-17T02:59:59.999Z");
  });

  it("a las 00:00 AR del día siguiente ya es otro día (reserva un minuto después)", () => {
    const a = reservaVenceEn(new Date("2026-12-17T02:59:59.999Z"), 1); // 23:59:59.999 AR del 16
    const b = reservaVenceEn(new Date("2026-12-17T03:00:00.000Z"), 1); // 00:00 AR del 17
    expect(a?.toISOString()).toBe("2026-12-18T02:59:59.999Z"); // 17/12 23:59:59.999 AR
    expect(b?.toISOString()).toBe("2026-12-19T02:59:59.999Z"); // 18/12 23:59:59.999 AR
  });

  it("cruza el fin de mes y de año", () => {
    expect(reservaVenceEn(new Date("2026-12-30T15:00:00.000Z"), 3)?.toISOString()).toBe("2027-01-03T02:59:59.999Z"); // 02/01 23:59:59.999 AR
  });

  it("con 0 días no vence (null)", () => {
    expect(reservaVenceEn(new Date("2026-12-16T15:00:00.000Z"), 0)).toBeNull();
  });

  it("días inválidos: error interno", () => {
    expect(() => reservaVenceEn(new Date(), -1)).toThrow();
    expect(() => reservaVenceEn(new Date(), 1.5)).toThrow();
  });
});

describe("calcularReservaVenceEn", () => {
  it("usa los días del perfil del proveedor", async () => {
    const db = crearDb();
    db.perfilProveedor.findFirst.mockResolvedValue({ DiasVigenciaReserva: 2 });
    const r = await calcularReservaVenceEn(db as never, 7, new Date("2026-12-16T15:00:00.000Z"));
    expect(db.perfilProveedor.findFirst.mock.calls[0][0].where).toEqual({ TenantId: 7n });
    expect(r?.toISOString()).toBe("2026-12-19T02:59:59.999Z");
  });

  it("con DiasVigenciaReserva 0 devuelve null", async () => {
    const db = crearDb();
    db.perfilProveedor.findFirst.mockResolvedValue({ DiasVigenciaReserva: 0 });
    expect(await calcularReservaVenceEn(db as never, 7, new Date())).toBeNull();
  });

  it("sin perfil: 409", async () => {
    const db = crearDb();
    db.perfilProveedor.findFirst.mockResolvedValue(null);
    await expect(calcularReservaVenceEn(db as never, 7, new Date())).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("selección para la tarea diaria", () => {
  it("seleccionarVencidas: PENDIENTE, sin marcar y con el vencimiento cumplido", async () => {
    const db = crearDb();
    const ahora = new Date("2026-12-16T09:00:00.000Z");
    await seleccionarVencidas(db as never, ahora);
    const arg = db.pedidoB2B.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ Estado: "PENDIENTE", ReservaVencida: false, ReservaVenceEn: { lt: ahora } });
  });

  it("seleccionarPorVencerHoy: dentro del día argentino de hoy, no vencidas", async () => {
    const db = crearDb();
    // 16/12 23:30 AR: el día AR es el 16 aunque en UTC ya sea el 17
    await seleccionarPorVencerHoy(db as never, new Date("2026-12-17T02:30:00.000Z"));
    const { where } = db.pedidoB2B.findMany.mock.calls[0][0];
    expect(where).toEqual({
      Estado: "PENDIENTE",
      ReservaVencida: false,
      ReservaVenceEn: {
        gte: new Date("2026-12-16T03:00:00.000Z"),
        lt: new Date("2026-12-17T03:00:00.000Z"),
      },
    });
  });

  it("seleccionarPorVencerHoy: con proveedor filtra por él", async () => {
    const db = crearDb();
    await seleccionarPorVencerHoy(db as never, new Date("2026-12-16T09:00:00.000Z"), 7);
    expect(db.pedidoB2B.findMany.mock.calls[0][0].where.ProveedorTenantId).toBe(7n);
  });
});

/** Pedido vencido de 2 renglones, uno con reserva y otro sin. */
function pedidoVencido() {
  return {
    Id: 55n,
    ProveedorTenantId: PROVEEDOR,
    TiendaTenantId: 3n,
    NumeroPedido: 123,
    DepositoId: 2n,
    Detalles: [
      { ArticuloId: 10n, CantidadReservada: "6.00" },
      { ArticuloId: 11n, CantidadReservada: "0.00" },
    ],
  };
}

describe("liberarReservaVencida (R5)", () => {
  const AHORA = new Date("2026-12-20T09:00:00.000Z");

  it("libera las reservas, deja los renglones en 0 y registra RESERVA_VENCIDA sin tocar el estado", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedidoVencido());

    const r = await liberarReservaVencida(db as never, 55, AHORA);

    expect(r).toEqual({
      liberado: true,
      pedidoId: 55n,
      proveedorTenantId: 7n,
      tiendaTenantId: 3n,
      numeroPedido: 123,
      numeroTexto: "PED-000123",
    });
    const upd = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.where).toEqual({ Id: 55n, Estado: "PENDIENTE", ReservaVencida: false, ReservaVenceEn: { lt: AHORA } });
    expect(upd.data).toEqual({ ReservaVencida: true });
    expect(liberar).toHaveBeenCalledTimes(1);
    expect(liberar.mock.calls[0][1]).toEqual({ tenantId: 7n, articuloId: 10n, sucursalId: 2n, cantidad: 6 });
    expect(db.detallePedidoB2B.updateMany).toHaveBeenCalledWith({ where: { PedidoId: 55n }, data: { CantidadReservada: 0 } });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7n,
      PedidoId: 55n,
      Accion: "RESERVA_VENCIDA",
      EstadoAnterior: null,
      EstadoNuevo: null,
      VisibleTienda: false,
    });
  });

  it("si otra corrida ya lo marcó (0 filas), no libera, no escribe ni registra nada", async () => {
    const db = crearDb();
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    const r = await liberarReservaVencida(db as never, 55, AHORA);
    expect(r).toEqual({ liberado: false });
    expect(db.pedidoB2B.findFirst).not.toHaveBeenCalled();
    expect(liberar).not.toHaveBeenCalled();
    expect(db.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("corrida dos veces: la primera libera y la segunda no (libera una)", async () => {
    const db = crearDb();
    db.pedidoB2B.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    db.pedidoB2B.findFirst.mockResolvedValue(pedidoVencido());

    const a = await liberarReservaVencida(db as never, 55, AHORA);
    const b = await liberarReservaVencida(db as never, 55, AHORA);

    expect([a.liberado, b.liberado]).toEqual([true, false]);
    expect(liberar).toHaveBeenCalledTimes(1);
    expect(db.pedidoB2BEvento.create).toHaveBeenCalledTimes(1);
  });

  it("usa la hora actual si no se pasa `ahora`", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const db = crearDb();
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await liberarReservaVencida(db as never, 55);
    expect(db.pedidoB2B.updateMany.mock.calls[0][0].where.ReservaVenceEn).toEqual({
      lt: new Date("2026-12-21T12:00:00.000Z"),
    });
  });
});

describe("liberarReservas", () => {
  it("sin nada reservado no libera ni escribe", async () => {
    const db = crearDb();
    const huboReserva = await liberarReservas(db as never, {
      Id: 1n,
      ProveedorTenantId: PROVEEDOR,
      DepositoId: 2n,
      Detalles: [{ ArticuloId: 10n, CantidadReservada: "0.00" }],
    });
    expect(huboReserva).toBe(false);
    expect(liberar).not.toHaveBeenCalled();
    expect(db.detallePedidoB2B.updateMany).not.toHaveBeenCalled();
  });
});

describe("volverAReservar (D13)", () => {
  const PARAMS = { pedidoId: 55, tenantId: 7, usuarioId: 40 };
  const AHORA = new Date("2026-12-21T15:00:00.000Z"); // 12:00 AR del 21/12

  function pedido(cambios: Record<string, unknown> = {}) {
    return {
      Id: 55n,
      Estado: "PENDIENTE",
      ReservaVencida: true,
      NumeroPedido: 123,
      DepositoId: 2n,
      Detalles: [
        { Id: 900n, ArticuloId: 10n, DescripcionSnapshot: "Coca-Cola", CantidadPedida: "10.00", Articulo: { DescuentaStock: true } },
        { Id: 901n, ArticuloId: 11n, DescripcionSnapshot: "Servicio", CantidadPedida: "2.00", Articulo: { DescuentaStock: false } },
      ],
      ...cambios,
    };
  }

  beforeEach(() => {
    vi.setSystemTime(AHORA);
  });

  it("SPEC-PROV-011: bloquea todos los artículos (también los que no descuentan) antes de reservar; con uno de baja, 409", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido());
    await volverAReservar(db as never, PARAMS);
    expect(bloquearArticulosParaReserva.mock.calls[0][1]).toBe(7n);
    expect(bloquearArticulosParaReserva.mock.calls[0][2]).toEqual([10n, 11n]);
    expect(bloquearArticulosParaReserva.mock.invocationCallOrder[0]).toBeLessThan(
      reservarHasta.mock.invocationCallOrder[0],
    );

    reservarHasta.mockClear();
    bloquearArticulosParaReserva.mockRejectedValueOnce(new Error("dado de baja"));
    const db2 = crearDb();
    db2.pedidoB2B.findFirst.mockResolvedValue(pedido());
    await expect(volverAReservar(db2 as never, PARAMS)).rejects.toThrow("dado de baja");
    expect(reservarHasta).not.toHaveBeenCalled();
  });

  it("reserva lo que alcance, fija el vencimiento nuevo, apaga ReservaVencida y registra el evento", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido());
    reservarHasta.mockResolvedValue(6);

    const r = await volverAReservar(db as never, PARAMS);

    // lock de la fila
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({
      id: 55,
      numeroTexto: "PED-000123",
      hayAReponer: true,
      reservaVenceEn: new Date("2026-12-25T02:59:59.999Z"), // 24/12 23:59:59.999 AR
    });
    expect(r.renglones).toEqual([
      { articuloId: 10, descripcion: "Coca-Cola", cantidad: 10, reservada: 6, aReponer: 4 },
      { articuloId: 11, descripcion: "Servicio", cantidad: 2, reservada: 0, aReponer: 0 },
    ]);
    // solo reserva el artículo que descuenta stock
    expect(reservarHasta).toHaveBeenCalledTimes(1);
    expect(reservarHasta.mock.calls[0][1]).toEqual({ tenantId: 7n, articuloId: 10n, sucursalId: 2n, cantidad: 10 });
    expect(db.detallePedidoB2B.update).toHaveBeenCalledTimes(1);
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({ where: { Id: 900n }, data: { CantidadReservada: 6 } });

    const upd = db.pedidoB2B.updateMany.mock.calls[0][0];
    expect(upd.where).toEqual({ Id: 55n, ProveedorTenantId: 7n, Estado: "PENDIENTE", ReservaVencida: true });
    expect(upd.data).toEqual({
      FechaReserva: AHORA,
      ReservaVenceEn: new Date("2026-12-25T02:59:59.999Z"),
      ReservaVencida: false,
    });
    expect(db.pedidoB2BEvento.create.mock.calls[0][0].data).toMatchObject({
      TenantId: 7n,
      PedidoId: 55n,
      Accion: "VOLVER_A_RESERVAR",
      UsuarioId: 40,
      EstadoNuevo: null,
      Detalle: "Sin reserva (a reponer): 4 de Coca-Cola",
      VisibleTienda: false,
    });
  });

  it("con stock de sobra no queda nada a reponer", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido());
    const r = await volverAReservar(db as never, PARAMS);
    expect(r.hayAReponer).toBe(false);
    expect(r.renglones[0]).toMatchObject({ reservada: 10, aReponer: 0 });
  });

  it("con DiasVigenciaReserva en 0 el vencimiento nuevo es null", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido());
    db.perfilProveedor.findFirst.mockResolvedValue({ DiasVigenciaReserva: 0 });
    const r = await volverAReservar(db as never, PARAMS);
    expect(r.reservaVenceEn).toBeNull();
    expect(db.pedidoB2B.updateMany.mock.calls[0][0].data.ReservaVenceEn).toBeNull();
  });

  it("pedido de otro comercio: 404 y no escribe", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(null);
    await expect(volverAReservar(db as never, PARAMS)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.pedidoB2B.findFirst.mock.calls[0][0].where).toEqual({ Id: 55n, ProveedorTenantId: 7n });
    expect(reservarHasta).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });

  it("si la reserva no está vencida: 409 y no reserva nada", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido({ ReservaVencida: false }));
    await expect(volverAReservar(db as never, PARAMS)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("no está vencida"),
    });
    expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
    expect(reservarHasta).not.toHaveBeenCalled();
  });

  it.each(["EN_REVISION", "FACTURADO", "RECHAZADO", "CANCELADO"] as const)(
    "pedido %s: 409 con el estado y no reserva nada",
    async (estado) => {
      const db = crearDb();
      db.pedidoB2B.findFirst.mockResolvedValue(pedido({ Estado: estado, ReservaVencida: true }));
      await expect(volverAReservar(db as never, PARAMS)).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringMatching(/^El pedido está [a-záéíóú ]+: no se puede volver a reservar$/),
      });
      expect(db.pedidoB2B.updateMany).not.toHaveBeenCalled();
      expect(reservarHasta).not.toHaveBeenCalled();
      expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
    },
  );

  it("si la actualización condicional no toca filas: 409 sin reservar ni registrar", async () => {
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue(pedido());
    db.pedidoB2B.updateMany.mockResolvedValue({ count: 0 });
    await expect(volverAReservar(db as never, PARAMS)).rejects.toMatchObject({ statusCode: 409 });
    expect(reservarHasta).not.toHaveBeenCalled();
    expect(db.pedidoB2BEvento.create).not.toHaveBeenCalled();
  });
});

describe("cantidades a 3 decimales (SPEC-STOCK-002)", () => {
  it("volver a reservar: lo que falta queda a reponer con sus 3 decimales", async () => {
    vi.setSystemTime(new Date("2026-12-21T15:00:00.000Z"));
    const db = crearDb();
    db.pedidoB2B.findFirst.mockResolvedValue({
      Id: 55n,
      Estado: "PENDIENTE",
      ReservaVencida: true,
      NumeroPedido: 123,
      DepositoId: 2n,
      Detalles: [
        { Id: 900n, ArticuloId: 10n, DescripcionSnapshot: "Queso", CantidadPedida: "1.000", Articulo: { DescuentaStock: true } },
      ],
    });
    reservarHasta.mockResolvedValue(0.645);

    const r = await volverAReservar(db as never, { pedidoId: 55, tenantId: 7, usuarioId: 40 });

    expect(r.renglones[0]).toMatchObject({ cantidad: 1, reservada: 0.645, aReponer: 0.355 });
    expect(db.detallePedidoB2B.update).toHaveBeenCalledWith({
      where: { Id: 900n },
      data: { CantidadReservada: 0.645 },
    });
  });

  it("liberar devuelve al stock exactamente lo reservado", async () => {
    liberar.mockClear();
    const db = crearDb();

    await liberarReservas(db as never, {
      Id: 1n,
      ProveedorTenantId: PROVEEDOR,
      DepositoId: 2n,
      Detalles: [{ ArticuloId: 10n, CantidadReservada: "0.355" }],
    });

    expect(liberar.mock.calls[0][1]).toMatchObject({ articuloId: 10n, cantidad: 0.355 });
  });
});
