/**
 * Tests de PATCH /api/precios/actualizar-masivo (SPEC-COR-001, A25, A26, D2).
 * Mocks: getAuthContext y prisma (handleError es el real). Los precios se escriben con dos
 * sentencias crudas (`escribirRenglones`): `updatesCosto` y `updatesPrecioLista` las leen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
    articulo: { findMany: vi.fn() },
    listaPrecio: { count: vi.fn() },
    cambioPrecio: { create: vi.fn() },
    cambioPrecioDetalle: { createMany: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

const mockedFindMany = prisma.articulo.findMany as unknown as ReturnType<typeof vi.fn>;
const mockedExecuteRaw = prisma.$executeRaw as unknown as ReturnType<typeof vi.fn>;
const mockedQueryRaw = prisma.$queryRaw as unknown as ReturnType<typeof vi.fn>;
const mockedListaCount = prisma.listaPrecio.count as unknown as ReturnType<typeof vi.fn>;
const mockedCambioCreate = prisma.cambioPrecio.create as unknown as ReturnType<typeof vi.fn>;
const mockedDetalleCreate = prisma.cambioPrecioDetalle.createMany as unknown as ReturnType<typeof vi.fn>;
const mockedTransaction = prisma.$transaction as unknown as ReturnType<typeof vi.fn>;

function makeReq(body: unknown) {
  return new NextRequest("http://localhost:3000/api/precios/actualizar-masivo", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Id de cada precio, por artículo y lista. */
const precioListaIds = new Map<string, number>();

function articulo(
  id: number,
  costo: number | string,
  precios: { id: number; lista: number; porc: number; final: number }[],
) {
  for (const p of precios) precioListaIds.set(`${id}-${p.lista}`, p.id);
  return {
    Id: BigInt(id),
    PrecioCosto: costo,
    EstaEliminado: false,
    Precios: precios.map((p) => ({
      Id: BigInt(p.id),
      ListaPrecioId: BigInt(p.lista),
      PorcentajeGanancia: p.porc,
      PrecioFinal: p.final,
    })),
  };
}

/** Parámetros de los UPDATE de una tabla. */
function escrituras(tabla: string): unknown[][] {
  return mockedExecuteRaw.mock.calls
    .filter(([sql]) => (sql as TemplateStringsArray).join("?").includes(`UPDATE "${tabla}"`))
    .map(([, ...valores]) => valores);
}

/** Precios de lista escritos, por Id de PrecioLista. */
function updatesPrecioLista() {
  return escrituras("PrecioLista").flatMap((v) => {
    const [articulos, listas, precios, porcentajes] = v as [bigint[], bigint[], string[], string[]];
    return articulos.map((a, i) => ({
      id: precioListaIds.get(`${a}-${listas[i]}`),
      precioFinal: Number(precios[i]),
      porcentaje: Number(porcentajes[i]),
    }));
  });
}

/** Costos escritos. */
function updatesCosto(): number[] {
  return escrituras("Articulo").flatMap((v) => (v[1] as string[]).map(Number));
}

