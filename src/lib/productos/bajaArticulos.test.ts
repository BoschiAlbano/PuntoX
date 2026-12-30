/**
 * Baja de artículos con control de reservas y pedidos abiertos (SPEC-PROV-011 T08).
 * Prisma mockeado: se verifica el ORDEN de las sentencias (lock de Articulo antes de leer reservas
 * y pedidos, y antes de escribir) y la regla de los 409. La concurrencia real va en
 * `bajaArticulos.concurrent.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { AppErrorClass } from "@/lib/errors/types";
import {
  darDeBajaArticulos,
  darDeBajaArticulosEnTx,
  validarBajaArticulos,
  validarSinMercaderiaEnLaCalle,
} from "./bajaArticulos";

vi.mock("@/lib/db/lock", () => ({ configurarTimeoutLocks: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const db = {
    articulo: { updateMany: vi.fn() },
    articuloStock: { findMany: vi.fn() },
    detallePedidoB2B: { findMany: vi.fn() },
    detalleTransferenciaStock: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  return { default: db };
});

type M = ReturnType<typeof vi.fn>;
const db = prisma as unknown as Record<string, Record<string, M>> & { $queryRaw: M; $transaction: M };

const TENANT = 7;
const LOCK = [
  { Id: 1n, Descripcion: "Alfajor" },
  { Id: 2n, Descripcion: "Galleta" },
  { Id: 3n, Descripcion: "Caramelo" },
];

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.$queryRaw.mockResolvedValue(LOCK);
  db.articuloStock.findMany.mockResolvedValue([]);
  db.detallePedidoB2B.findMany.mockResolvedValue([]);
  db.detalleTransferenciaStock.findMany.mockResolvedValue([]);
  db.articulo.updateMany.mockResolvedValue({ count: 3 });
});

async function fallo(p: Promise<unknown>): Promise<AppErrorClass> {
  try {
    await p;
  } catch (e) {
    return e as AppErrorClass;
  }
  throw new Error("tenía que fallar");
}

describe("validarBajaArticulos", () => {
  it("toma UN lock de Articulo (del comercio), ascendente y sin repetidos, con FOR NO KEY UPDATE", async () => {
    await validarBajaArticulos(db as never, TENANT, [3, 1n, 2, 3, 1]);

    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    const q = db.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    const sql = q.sql.replace(/\s+/g, " ");
    expect(sql).toContain('FROM "Articulo"');
    expect(sql).not.toContain('"ArticuloStock"');
    expect(sql).toContain('"TenantId" =');
    expect(sql).toContain('ORDER BY "Id" FOR NO KEY UPDATE');
    expect(q.values).toEqual([1n, 2n, 3n, 7n]); // ids únicos y ascendentes, y el comercio
  });

  it("el lock va ANTES de leer reservas y pedidos abiertos, y nada se escribe", async () => {
    await validarBajaArticulos(db as never, TENANT, [1, 2]);
    const lock = db.$queryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(db.articuloStock.findMany.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(db.detallePedidoB2B.findMany.mock.invocationCallOrder[0]);
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
  });

  it("lee reservas > 0 y pedidos EN_REVISION / PENDIENTE del proveedor, solo de los artículos bloqueados", async () => {
    await validarBajaArticulos(db as never, TENANT, [1, 2, 3]);
    expect(db.articuloStock.findMany).toHaveBeenCalledWith({
      where: { TenantId: 7n, ArticuloId: { in: [1n, 2n, 3n] }, CantidadReservada: { gt: 0 } },
      select: { ArticuloId: true, CantidadReservada: true },
    });
    expect(db.detallePedidoB2B.findMany).toHaveBeenCalledWith({
      where: {
        ArticuloId: { in: [1n, 2n, 3n] },
        Pedido: { ProveedorTenantId: 7n, Estado: { in: ["EN_REVISION", "PENDIENTE"] } },
      },
      select: { ArticuloId: true, PedidoId: true },
    });
  });

  it("409 PRODUCTOS_CON_RESERVAS con stock reservado (suma de sucursales)", async () => {
    db.articuloStock.findMany.mockResolvedValue([
      { ArticuloId: 3n, CantidadReservada: "4" },
      { ArticuloId: 3n, CantidadReservada: "1.5" },
    ]);
    const e = await fallo(validarBajaArticulos(db as never, TENANT, [1, 2, 3]));
    expect(e.statusCode).toBe(409);
    expect(e.details).toMatchObject({
      codigo: "PRODUCTOS_CON_RESERVAS",
      motivo: "PRODUCTOS_CON_RESERVAS",
      productos: [{ id: 3, descripcion: "Caramelo", reservado: 5.5 }],
      pedidos: [{ id: 3, cantidad: 0 }],
    });
  });

  it("suma las reservas de 3 decimales sin error de coma flotante (SPEC-STOCK-002)", async () => {
    db.articuloStock.findMany.mockResolvedValue([
      { ArticuloId: 3n, CantidadReservada: "0.100" },
      { ArticuloId: 3n, CantidadReservada: "0.200" },
    ]);
    await expect(validarBajaArticulos(db as never, TENANT, [3])).rejects.toMatchObject({
      details: { productos: [{ id: 3, reservado: 0.3 }] },
    });
  });

  it("409 si está en la carga de un preventista (SPEC-CALLE-002)", async () => {
    db.articuloStock.findMany.mockResolvedValue([{ ArticuloId: 3n, CantidadEnCalle: "5" }]);
    const e = await fallo(validarBajaArticulos(db as never, TENANT, [1, 3]));
    expect(e.statusCode).toBe(409);
    expect(e.details).toMatchObject({ codigo: "PRODUCTOS_EN_LA_CALLE", productos: [{ id: 3, descripcion: "Caramelo" }] });
  });

  it("lo que está en la calle no puede dejar de llevar stock; sin nada en la calle, sí", async () => {
    const articulo = { Id: 3n, Descripcion: "Caramelo" };
    await expect(validarSinMercaderiaEnLaCalle(db as never, TENANT, articulo)).resolves.toBeUndefined();
    db.articuloStock.findMany.mockResolvedValue([{ ArticuloId: 3n, CantidadEnCalle: "5" }]);
    const e = await fallo(validarSinMercaderiaEnLaCalle(db as never, TENANT, articulo));
    expect(e.statusCode).toBe(409);
    expect(e.message).toContain("Cerrá esa carga antes de cambiar cómo maneja el stock");
  });

  it("409 con un pedido abierto sin reserva (EN_REVISION o artículo sin control de stock), cuenta pedidos distintos", async () => {
    db.detallePedidoB2B.findMany.mockResolvedValue([
      { ArticuloId: 2n, PedidoId: 50n },
      { ArticuloId: 2n, PedidoId: 50n },
      { ArticuloId: 2n, PedidoId: 51n },
    ]);
    const e = await fallo(validarBajaArticulos(db as never, TENANT, [1, 2, 3]));
    expect(e.statusCode).toBe(409);
    expect(e.details).toMatchObject({
      codigo: "PRODUCTOS_CON_RESERVAS",
      productos: [{ id: 2, descripcion: "Galleta", reservado: 0 }],
      pedidos: [{ id: 2, cantidad: 2 }],
    });
  });

  it("sin reservas ni pedidos devuelve los ids bloqueados; un id de otro comercio no entra", async () => {
    db.$queryRaw.mockResolvedValue([{ Id: 2n, Descripcion: "Galleta" }]);
    expect(await validarBajaArticulos(db as never, TENANT, [2, 99])).toEqual([2n]);
    expect(db.articuloStock.findMany.mock.calls[0][0].where.ArticuloId).toEqual({ in: [2n] });
  });

  it("sin ids no consulta nada", async () => {
    expect(await validarBajaArticulos(db as never, TENANT, [])).toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("transferencias en camino (SPEC-PROV-011 T22)", () => {
  const renglon = (ArticuloId: bigint, Numero: number) => ({
    ArticuloId,
    Transferencia: { Numero, SucursalOrigen: { Nombre: "Depósito" }, SucursalDestino: { Nombre: "Centro" } },
  });

  it("consulta solo las ENVIADA del comercio: borrador, recibida y anulada no bloquean", async () => {
    await validarBajaArticulos(db as never, TENANT, [1, 2, 3]);
    expect(db.detalleTransferenciaStock.findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n,
      ArticuloId: { in: [1n, 2n, 3n] },
      Transferencia: { Estado: "ENVIADA" },
    });
  });

  it("409 con los productos y las transferencias a resolver, sin escribir nada", async () => {
    db.detalleTransferenciaStock.findMany.mockResolvedValue([renglon(2n, 14), renglon(1n, 12), renglon(2n, 12)]);
    const e = await fallo(darDeBajaArticulosEnTx(db as never, TENANT, [1, 2, 3]));
    expect(e.statusCode).toBe(409);
    expect(e.message).toContain("N° 12 (Depósito → Centro), N° 14 (Depósito → Centro)");
    expect(e.details).toMatchObject({
      codigo: "PRODUCTOS_CON_TRANSFERENCIAS",
      productos: [{ id: 1, descripcion: "Alfajor" }, { id: 2, descripcion: "Galleta" }],
      transferencias: [{ numero: 12 }, { numero: 14 }],
    });
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
  });
});

describe("darDeBajaArticulosEnTx", () => {
  it("valida y recién después escribe EstaEliminado = true (solo de los bloqueados, del comercio)", async () => {
    db.articulo.updateMany.mockResolvedValue({ count: 3 });
    const n = await darDeBajaArticulosEnTx(db as never, TENANT, [3, 1, 2]);
    expect(n).toBe(3);
    expect(db.articulo.updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 2n, 3n] }, TenantId: 7n, EstaEliminado: false },
      data: { EstaEliminado: true },
    });
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(db.articulo.updateMany.mock.invocationCallOrder[0]);
    expect(db.articuloStock.findMany.mock.invocationCallOrder[0]).toBeLessThan(
      db.articulo.updateMany.mock.invocationCallOrder[0],
    );
  });

  it("con reservas: 409 y NO escribe", async () => {
    db.articuloStock.findMany.mockResolvedValue([{ ArticuloId: 1n, CantidadReservada: "2" }]);
    const e = await fallo(darDeBajaArticulosEnTx(db as never, TENANT, [1]));
    expect(e.statusCode).toBe(409);
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
  });

  it("con pedido abierto: 409 y NO escribe", async () => {
    db.detallePedidoB2B.findMany.mockResolvedValue([{ ArticuloId: 1n, PedidoId: 9n }]);
    const e = await fallo(darDeBajaArticulosEnTx(db as never, TENANT, [1]));
    expect(e.statusCode).toBe(409);
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
  });
});

describe("darDeBajaArticulos (transacción propia)", () => {
  it("abre la transacción, fija lock_timeout antes de cualquier lock y da de baja", async () => {
    db.$queryRaw.mockResolvedValue([{ Id: 1n, Descripcion: "Alfajor" }]);
    db.articulo.updateMany.mockResolvedValue({ count: 1 });
    const n = await darDeBajaArticulos(TENANT, [1]);
    expect(n).toBe(1);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(configurarTimeoutLocks).mock.invocationCallOrder[0]).toBeLessThan(
      db.$queryRaw.mock.invocationCallOrder[0],
    );
  });
});
