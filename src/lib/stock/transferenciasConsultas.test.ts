import { describe, expect, it, vi } from "vitest";
import {
  buscarArticulos,
  cantidadSugerida,
  detalleTransferencia,
  diasPendiente,
  listarTransferencias,
  sugerirTransferencia,
} from "./transferenciasConsultas";

vi.mock("@/DB/prisma", () => ({ default: {} }));

describe("cantidadSugerida (D9, PD10 y Q8)", () => {
  const base = { minimo: 10, stockDestino: 2, enCamino: 0, disponibleOrigen: 40, tipoVenta: "UNIDAD" as const };
  it.each([
    ["mínimo 10, stock 2 y 40 en el origen: 8", {}, 8],
    ["tope en lo que tiene el origen", { disponibleOrigen: 5 }, 5],
    ["el origen no tiene", { disponibleOrigen: 0 }, 0],
    ["origen con disponible negativo", { disponibleOrigen: -3 }, 0],
    ["8 en camino cubren el mínimo", { enCamino: 8 }, null],
    ["3 en camino: faltan 5", { enCamino: 3 }, 5],
    ["justo en el mínimo: al menos 1", { stockDestino: 10 }, 1],
    ["justo en el mínimo y algo en camino", { stockDestino: 10, enCamino: 1 }, null],
    ["stock negativo en el destino", { stockDestino: -3 }, 13],
    ["por unidad va entero, hacia arriba", { stockDestino: 2.5 }, 8],
    ["por unidad no pide la fracción del origen", { disponibleOrigen: 2.5 }, 2],
    ["por peso, con decimales", { stockDestino: 2.355, tipoVenta: "PESO" as const }, 7.645],
  ])("%s", (_, extra, esperado) => {
    expect(cantidadSugerida({ ...base, ...extra })).toBe(esperado);
  });
});

describe("diasPendiente (D10)", () => {
  const ahora = new Date("2026-12-23T15:00:00Z");
  it("solo una enviada con más de 2 días, en días de Argentina", () => {
    expect(diasPendiente("ENVIADA", new Date("2026-12-20T15:00:00Z"), ahora)).toBe(3);
    expect(diasPendiente("ENVIADA", new Date("2026-12-21T15:00:00Z"), ahora)).toBeNull();
    // 21/12 01:00 UTC todavía es 20/12 en Argentina
    expect(diasPendiente("ENVIADA", new Date("2026-12-21T01:00:00Z"), ahora)).toBe(3);
    expect(diasPendiente("RECIBIDA", new Date("2026-12-01T15:00:00Z"), ahora)).toBeNull();
    expect(diasPendiente("BORRADOR", null, ahora)).toBeNull();
  });
});

describe("listarTransferencias (PD9)", () => {
  const armar = () => ({ transferenciaStock: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) } });
  const base = { tenantId: 7, sucursalId: 2, page: 2, limit: 10 };

  it("el destino solo ve las que ya se enviaron", async () => {
    const db = armar();
    await listarTransferencias(db as never, base);
    expect(db.transferenciaStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          TenantId: 7n,
          AND: [{ OR: [{ SucursalOrigenId: 2n }, { SucursalDestinoId: 2n, FechaEnvio: { not: null } }] }],
        },
        skip: 10,
        take: 10,
      }),
    );
  });

  it("aplica estado, dirección, diferencias y busca por número o sucursal", async () => {
    const db = armar();
    await listarTransferencias(db as never, {
      ...base,
      todas: true,
      estados: ["ENVIADA"],
      direccion: "ENVIADAS",
      conDiferencias: true,
      q: "12",
    });
    const llamada = db.transferenciaStock.count.mock.calls[0] as unknown as [{ where: { TenantId: bigint; AND: unknown[] } }];
    const { where } = llamada[0];
    expect(where.TenantId).toBe(7n);
    expect(where.AND).toEqual([
      { SucursalOrigenId: 2n },
      { Estado: { in: ["ENVIADA"] } },
      { ConDiferencias: true },
      { OR: [{ Numero: 12 }, expect.anything(), expect.anything()] },
    ]);
  });
});

