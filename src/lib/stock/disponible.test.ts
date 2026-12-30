import { describe, expect, it, vi } from "vitest";
import {
  comprometido,
  descontarDisponible,
  disponible,
  disponibleParaVenta,
  bloquearArticulosParaReserva,
  liberar,
  reservar,
  reservarHasta,
  type DbStock,
  type TxStock,
} from "./disponible";

/** Une las partes de un template tag de `$executeRaw`/`$queryRaw` en un solo texto. */
function sql(llamada: unknown[]): string {
  return (llamada[0] as string[]).join("?").replace(/\s+/g, " ").trim();
}

function valores(llamada: unknown[]): unknown[] {
  return llamada.slice(1);
}

/** ¿La consulta es el lock `FOR SHARE` de `Articulo` (SPEC-PROV-011)? Llega como `Prisma.sql`. */
function esLockArticulo(q: unknown): boolean {
  return typeof q === "object" && q !== null && String((q as { sql?: string }).sql).includes('FROM "Articulo"');
}

function armarTx(opts: {
  descuentaStock?: boolean | null;
  filasActualizadas?: number;
  reservado?: string | null;
  /** El artículo está dado de baja (`EstaEliminado`). */
  eliminado?: boolean;
}) {
  const articuloFindFirst = vi.fn().mockResolvedValue(
    opts.descuentaStock === null ? null : { DescuentaStock: opts.descuentaStock ?? true },
  );
  const executeRaw = vi.fn().mockResolvedValue(opts.filasActualizadas ?? 1);
  // Todas las llamadas (lock y UPDATE) pasan por `queryRaw`; el lock devuelve la fila del artículo
  const queryRaw = vi.fn().mockImplementation(async (q: unknown) =>
    esLockArticulo(q)
      ? [{ Id: 11n, Descripcion: "Coca-Cola", EstaEliminado: opts.eliminado ?? false }]
      : opts.reservado == null
        ? []
        : [{ Reservado: opts.reservado }],
  );
  const tx = {
    articulo: { findFirst: articuloFindFirst },
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
  } as unknown as TxStock;
  return { tx, articuloFindFirst, executeRaw, queryRaw };
}

/** Llamadas a `$queryRaw` que NO son el lock del artículo (el UPDATE de reserva). */
const llamadasDeReserva = (queryRaw: { mock: { calls: unknown[][] } }) =>
  queryRaw.mock.calls.filter((c) => !esLockArticulo(c[0]));

const base = { tenantId: 7, articuloId: 11, sucursalId: 3, cantidad: 4 };

describe("disponible", () => {
  it("es Stock menos CantidadReservada", () => {
    expect(disponible({ Stock: "10.00", CantidadReservada: "3.50" })).toBe(6.5);
  });

  it("sin fila es 0", () => {
    expect(disponible(null)).toBe(0);
    expect(disponible(undefined)).toBe(0);
  });

  it("sin CantidadReservada es el stock", () => {
    expect(disponible({ Stock: 8 })).toBe(8);
  });

  it("puede ser negativo si se bajó el stock por debajo de lo comprometido (D15)", () => {
    expect(disponible({ Stock: 2, CantidadReservada: 10 })).toBe(-8);
  });
});

