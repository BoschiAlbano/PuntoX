/**
 * Tests de PATCH /api/precios/actualizar-masivo (SPEC-COR-001, A25, A26, D2).
 * Mocks: getAuthContext y prisma (handleError es el real).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: { findMany: vi.fn(), update: vi.fn() },
    precioLista: { update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const mockedFindMany = prisma.articulo.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedArticuloUpdate = prisma.articulo.update as unknown as ReturnType<typeof vi.fn>;
const mockedPrecioListaUpdate = prisma.precioLista.update as unknown as ReturnType<typeof vi.fn>;
const mockedTransaction = prisma.$transaction as unknown as ReturnType<typeof vi.fn>;

function makeReq(body: unknown) {
  return new NextRequest("http://localhost:3000/api/precios/actualizar-masivo", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function articulo(
  id: number,
  costo: number | string,
  precios: { id: number; lista: number; porc: number; final: number }[],
) {
  return {
    Id: BigInt(id),
    PrecioCosto: costo,
    Precios: precios.map((p) => ({
      Id: BigInt(p.id),
      ListaPrecioId: BigInt(p.lista),
      PorcentajeGanancia: p.porc,
      PrecioFinal: p.final,
    })),
  };
}

/** Datos con los que se llamó a precioLista.update, por Id de PrecioLista. */
function updatesPrecioLista() {
  return mockedPrecioListaUpdate.mock.calls.map(
    ([arg]: [{ where: { Id: bigint }; data: { PrecioFinal: number; PorcentajeGanancia: number } }]) => ({
      id: Number(arg.where.Id),
      precioFinal: arg.data.PrecioFinal,
      porcentaje: arg.data.PorcentajeGanancia,
    }),
  );
}

