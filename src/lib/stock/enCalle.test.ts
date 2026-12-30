import { describe, expect, it, vi } from "vitest";
import { comprometido, disponible, disponibleParaVenta, type DbStock } from "./disponible";
import { liberarDeLaCalle, pasarALaReserva, sacarALaCalle, volverALaCalle } from "./enCalle";

type Fila = { Stock: number; CantidadReservada: number; CantidadEnCalle: number };

/** Base de mentira: aplica el UPDATE con sus condiciones, para comprobar las cantidades y no el texto. */
function base(filas: Record<number, Fila>) {
  const sentencias: string[] = [];
  const texto = (s: TemplateStringsArray) => s.join("?").replace(/\s+/g, " ").trim();
  const tx = {
    $queryRaw: vi.fn(async (s: TemplateStringsArray, ...v: unknown[]) => {
      sentencias.push(texto(s));
      const ids = v[2] as bigint[];
      return ids.filter((id) => filas[Number(id)]).map((id) => ({ ArticuloId: id, ...filas[Number(id)] }));
    }),
    $executeRaw: vi.fn(async (s: TemplateStringsArray, ...v: unknown[]) => {
      sentencias.push(texto(s));
      const [ids, enCalle, reservada] = v as [bigint[], string[], string[]];
      const puede = ids.map((id, i) => {
        const f = filas[Number(id)];
        return !!f && f.CantidadEnCalle + Number(enCalle[i]) >= 0 && f.CantidadReservada + Number(reservada[i]) >= 0;
      });
      ids.forEach((id, i) => {
        if (!puede[i]) return;
        filas[Number(id)].CantidadEnCalle += Number(enCalle[i]);
        filas[Number(id)].CantidadReservada += Number(reservada[i]);
      });
      return puede.filter(Boolean).length;
    }),
  };
  return { tx: tx as never, filas, sentencias, ejecutados: tx.$executeRaw };
}
const donde = { tenantId: 7, sucursalId: 3 };

describe("STOCK-1: lo que está en la calle resta del disponible", () => {
  it("100 en stock, 30 reservadas y 20 en la calle dejan 50", () => {
    expect(disponible({ Stock: 100, CantidadReservada: 30, CantidadEnCalle: 20 })).toBe(50);
  });

  it("disponibleParaVenta lo informa y lo comprometido suma las dos cosas (STOCK-10)", async () => {
    const db = {
      articulo: { findMany: vi.fn().mockResolvedValue([{ Id: 1n, DescuentaStock: true, PermiteStockNegativo: false }]) },
      articuloStock: {
        findMany: vi.fn().mockResolvedValue([
          { ArticuloId: 1n, Stock: "100", CantidadReservada: "30", CantidadEnCalle: "20" },
        ]),
      },
    } as unknown as DbStock;
    const params = { tenantId: 7, sucursalId: 3, articuloIds: [1] };
    expect((await disponibleParaVenta(db, params)).get(1)).toMatchObject({ enCalle: 20, disponible: 50 });
    expect((await comprometido(db, params)).get(1)).toBe(50);
  });
});

describe("sacarALaCalle", () => {
  it("pasa lo disponible a la calle sin tocar el stock y bloquea en orden de artículo", async () => {
    const b = base({
      1: { Stock: 10, CantidadReservada: 2, CantidadEnCalle: 0 },
      2: { Stock: 5, CantidadReservada: 0, CantidadEnCalle: 0 },
    });
    const faltan = await sacarALaCalle(b.tx, {
      ...donde,
      renglones: [{ articuloId: 2, cantidad: 5 }, { articuloId: 1, cantidad: 8 }],
    });
    expect(faltan).toEqual([]);
    expect(b.filas[1]).toEqual({ Stock: 10, CantidadReservada: 2, CantidadEnCalle: 8 });
    expect(b.filas[2]).toEqual({ Stock: 5, CantidadReservada: 0, CantidadEnCalle: 5 });
    expect(b.ejecutados.mock.calls[0][1]).toEqual([1n, 2n]);
    expect(b.sentencias[0]).toMatch(/ORDER BY "ArticuloId" FOR UPDATE$/);
    expect(b.sentencias.at(-1)).toContain('s."TenantId" = ?');
  });

  it("si algo no alcanza no escribe nada e informa todo lo que falta, contando lo que ya está en la calle", async () => {
    const b = base({
      1: { Stock: 10, CantidadReservada: 2, CantidadEnCalle: 3 },
      2: { Stock: 5, CantidadReservada: 0, CantidadEnCalle: 0 },
    });
    const faltan = await sacarALaCalle(b.tx, {
      ...donde,
      renglones: [{ articuloId: 1, cantidad: 6 }, { articuloId: 2, cantidad: 1 }, { articuloId: 9, cantidad: 1 }],
    });
    expect(faltan).toEqual([
      { articuloId: 1, pedido: 6, disponible: 5 },
      { articuloId: 9, pedido: 1, disponible: 0 },
    ]);
    expect(b.ejecutados).not.toHaveBeenCalled();
  });
});

describe("entregar, deshacer y volver", () => {
  it("la entrega reemplaza la reserva del pedido por lo entregado; deshacerla lo devuelve a la calle", async () => {
    // 40 en stock, 10 reservadas (6 de este pedido) y 20 en la calle; entrega 8
    const b = base({ 1: { Stock: 40, CantidadReservada: 10, CantidadEnCalle: 20 } });
    await pasarALaReserva(b.tx, { ...donde, renglones: [{ articuloId: 1, entregada: 8, reservadaAntes: 6 }] });
    expect(b.filas[1]).toEqual({ Stock: 40, CantidadReservada: 12, CantidadEnCalle: 12 });
    await volverALaCalle(b.tx, { ...donde, renglones: [{ articuloId: 1, cantidad: 8 }] });
    expect(b.filas[1]).toEqual({ Stock: 40, CantidadReservada: 4, CantidadEnCalle: 20 });
  });

  it("no se entrega más de lo que hay en la calle: 409", async () => {
    const b = base({ 1: { Stock: 40, CantidadReservada: 0, CantidadEnCalle: 3 } });
    await expect(
      pasarALaReserva(b.tx, { ...donde, renglones: [{ articuloId: 1, entregada: 4, reservadaAntes: 0 }] }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("un renglón sin entregar solo libera la reserva que tenía", async () => {
    const b = base({ 1: { Stock: 40, CantidadReservada: 5, CantidadEnCalle: 3 } });
    await pasarALaReserva(b.tx, { ...donde, renglones: [{ articuloId: 1, entregada: 0, reservadaAntes: 5 }] });
    expect(b.filas[1]).toEqual({ Stock: 40, CantidadReservada: 0, CantidadEnCalle: 3 });
  });

  it("la vuelta lo saca de la calle, y sin renglones con cantidad no toca la base", async () => {
    const b = base({ 1: { Stock: 40, CantidadReservada: 0, CantidadEnCalle: 3 } });
    await liberarDeLaCalle(b.tx, { ...donde, renglones: [{ articuloId: 1, cantidad: 3 }] });
    expect(b.filas[1].CantidadEnCalle).toBe(0);
    b.ejecutados.mockClear();
    await liberarDeLaCalle(b.tx, { ...donde, renglones: [{ articuloId: 1, cantidad: 0 }] });
    expect(b.ejecutados).not.toHaveBeenCalled();
  });
});