describe("disponibleParaVenta", () => {
  function armarDb(
    articulos: {
      Id: bigint;
      DescuentaStock: boolean;
      PermiteStockNegativo: boolean;
    }[],
    filas: { ArticuloId: bigint; Stock: string; CantidadReservada: string }[],
  ) {
    const articuloFindMany = vi.fn().mockResolvedValue(articulos);
    const stockFindMany = vi.fn().mockResolvedValue(filas);
    const db = {
      articulo: { findMany: articuloFindMany },
      articuloStock: { findMany: stockFindMany },
    } as unknown as DbStock;
    return { db, articuloFindMany, stockFindMany };
  }

  it("calcula el disponible por artículo y filtra por comercio y sucursal", async () => {
    const { db, articuloFindMany, stockFindMany } = armarDb(
      [
        { Id: 1n, DescuentaStock: true, PermiteStockNegativo: false },
        { Id: 2n, DescuentaStock: true, PermiteStockNegativo: true },
      ],
      [{ ArticuloId: 1n, Stock: "10.00", CantidadReservada: "4.00" }],
    );
    const r = await disponibleParaVenta(db, {
      tenantId: 7,
      sucursalId: 3,
      articuloIds: [1, 2, 1],
    });

    expect(r.get(1)).toMatchObject({
      stock: 10,
      reservado: 4,
      disponible: 6,
      controlaStock: true,
      permiteStockNegativo: false,
    });
    // Sin fila de stock: disponible 0.
    expect(r.get(2)).toMatchObject({ stock: 0, reservado: 0, disponible: 0, permiteStockNegativo: true });
    expect(articuloFindMany.mock.calls[0][0].where).toEqual({
      Id: { in: [1n, 2n] },
      TenantId: 7n,
    });
    expect(stockFindMany.mock.calls[0][0].where).toEqual({
      ArticuloId: { in: [1n, 2n] },
      SucursalId: 3n,
      TenantId: 7n,
    });
  });

  it("con reserva propia suma lo que el pedido ya tiene reservado", async () => {
    const { db } = armarDb(
      [{ Id: 1n, DescuentaStock: true, PermiteStockNegativo: false }],
      [{ ArticuloId: 1n, Stock: "10.00", CantidadReservada: "10.00" }],
    );
    const sin = await disponibleParaVenta(db, { tenantId: 7, sucursalId: 3, articuloIds: [1] });
    const con = await disponibleParaVenta(db, {
      tenantId: 7,
      sucursalId: 3,
      articuloIds: [1],
      reservaPropia: new Map([[1, 6]]),
    });
    expect(sin.get(1)?.disponible).toBe(0);
    expect(con.get(1)?.disponible).toBe(6);
  });

  it("un artículo que no descuenta stock no se controla (STOCK-11)", async () => {
    const { db } = armarDb(
      [{ Id: 5n, DescuentaStock: false, PermiteStockNegativo: false }],
      [],
    );
    const r = await disponibleParaVenta(db, { tenantId: 7, sucursalId: 3, articuloIds: [5] });
    expect(r.get(5)).toMatchObject({ controlaStock: false, disponible: null });
  });

  it("un artículo de otro comercio no aparece", async () => {
    const { db } = armarDb([], []);
    const r = await disponibleParaVenta(db, { tenantId: 7, sucursalId: 3, articuloIds: [99] });
    expect(r.has(99)).toBe(false);
  });

  it("sin ids no consulta la base", async () => {
    const { db, articuloFindMany, stockFindMany } = armarDb([], []);
    const r = await disponibleParaVenta(db, { tenantId: 7, sucursalId: 3, articuloIds: [] });
    expect(r.size).toBe(0);
    expect(articuloFindMany).not.toHaveBeenCalled();
    expect(stockFindMany).not.toHaveBeenCalled();
  });
});

