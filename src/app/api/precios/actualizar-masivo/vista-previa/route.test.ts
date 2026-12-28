/** Tests de POST /api/precios/actualizar-masivo/vista-previa (SPEC-PREC-001 PD7, D8, C1). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
// Sin $transaction ni métodos de escritura: si la ruta guardara algo, fallaría
vi.mock("@/DB/prisma", () => ({
  default: {
    articulo: { findMany: vi.fn() },
    listaPrecio: { count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

const findMany = prisma.articulo.findMany as unknown as ReturnType<typeof vi.fn>;
const queryRaw = prisma.$queryRaw as unknown as ReturnType<typeof vi.fn>;

const post = (extra: object = {}) =>
  POST(
    new NextRequest("http://localhost/api/precios/actualizar-masivo/vista-previa", {
      method: "POST",
      body: JSON.stringify({
        articuloIds: [1, 2, 3],
        objetivo: "costo",
        tipo: "incremento_porcentaje",
        valor: 8,
        ...extra,
      }),
    }),
  );

const articulo = (id: number, costo: number, EstaEliminado = false) => ({
  Id: BigInt(id),
  PrecioCosto: costo,
  EstaEliminado,
  Precios: [{ ListaPrecioId: BigInt(1), PorcentajeGanancia: 30, PrecioFinal: costo * 1.3 }],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 1 } as never);
  findMany.mockResolvedValue([articulo(1, 1000), articulo(2, 1000, true), articulo(3, 0)]);
  const lunes = { Id: BigInt(9), Numero: 3, VigenteDesde: new Date("2099-12-05T00:00:00Z") };
  const jueves = { Id: BigInt(8), Numero: 4, VigenteDesde: new Date("2099-12-08T00:00:00Z") };
  queryRaw.mockResolvedValue([
    { ...lunes, ArticuloId: BigInt(1) },
    { ...lunes, ArticuloId: BigInt(2) },
    { ...jueves, ArticuloId: BigInt(1) },
  ]);
});

describe("POST vista previa de precios", () => {
  it("cuenta artículos y renglones, y agrupa lo ya programado", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      articulos: 2,
      omitidos: 1,
      renglones: 4,
      superposiciones: {
        articulos: 2,
        cambios: [
          { id: 9, numero: 3, fecha: "2099-12-05", articulos: 2 },
          { id: 8, numero: 4, fecha: "2099-12-08", articulos: 1 },
        ],
      },
      aviso: null,
    });
    expect(findMany.mock.calls[0][0].where.TenantId).toBe(BigInt(1));
    const [sql, ids, tenantDetalle, tenantCambio] = queryRaw.mock.calls[0];
    expect(String(sql)).toContain("'PROGRAMADO'");
    expect(ids).toEqual([BigInt(1), BigInt(2)]);
    expect([tenantDetalle, tenantCambio]).toEqual([BigInt(1), BigInt(1)]);
  });

  it("al programar, los dados de baja cuentan como omitidos", async () => {
    const manana = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(await (await post({ vigenteDesde: manana })).json()).toMatchObject({
      articulos: 1,
      omitidos: 2,
      renglones: 2,
    });
  });

  it("si no cambia nada responde ceros, sin buscar superposiciones", async () => {
    expect(await (await post({ valor: 0 })).json()).toEqual({
      articulos: 0,
      omitidos: 1,
      renglones: 0,
      superposiciones: { articulos: 0, cambios: [] },
      aviso: null,
    });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("valida igual que el PATCH: fecha pasada y lista sin elegir, 400", async () => {
    expect((await post({ vigenteDesde: "2020-01-01" })).status).toBe(400);
    expect((await post({ objetivo: "lista_especifica" })).status).toBe(400);
  });
});