/** Renglones con un cambio programado que devuelve la base. */
let programados: { Id: bigint; Numero: number; VigenteDesde: Date; ArticuloId: bigint }[] = [];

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
    precioListaIds.clear();
    mockedListaCount.mockResolvedValue(1);
    mockedCambioCreate.mockResolvedValue({ Id: BigInt(77) });
    programados = [];
    mockedQueryRaw.mockImplementation(async (sql: TemplateStringsArray) => {
      const texto = sql.join("?");
      if (texto.includes('UPDATE "Tenant"')) return [{ UltimoNumeroCambioPrecio: 5 }];
      if (texto.includes('"CambioPrecioDetalle"')) return programados;
      return [];
    });
    mockedTransaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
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

      mockedExecuteRaw.mockClear();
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
      expect(updatesCosto()).toEqual([]);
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
      expect(updatesPrecioLista().map((u) => u.id)).toEqual([20]);
      expect(updatesCosto()).toEqual([]);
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
      expect(updatesPrecioLista().map((u) => u.id)).toEqual([20]);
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
      expect(updatesPrecioLista().map((u) => u.id)).toEqual([20]);
      expect(data.advertencias).toHaveLength(1);
    });

    it("todos con costo 0: 422 con el texto en detalles y sin escribir nada", async () => {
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
      expect(updatesPrecioLista()).toEqual([]);
      expect(updatesCosto()).toEqual([]);
      expect(mockedCambioCreate).not.toHaveBeenCalled();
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
      expect(updatesCosto()).toEqual([110]);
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
      expect(updatesCosto()[0]).toBe(50);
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
      expect(updatesCosto()[0]).toBe(1299);
      expect(updatesPrecioLista()[0].precioFinal).toBe(1499);
    });
  });

  describe("historial de lo aplicado en el momento (SPEC-PREC-001 D3)", () => {
    const body = { articuloIds: [1, 2], tipo: "incremento_porcentaje", valor: 10 };
    const dos = () =>
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
        articulo(2, 1000, [{ id: 20, lista: 1, porc: 0, final: 1000 }]),
      ]);

    it("guarda un cambio APLICADO solo con lo que cambió, después de bloquear y escribir", async () => {
      dos();
      const res = await PATCH(makeReq({ ...body, descripcion: "  Aumento  " }));
      expect(await res.json()).toEqual({
        success: true,
        articulosActualizados: 2,
        preciosActualizados: 2,
        cambioId: 77,
        superposiciones: { articulos: 0, cambios: [] },
      });
      const { data } = mockedCambioCreate.mock.calls[0][0];
      expect(data).toMatchObject({
        TenantId: BigInt(1),
        Numero: 5,
        Estado: "APLICADO",
        Descripcion: "Aumento",
        CantidadArticulos: 1,
        Regla: { objetivo: "todas_las_listas", listaPrecioId: null, tipo: "incremento_porcentaje", valor: 10 },
      });
      expect(data.FechaAplicacion).toBeInstanceOf(Date);
      expect(mockedDetalleCreate.mock.calls[0][0].data).toEqual([
        {
          TenantId: BigInt(1),
          CambioId: BigInt(77),
          ArticuloId: BigInt(1),
          ListaPrecioId: BigInt(1),
          PrecioAnterior: 1300,
          PrecioNuevo: 1330,
          PorcentajeNuevo: 33,
          AplicadoEn: data.FechaAplicacion,
          Resultado: "APLICADO",
        },
      ]);

      const [bloqueo, , numero] = mockedQueryRaw.mock.invocationCallOrder;
      const [lectura] = mockedFindMany.mock.invocationCallOrder;
      const escritura = mockedExecuteRaw.mock.invocationCallOrder.at(-1)!;
      expect(String(mockedQueryRaw.mock.calls[0][0])).toContain("FOR NO KEY UPDATE");
      expect(bloqueo).toBeLessThan(lectura);
      expect(lectura).toBeLessThan(escritura);
      expect(escritura).toBeLessThan(numero);
    });

    it("si ningún precio cambia, no crea historial", async () => {
      dos();
      const res = await PATCH(makeReq({ ...body, valor: 0 }));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ preciosActualizados: 2, cambioId: null });
      expect(mockedCambioCreate).not.toHaveBeenCalled();
    });

    it("si falla el historial, falla todo dentro de la misma transacción", async () => {
      dos();
      vi.spyOn(console, "error").mockImplementationOnce(() => {});
      mockedDetalleCreate.mockRejectedValueOnce(new Error("sin espacio"));
      expect((await PATCH(makeReq(body))).status).toBe(500);
      expect(mockedTransaction).toHaveBeenCalledTimes(1);
    });

    it("un artículo dado de baja se sigue actualizando (C10)", async () => {
      mockedFindMany.mockResolvedValue([
        { ...articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]), EstaEliminado: true },
      ]);
      expect((await PATCH(makeReq(body))).status).toBe(200);
      expect(updatesPrecioLista()).toEqual([{ id: 10, precioFinal: 1330, porcentaje: 33 }]);
    });

    it("informa lo que ya estaba programado (C1)", async () => {
      dos();
      programados = [
        { Id: BigInt(9), Numero: 3, VigenteDesde: new Date("2026-12-31T00:00:00Z"), ArticuloId: BigInt(1) },
      ];
      const data = await (await PATCH(makeReq(body))).json();
      expect(data.superposiciones).toEqual({
        articulos: 1,
        cambios: [{ id: 9, numero: 3, fecha: "2026-12-31", articulos: 1 }],
      });
    });

    it("lista específica: sin lista o con la de otro comercio, 400", async () => {
      const lista = { ...body, objetivo: "lista_especifica" };
      expect((await PATCH(makeReq(lista))).status).toBe(400);
      mockedListaCount.mockResolvedValue(0);
      expect((await PATCH(makeReq({ ...lista, listaPrecioId: 5 }))).status).toBe(400);
      expect(mockedListaCount.mock.calls[0][0].where.TenantId).toBe(BigInt(1));
      expect(mockedTransaction).not.toHaveBeenCalled();
    });

    it("un costo que el redondeo deja en 0 se omite y se informa", async () => {
      mockedFindMany.mockResolvedValue([articulo(1, 0.5, [])]);
      const res = await PATCH(
        makeReq({ ...body, objetivo: "costo", redondear: true, redondeoTipo: "floor" }),
      );
      expect(res.status).toBe(422);
      expect((await res.json()).detalles[0]).toMatch(/costo resultante/i);
    });
  });

  describe("programar (SPEC-PREC-001 D1, PD8)", () => {
    const body = {
      articuloIds: [1, 2],
      objetivo: "costo",
      tipo: "incremento_porcentaje",
      valor: 8,
      vigenteDesde: "2026-12-07",
    };
    beforeEach(() => {
      // 01:00 UTC del 03/12 todavía es 02/12 en Argentina
      vi.useFakeTimers({ now: new Date("2026-12-03T01:00:00Z"), toFake: ["Date"] });
      mockedFindMany.mockResolvedValue([
        articulo(1, 1000, [{ id: 10, lista: 1, porc: 30, final: 1300 }]),
        { ...articulo(2, 1000, []), EstaEliminado: true },
      ]);
    });
    afterEach(() => vi.useRealTimers());

    it("guarda el cambio sin tocar precios ni programar los dados de baja", async () => {
      programados = [
        { Id: BigInt(9), Numero: 3, VigenteDesde: new Date("2026-12-05T00:00:00Z"), ArticuloId: BigInt(1) },
      ];
      const res = await PATCH(makeReq(body));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        cambioId: 77,
        numero: 5,
        vigenteDesde: "2026-12-07",
        articulos: 1,
        omitidos: 1,
        renglones: 2,
        superposiciones: {
          articulos: 1,
          cambios: [{ id: 9, numero: 3, fecha: "2026-12-05", articulos: 1 }],
        },
        advertencias: ["Artículo Id=2: está dado de baja, no se programa"],
        aviso: null,
      });
      expect(updatesCosto()).toEqual([]);
      expect(updatesPrecioLista()).toEqual([]);
      const { data } = mockedCambioCreate.mock.calls[0][0];
      expect(data.VigenteDesde).toEqual(new Date("2026-12-07T00:00:00Z"));
      expect(data).not.toHaveProperty("Estado");
      expect(
        mockedDetalleCreate.mock.calls[0][0].data.map((d: Record<string, unknown>) => [
          d.ListaPrecioId, d.PrecioAnterior, d.PrecioNuevo, d.PorcentajeNuevo, d.AplicadoEn,
        ]),
      ).toEqual([
        [null, 1000, 1080, null, undefined],
        [BigInt(1), 1300, 1404, 30, undefined],
      ]);
    });

    it.each([
      ["2026-12-03", 200],
      ["2027-03-02", 200],
      ["2027-03-03", 400],
      ["2026-02-30", 400],
      ["", 400],
    ])("fecha %s: %d", async (vigenteDesde, status) => {
      expect((await PATCH(makeReq({ ...body, vigenteDesde }))).status).toBe(status);
    });

    it.each(["2026-12-02", "2026-12-01"])("hoy o antes (%s): 400 con el mensaje", async (vigenteDesde) => {
      const res = await PATCH(makeReq({ ...body, vigenteDesde }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toBe(
        "Elegí una fecha a partir de mañana o aplicalo ahora",
      );
      expect(mockedTransaction).not.toHaveBeenCalled();
    });

    it("si no cambia ningún precio, 422 y no guarda nada", async () => {
      expect((await PATCH(makeReq({ ...body, valor: 0 }))).status).toBe(422);
      expect(mockedCambioCreate).not.toHaveBeenCalled();
    });

    it("descripción de más de 200 caracteres: 400", async () => {
      expect((await PATCH(makeReq({ ...body, descripcion: "a".repeat(201) }))).status).toBe(400);
    });
  });
});