describe("reservar", () => {
  it("hace un UPDATE condicional con el disponible >= cantidad y filtra por comercio", async () => {
    const { tx, executeRaw, articuloFindFirst } = armarTx({ filasActualizadas: 1 });
    const r = await reservar(tx, base);

    expect(r).toEqual({ alcanzo: true, reservado: 4 });
    expect(articuloFindFirst.mock.calls[0][0].where).toEqual({ Id: 11n, TenantId: 7n });
    const llamada = executeRaw.mock.calls[0];
    const texto = sql(llamada);
    expect(texto).toContain('UPDATE "ArticuloStock"');
    expect(texto).toContain('"CantidadReservada" = "CantidadReservada" + ?::numeric');
    expect(texto).toContain('"TenantId" = ?');
    expect(texto).toContain('"Stock" - "CantidadReservada" - "CantidadEnCalle" >= ?::numeric');
    // cantidad, tenant, articulo, sucursal, cantidad
    expect(valores(llamada)).toEqual([4, 7n, 11n, 3n, 4]);
  });

  it("si no alcanza (0 filas) no reserva nada", async () => {
    const { tx } = armarTx({ filasActualizadas: 0 });
    expect(await reservar(tx, base)).toEqual({ alcanzo: false, reservado: 0 });
  });

  it("un artículo que no descuenta stock no reserva y no toca la base (STOCK-11)", async () => {
    const { tx, executeRaw } = armarTx({ descuentaStock: false });
    expect(await reservar(tx, base)).toEqual({ alcanzo: true, reservado: 0 });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("un artículo de otro comercio no reserva", async () => {
    const { tx, executeRaw } = armarTx({ descuentaStock: null });
    expect(await reservar(tx, base)).toEqual({ alcanzo: true, reservado: 0 });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("con cantidad 0 no hace nada", async () => {
    const { tx, executeRaw } = armarTx({});
    expect(await reservar(tx, { ...base, cantidad: 0 })).toEqual({ alcanzo: true, reservado: 0 });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("rechaza cantidades negativas o que no son número", async () => {
    const { tx } = armarTx({});
    await expect(reservar(tx, { ...base, cantidad: -1 })).rejects.toThrow();
    await expect(reservar(tx, { ...base, cantidad: Number.NaN })).rejects.toThrow();
  });

  it("SPEC-PROV-011: toma FOR SHARE del Articulo (del comercio) ANTES de leer DescuentaStock y de reservar", async () => {
    const { tx, queryRaw, articuloFindFirst, executeRaw } = armarTx({});
    await reservar(tx, base);

    const lock = queryRaw.mock.calls[0];
    const texto = String((lock[0] as { sql: string }).sql).replace(/\s+/g, " ");
    expect(texto).toContain('FROM "Articulo"');
    expect(texto).toContain('"TenantId" =');
    expect(texto).toContain('ORDER BY "Id" FOR SHARE');
    expect((lock[0] as { values: unknown[] }).values).toEqual([11n, 7n]);
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(articuloFindFirst.mock.invocationCallOrder[0]);
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(executeRaw.mock.invocationCallOrder[0]);
  });

  it("SPEC-PROV-011: un artículo dado de baja da 409 (no alcanzo:false) y no reserva", async () => {
    const { tx, executeRaw } = armarTx({ eliminado: true });
    await expect(reservar(tx, base)).rejects.toMatchObject({
      statusCode: 409,
      message: "El producto «Coca-Cola» fue dado de baja y no se puede reservar",
      details: { codigo: "PRODUCTO_DADO_DE_BAJA" },
    });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("SPEC-PROV-011: el artículo que no descuenta stock también se bloquea y se rechaza si está de baja", async () => {
    const ok = armarTx({ descuentaStock: false });
    expect(await reservar(ok.tx, base)).toEqual({ alcanzo: true, reservado: 0 });
    expect(esLockArticulo(ok.queryRaw.mock.calls[0][0])).toBe(true);

    const baja = armarTx({ descuentaStock: false, eliminado: true });
    await expect(reservar(baja.tx, base)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("bloquearArticulosParaReserva (SPEC-PROV-011)", () => {
  it("una sola sentencia con los ids únicos y ordenados de menor a mayor", async () => {
    const { tx, queryRaw } = armarTx({});
    await bloquearArticulosParaReserva(tx, 7, [12, 10n, 11, 10]);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect((queryRaw.mock.calls[0][0] as { values: unknown[] }).values).toEqual([10n, 11n, 12n, 7n]);
  });

  it("sin ids no consulta la base", async () => {
    const { tx, queryRaw } = armarTx({});
    await bloquearArticulosParaReserva(tx, 7, []);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe("reservarHasta", () => {
  it("reserva lo que haya con LEAST y devuelve lo reservado con RETURNING", async () => {
    const { tx, queryRaw } = armarTx({ reservado: "2.50" });
    const r = await reservarHasta(tx, base);

    expect(r).toBe(2.5);
    const llamada = llamadasDeReserva(queryRaw)[0];
    const texto = sql(llamada);
    expect(texto).toContain("LEAST(?::numeric, GREATEST(");
    expect(texto).toContain('"Stock" - "CantidadReservada" - "CantidadEnCalle"');
    expect(texto).toContain("FOR UPDATE");
    expect(texto).toContain("RETURNING");
    expect(texto).toContain('"TenantId" = ?');
    expect(valores(llamada)).toEqual([4, 7n, 11n, 3n]);
  });

  it("sin fila de stock reserva 0", async () => {
    const { tx } = armarTx({ reservado: null });
    expect(await reservarHasta(tx, base)).toBe(0);
  });

  it("sin disponible reserva 0", async () => {
    const { tx } = armarTx({ reservado: "0.00" });
    expect(await reservarHasta(tx, base)).toBe(0);
  });

  it("un artículo que no descuenta stock reserva 0 sin reservar (STOCK-11): solo toma el lock del artículo", async () => {
    const { tx, queryRaw } = armarTx({ descuentaStock: false, reservado: "4.00" });
    expect(await reservarHasta(tx, base)).toBe(0);
    expect(llamadasDeReserva(queryRaw)).toHaveLength(0);
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("con cantidad 0 no reserva (solo toma el lock del artículo)", async () => {
    const { tx, queryRaw } = armarTx({});
    expect(await reservarHasta(tx, { ...base, cantidad: 0 })).toBe(0);
    expect(llamadasDeReserva(queryRaw)).toHaveLength(0);
  });

  it("SPEC-PROV-011: toma FOR SHARE del Articulo antes de leer DescuentaStock y de reservar", async () => {
    const { tx, queryRaw, articuloFindFirst } = armarTx({ reservado: "4.00" });
    await reservarHasta(tx, base);
    expect(esLockArticulo(queryRaw.mock.calls[0][0])).toBe(true);
    expect(String((queryRaw.mock.calls[0][0] as { sql: string }).sql)).toContain("FOR SHARE");
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(articuloFindFirst.mock.invocationCallOrder[0]);
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(queryRaw.mock.invocationCallOrder[1]);
  });

  it("SPEC-PROV-011: un artículo dado de baja da 409 y no reserva (también si no descuenta stock)", async () => {
    const a = armarTx({ eliminado: true, reservado: "4.00" });
    await expect(reservarHasta(a.tx, base)).rejects.toMatchObject({
      statusCode: 409,
      details: { codigo: "PRODUCTO_DADO_DE_BAJA" },
    });
    expect(llamadasDeReserva(a.queryRaw)).toHaveLength(0);

    const b = armarTx({ eliminado: true, descuentaStock: false });
    await expect(reservarHasta(b.tx, base)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("liberar", () => {
  it("resta con GREATEST para que nunca baje de 0 y filtra por comercio", async () => {
    const { tx, executeRaw } = armarTx({});
    await liberar(tx, base);

    const llamada = executeRaw.mock.calls[0];
    const texto = sql(llamada);
    expect(texto).toContain(
      '"CantidadReservada" = GREATEST("CantidadReservada" - ?::numeric, 0)',
    );
    expect(texto).toContain('"TenantId" = ?');
    expect(texto).toContain('"SucursalId" = ?');
    expect(valores(llamada)).toEqual([4, 7n, 11n, 3n]);
  });

  it("con cantidad 0 no hace nada", async () => {
    const { tx, executeRaw } = armarTx({});
    await liberar(tx, { ...base, cantidad: 0 });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("rechaza cantidades negativas", async () => {
    const { tx } = armarTx({});
    await expect(liberar(tx, { ...base, cantidad: -2 })).rejects.toThrow();
  });
});

describe("cantidades con 3 decimales (SPEC-STOCK-002, R2)", () => {
  it("disponible: 1 - 0,355 = 0,645, sin error de coma flotante", () => {
    expect(disponible({ Stock: "1.000", CantidadReservada: "0.355" })).toBe(0.645);
    expect(disponible({ Stock: "10.000", CantidadReservada: "0.355" })).toBe(9.645);
    expect(disponible({ Stock: "0.300", CantidadReservada: "0.299" })).toBe(0.001);
  });

  it("disponibleParaVenta da 0,645 y suma la reserva propia a 3 decimales (A8)", async () => {
    const db = {
      articulo: {
        findMany: vi.fn().mockResolvedValue([
          { Id: 1n, DescuentaStock: true, PermiteStockNegativo: false },
        ]),
      },
      articuloStock: {
        findMany: vi.fn().mockResolvedValue([
          { ArticuloId: 1n, Stock: "1.000", CantidadReservada: "0.355" },
        ]),
      },
    } as unknown as DbStock;
    const params = { tenantId: 7, sucursalId: 3, articuloIds: [1] };

    const sin = await disponibleParaVenta(db, params);
    expect(sin.get(1)).toMatchObject({ stock: 1, reservado: 0.355, disponible: 0.645 });
    const con = await disponibleParaVenta(db, {
      ...params,
      reservaPropia: new Map([[1, 0.355]]),
    });
    expect(con.get(1)?.disponible).toBe(1);
  });

  it("reservar y liberar 0,355 usan la misma cantidad: la reserva vuelve a 0", async () => {
    const { tx, executeRaw } = armarTx({});
    const r = await reservar(tx, { ...base, cantidad: 0.355 });
    await liberar(tx, { ...base, cantidad: r.reservado });

    expect(r).toEqual({ alcanzo: true, reservado: 0.355 });
    expect(valores(executeRaw.mock.calls[0])).toEqual([0.355, 7n, 11n, 3n, 0.355]);
    expect(valores(executeRaw.mock.calls[1])).toEqual([0.355, 7n, 11n, 3n]);
  });

  it("reservarHasta pide y devuelve 3 decimales", async () => {
    const { tx, queryRaw } = armarTx({ reservado: "0.354" });
    expect(await reservarHasta(tx, { ...base, cantidad: 0.355 })).toBe(0.354);
    expect(valores(llamadasDeReserva(queryRaw)[0])).toEqual([0.355, 7n, 11n, 3n]);
  });

  it("una cantidad que redondea a 0 no reserva ni libera", async () => {
    const { tx, executeRaw, queryRaw } = armarTx({});
    const chica = { ...base, cantidad: 0.0004 };
    expect(await reservar(tx, chica)).toEqual({ alcanzo: true, reservado: 0 });
    expect(await reservarHasta(tx, chica)).toBe(0);
    await liberar(tx, chica);
    expect(executeRaw).not.toHaveBeenCalled();
    // Solo el lock del artículo (SPEC-PROV-011); ninguna consulta de reserva
    expect(llamadasDeReserva(queryRaw)).toHaveLength(0);
  });
});

describe("comprometido", () => {
  it("devuelve lo reservado por artículo, filtrando por comercio y sucursal", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { ArticuloId: 1n, CantidadReservada: "8.00" },
      { ArticuloId: 2n, CantidadReservada: "0.00" },
    ]);
    const db = { articuloStock: { findMany } };
    const r = await comprometido(db as never, {
      tenantId: 7,
      sucursalId: 3,
      articuloIds: [1, 2, 3],
    });

    expect(r.get(1)).toBe(8);
    expect(r.get(2)).toBe(0);
    expect(r.has(3)).toBe(false);
    expect(findMany.mock.calls[0][0].where).toEqual({
      ArticuloId: { in: [1n, 2n, 3n] },
      SucursalId: 3n,
      TenantId: 7n,
    });
  });

  it("sin ids no consulta la base", async () => {
    const findMany = vi.fn();
    const r = await comprometido({ articuloStock: { findMany } } as never, {
      tenantId: 7,
      sucursalId: 3,
      articuloIds: [],
    });
    expect(r.size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe("descontarDisponible (SPEC-STOCK-001 R2, R3 y PD3)", () => {
  const armar = (filas: { ArticuloId: bigint; Stock: string; CantidadReservada: string }[], actualizadas?: number) => {
    const $queryRaw = vi.fn().mockResolvedValue(filas);
    const $executeRaw = vi.fn().mockResolvedValue(actualizadas ?? filas.length);
    return { tx: { $queryRaw, $executeRaw } as never, $queryRaw, $executeRaw };
  };
  const fila = (id: number, Stock: string, CantidadReservada = "0") => ({ ArticuloId: BigInt(id), Stock, CantidadReservada });
  const params = (renglones: { articuloId: number; cantidad: number }[]) => ({ tenantId: 7, sucursalId: 3, renglones });

  it("si alcanza, descuenta todo en una sola actualización, en orden de artículo y del comercio", async () => {
    const { tx, $queryRaw, $executeRaw } = armar([fila(1, "10"), fila(2, "5")]);
    const r = await descontarDisponible(tx, params([{ articuloId: 2, cantidad: 5 }, { articuloId: 1, cantidad: 0.355 }]));
    expect(r).toEqual([]);
    expect(sql($queryRaw.mock.calls[0])).toMatch(/ORDER BY "ArticuloId" FOR UPDATE$/);
    expect($executeRaw).toHaveBeenCalledTimes(1);
    expect(valores($executeRaw.mock.calls[0])).toEqual([[1n, 2n], ["0.355", "5"], 7n, 3n]);
    expect(sql($executeRaw.mock.calls[0])).toContain('s."Stock" - s."CantidadReservada" - s."CantidadEnCalle" >= r."Cantidad"');
  });

  it("lo reservado no se mueve: 40 con 30 reservadas no alcanza para 15 e informa 10", async () => {
    const { tx, $executeRaw } = armar([fila(1, "40", "30")]);
    expect(await descontarDisponible(tx, params([{ articuloId: 1, cantidad: 15 }]))).toEqual([
      { articuloId: 1, pedido: 15, disponible: 10 },
    ]);
    expect($executeRaw).not.toHaveBeenCalled();
  });

  it("si falla uno no escribe ninguno, y devuelve todos los que faltan (sin fila o en negativo, 0)", async () => {
    const { tx, $executeRaw } = armar([fila(1, "10"), fila(3, "-4")]);
    const r = await descontarDisponible(
      tx,
      params([{ articuloId: 1, cantidad: 1 }, { articuloId: 2, cantidad: 1 }, { articuloId: 3, cantidad: 1 }]),
    );
    expect(r).toEqual([
      { articuloId: 2, pedido: 1, disponible: 0 },
      { articuloId: 3, pedido: 1, disponible: 0 },
    ]);
    expect($executeRaw).not.toHaveBeenCalled();
  });

  it("con el stock justo a 3 decimales alcanza; con un gramo menos, no", async () => {
    expect(await descontarDisponible(armar([fila(1, "0.355")]).tx, params([{ articuloId: 1, cantidad: 0.355 }]))).toEqual([]);
    expect(await descontarDisponible(armar([fila(1, "0.354")]).tx, params([{ articuloId: 1, cantidad: 0.355 }]))).toHaveLength(1);
  });

  it("si la actualización no toca todas las filas, corta con 409 para revertir", async () => {
    const { tx } = armar([fila(1, "10"), fila(2, "10")], 1);
    await expect(
      descontarDisponible(tx, params([{ articuloId: 1, cantidad: 1 }, { articuloId: 2, cantidad: 1 }])),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