describe("PATCH /api/precios/actualizar-masivo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as never,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["productos"],
    } as never);
    mockedPrecioListaUpdate.mockImplementation((args: unknown) => ({ __op: "precioLista", args }));
    mockedArticuloUpdate.mockImplementation((args: unknown) => ({ __op: "articulo", args }));
    mockedTransaction.mockResolvedValue([]);
  });

  describe("validaciones y permisos", () => {
    it("403 si no tiene permiso", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(403);
      expect(mockedFindMany).not.toHaveBeenCalled();
    });

    it("400 con body inválido (sin artículos)", async () => {
      const res = await PATCH(
        makeReq({ articuloIds: [], tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(400);
      expect(mockedTransaction).not.toHaveBeenCalled();
    });

    it("404 si ningún artículo pertenece al comercio", async () => {
      mockedFindMany.mockResolvedValue([]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(404);
    });

    it("filtra los artículos por el tenant de la sesión", async () => {
      mockedFindMany.mockResolvedValue([]);
      await PATCH(
        makeReq({ articuloIds: [7], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const where = mockedFindMany.mock.calls[0][0].where;
      expect(where.TenantId).toBe(BigInt(1));
    });
  });

  describe("objetivo listas: el ajuste se aplica al % de ganancia (D2)", () => {
    it("costo 1000, ganancia 30%, +10% -> ganancia 33% y precio 1330", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(200);
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1330, porcentaje: 33 }]);
    });

    it("costo 1000, ganancia 30%, incremento_fijo 5 -> ganancia 35% y precio 1350", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_fijo", valor: 5 }),
      );
      expect(res.status).toBe(200);
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1350, porcentaje: 35 }]);
    });

    it("decremento_porcentaje y decremento_fijo bajan el % de ganancia", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 20, final: 1200 }]),
      ]);
      await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "decremento_porcentaje", valor: 50 }),
      );
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1100, porcentaje: 10 }]);

      mockedPrecioListaUpdate.mockClear();
      await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "decremento_fijo", valor: 5 }),
      );
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1150, porcentaje: 15 }]);
    });

    it("no actualiza el costo del artículo", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
      ]);
      await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(mockedArticuloUpdate).not.toHaveBeenCalled();
    });

    it("aplica el redondeo compartido ceil_99 al precio recalculado", async () => {
      // costo 1000, 30% + 10% -> 33% -> 1330 -> ceil_99 = 1399
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
      ]);
      await PATCH(
        makeReq({
          articuloIds: [1],
          objetivo: "todas_las_listas",
          tipo: "incremento_porcentaje",
          valor: 10,
          redondear: true,
          redondeoTipo: "ceil_99",
        }),
      );
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1399, porcentaje: 33 }]);
    });

    it("con ceil_99, un precio que ya termina en 99 no sube (A25)", async () => {
      // costo 1000, ganancia 29.9% + 0 -> 1299
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 29.9, final: 1299 }]),
      ]);
      await PATCH(
        makeReq({
          articuloIds: [1],
          objetivo: "todas_las_listas",
          tipo: "incremento_fijo",
          valor: 0,
          redondear: true,
          redondeoTipo: "ceil_99",
        }),
      );
      expect(updatesPrecioLista()[0].precioFinal).toBe(1299);
    });

    it("lista específica: filtra la query por la lista elegida", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 5, porc: 30, final: 1300 }]),
      ]);
      await PATCH(
        makeReq({
          articuloIds: [1],
          objetivo: "lista_especifica",
          listaPrecioId: 5,
          tipo: "incremento_porcentaje",
          valor: 10,
        }),
      );
      const whereLista = mockedFindMany.mock.calls[0][0].select.Precios.where.ListaPrecio;
      expect(whereLista.Id).toBe(BigInt(5));
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1330, porcentaje: 33 }]);
    });
  });

  describe("objetivo listas: artículos con costo 0 (A26)", () => {
    it("omite el de costo 0, actualiza el de costo > 0 y lo informa en advertencias", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 1, porc: 30, final: 500 }]),
        articulo(2, 1000, [{ id: 20, lista: 1, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1, 2], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      // Solo el artículo 2 genera update; el precio de lista 10 no se toca.
      expect(updatesPrecioLista()).toEqual([{ id: 20, precioFinal: 1330, porcentaje: 33 }]);
      expect(data.preciosActualizados).toBe(1);
      expect(Array.isArray(data.advertencias)).toBe(true);
      expect(data.advertencias).toHaveLength(1);
      expect(data.advertencias[0]).toContain("Id=1");
      expect(data.advertencias[0]).toMatch(/costo/i);
    });

    it("el artículo omitido no entra en la transacción", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 1, porc: 30, final: 500 }]),
        articulo(2, 1000, [{ id: 20, lista: 1, porc: 30, final: 1300 }]),
      ]);
      await PATCH(
        makeReq({ articuloIds: [1, 2], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const ops = mockedTransaction.mock.calls[0][0] as { args: { where: { Id: bigint } } }[];
      expect(ops).toHaveLength(1);
      expect(ops[0].args.where.Id).toBe(BigInt(20));
    });

    it("costo 0 representado como texto '0.00' (Decimal) también se omite", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, "0.00", [{ id: 10, lista: 1, porc: 30, final: 500 }]),
        articulo(2, "1000.00", [{ id: 20, lista: 1, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1, 2], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(200);
      expect(updatesPrecioLista().map((u: { id: number }) => u.id)).toEqual([20]);
    });

    it("también se omite con lista específica", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 5, porc: 30, final: 500 }]),
        articulo(2, 1000, [{ id: 20, lista: 5, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({
          articuloIds: [1, 2],
          objetivo: "lista_especifica",
          listaPrecioId: 5,
          tipo: "incremento_porcentaje",
          valor: 10,
        }),
      );
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(updatesPrecioLista().map((u: { id: number }) => u.id)).toEqual([20]);
      expect(data.advertencias).toHaveLength(1);
    });

    it("todos con costo 0: 422 con el texto en detalles y sin transacción", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 1, porc: 30, final: 500 }]),
        articulo(2, 0, [{ id: 20, lista: 1, porc: 30, final: 800 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1, 2], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const data = await res.json();

      expect(res.status).toBe(422);
      expect(data.detalles).toHaveLength(2);
      expect(data.detalles[0]).toMatch(/sin precio de costo/i);
      expect(mockedPrecioListaUpdate).not.toHaveBeenCalled();
      expect(mockedTransaction).not.toHaveBeenCalled();
    });

    it("sin omisiones no hay campo advertencias", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.advertencias).toBeUndefined();
    });
  });

  describe("objetivo costo: sin cambios de comportamiento", () => {
    it("actualiza el costo y recalcula cada lista con su markup", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 100, [{ id: 10, lista: 1, porc: 20, final: 120 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "costo", tipo: "incremento_porcentaje", valor: 10 }),
      );
      expect(res.status).toBe(200);
      expect(mockedArticuloUpdate).toHaveBeenCalledTimes(1);
      expect(mockedArticuloUpdate.mock.calls[0][0].data.PrecioCosto).toBe(110);
      // El markup se mantiene (20%): 110 * 1.2 = 132
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 132, porcentaje: 20 }]);
    });

    it("un artículo con costo 0 sigue pudiendo subir con un monto fijo (no se omite como en listas)", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 1, porc: 20, final: 0 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "costo", tipo: "incremento_fijo", valor: 50 }),
      );
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(mockedArticuloUpdate.mock.calls[0][0].data.PrecioCosto).toBe(50);
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 60, porcentaje: 20 }]);
      expect(data.advertencias).toBeUndefined();
    });

    it("costo 0 con un porcentaje queda en 0 y se informa como inválido (422 si es el único)", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 0, [{ id: 10, lista: 1, porc: 20, final: 0 }]),
      ]);
      const res = await PATCH(
        makeReq({ articuloIds: [1], objetivo: "costo", tipo: "incremento_porcentaje", valor: 10 }),
      );
      const data = await res.json();
      expect(res.status).toBe(422);
      expect(data.detalles[0]).toMatch(/costo resultante/i);
    });

    it("aplica ceil_99 al costo y al precio de las listas", async () => {
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 10, final: 1100 }]),
      ]);
      await PATCH(
        makeReq({
          articuloIds: [1],
          objetivo: "costo",
          tipo: "incremento_fijo",
          valor: 234.5,
          redondear: true,
          redondeoTipo: "ceil_99",
        }),
      );
      // 1234.5 -> 1299; 1299 * 1.1 = 1428.9 -> 1499
      expect(mockedArticuloUpdate.mock.calls[0][0].data.PrecioCosto).toBe(1299);
      expect(updatesPrecioLista()[0].precioFinal).toBe(1499);
    });
  });
});