describe("detalleTransferencia", () => {
  it("lo que no se puede ver no existe (404), filtrado por comercio y sucursal", async () => {
    const db = { transferenciaStock: { findFirst: vi.fn(async (_: unknown) => null) } };
    await expect(
      detalleTransferencia(db as never, { tenantId: 7, id: 50, alcance: { sucursalIds: [3] } }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(db.transferenciaStock.findFirst.mock.calls[0][0]).toMatchObject({
      where: {
        Id: 50n,
        TenantId: 7n,
        OR: [{ OR: [{ SucursalOrigenId: 3n }, { SucursalDestinoId: 3n, FechaEnvio: { not: null } }] }],
      },
    });
  });
});

describe("armado", () => {
  const stock = [
    { ArticuloId: 11n, SucursalId: 1n, Stock: "40", CantidadReservada: "10" },
    { ArticuloId: 11n, SucursalId: 2n, Stock: "2", CantidadReservada: "0" },
  ];
  const params = { tenantId: 7, sucursalId: 1, sucursalDestinoId: 2 };

  it("el buscador no ofrece combos ni artículos sin stock, y muestra el disponible del origen", async () => {
    const yerba = { Id: 11n, Codigo: 5, CodigoBarra: "779", Descripcion: "Yerba", TipoVenta: "UNIDAD" };
    const db = {
      sucursal: { count: vi.fn(async () => 1) },
      articulo: { findMany: vi.fn(async (_: unknown) => [yerba]) },
      articuloStock: { findMany: vi.fn(async () => stock) },
    };
    const r = await buscarArticulos(db as never, { ...params, q: "yer" });
    expect(r).toEqual([
      { articuloId: 11, codigo: 5, codigoBarra: "779", descripcion: "Yerba", tipoVenta: "UNIDAD", disponibleOrigen: 30, stockDestino: 2 },
    ]);
    for (const [args] of db.articulo.findMany.mock.calls) {
      expect(args).toMatchObject({ where: { TenantId: 7n, EstaEliminado: false, DescuentaStock: true, EsCombo: false } });
    }
  });

  it("un destino de otro comercio, o el mismo origen, responde 404", async () => {
    const db = { sucursal: { count: vi.fn(async () => 0) } };
    await expect(buscarArticulos(db as never, { ...params, q: "y" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(sugerirTransferencia(db as never, { ...params, sucursalDestinoId: 1 })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("la sugerencia informa aparte lo que el origen no tiene y saltea lo que está en camino", async () => {
    const fila = (Id: bigint, Descripcion: string) => ({
      Id, Codigo: Number(Id), CodigoBarra: "", Descripcion, TipoVenta: "UNIDAD", Stock: "2", Minimo: "10",
    });
    const db = {
      sucursal: { count: vi.fn(async () => 1) },
      $queryRaw: vi.fn(async () => [fila(11n, "Yerba"), fila(12n, "Azúcar"), fila(13n, "Café")]),
      articuloStock: {
        findMany: vi.fn(async () => [
          ...stock,
          { ArticuloId: 12n, SucursalId: 2n, Stock: "2", CantidadReservada: "0" },
          { ArticuloId: 13n, SucursalId: 1n, Stock: "50", CantidadReservada: "0" },
          { ArticuloId: 13n, SucursalId: 2n, Stock: "2", CantidadReservada: "0" },
        ]),
      },
      detalleTransferenciaStock: { groupBy: vi.fn(async () => [{ ArticuloId: 13n, _sum: { CantidadEnviada: "8" } }]) },
    };
    const r = await sugerirTransferencia(db as never, params);
    expect(r.articulos).toEqual([expect.objectContaining({ articuloId: 11, cantidad: 8, disponibleOrigen: 30 })]);
    expect(r.sinStock).toEqual([{ articuloId: 12, descripcion: "Azúcar" }]);
  });
});
