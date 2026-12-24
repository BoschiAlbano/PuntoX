import { describe, expect, it, vi } from "vitest";
import {
  MOTIVO_BAJA_ROTURA_REPARTO,
  MOTIVO_BAJA_VENCIDO_REPARTO,
  registrarBaja,
  type TxBajas,
} from "./bajas";

type Articulo = {
  Id: bigint;
  DescuentaStock: boolean;
  EsCombo: boolean;
  ArticulosCombo: { ComponenteId: bigint; CantidadRequerida: string }[];
} | null;

function armarTx(opts: {
  articulo?: Articulo;
  sucursales?: number;
  motivo?: { Id: bigint } | null;
}) {
  const articulo: Articulo =
    opts.articulo === undefined
      ? { Id: 10n, DescuentaStock: true, EsCombo: false, ArticulosCombo: [] }
      : opts.articulo;
  const articuloFindFirst = vi.fn().mockResolvedValue(articulo);
  const sucursalCount = vi.fn().mockResolvedValue(opts.sucursales ?? 1);
  const motivoFindFirst = vi.fn().mockResolvedValue(opts.motivo ?? null);
  const motivoCreate = vi.fn().mockResolvedValue({ Id: 77n });
  const bajaCreate = vi.fn().mockImplementation(async ({ data }) => ({ Id: 1n, ...data }));
  const stockUpsert = vi.fn().mockResolvedValue({});
  const tx = {
    articulo: { findFirst: articuloFindFirst },
    articuloStock: { upsert: stockUpsert },
    sucursal: { count: sucursalCount },
    motivoBajas: { findFirst: motivoFindFirst, create: motivoCreate },
    bajaArticulo: { create: bajaCreate },
  } as unknown as TxBajas;
  return { tx, articuloFindFirst, sucursalCount, motivoFindFirst, motivoCreate, bajaCreate, stockUpsert };
}

const base = {
  tenantId: 1,
  sucursalId: 5,
  articuloId: 10,
  cantidad: 3,
  motivo: MOTIVO_BAJA_ROTURA_REPARTO,
  usuarioId: 20,
};

describe("registrarBaja", () => {
  it("exporta los textos de los motivos de reparto", () => {
    expect(MOTIVO_BAJA_ROTURA_REPARTO).toBe("Rotura en reparto");
    expect(MOTIVO_BAJA_VENCIDO_REPARTO).toBe("Vencido en reparto");
  });

  it("usa el motivo existente del comercio sin crear otro", async () => {
    const m = armarTx({ motivo: { Id: 55n } });
    await registrarBaja(m.tx, base);
    expect(m.motivoCreate).not.toHaveBeenCalled();
    expect(m.motivoFindFirst).toHaveBeenCalledWith({
      where: {
        TenantId: 1n,
        EstaEliminado: false,
        Descripcion: { equals: "Rotura en reparto", mode: "insensitive" },
      },
      select: { Id: true },
    });
    expect(m.bajaCreate.mock.calls[0][0].data.MotivoBajaId).toBe(55n);
  });

  it("crea el motivo si el comercio no lo tiene", async () => {
    const m = armarTx({ motivo: null });
    await registrarBaja(m.tx, { ...base, motivo: "  Vencido en reparto " });
    expect(m.motivoCreate).toHaveBeenCalledWith({
      data: { TenantId: 1n, Descripcion: "Vencido en reparto", EstaEliminado: false },
      select: { Id: true },
    });
    expect(m.bajaCreate.mock.calls[0][0].data.MotivoBajaId).toBe(77n);
  });

  it("crea la baja con sucursal, usuario, responsable y observación", async () => {
    const m = armarTx({ motivo: { Id: 55n } });
    const baja = await registrarBaja(m.tx, {
      ...base,
      responsableUsuarioId: 30,
      observacion: "Caja golpeada",
    });
    const data = m.bajaCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      TenantId: 1n,
      SucursalId: 5n,
      ArticuloId: 10n,
      Cantidad: 3,
      Observacion: "Caja golpeada",
      EstaEliminado: false,
      UsuarioId: 20n,
      ResponsableUsuarioId: 30n,
    });
    expect(data.Fecha).toBeInstanceOf(Date);
    expect(baja).toMatchObject({ Id: 1n, UsuarioId: 20n });
  });

  it("sin responsable ni observación guarda null y texto vacío; trunca la observación a 400", async () => {
    const m = armarTx({ motivo: { Id: 55n } });
    await registrarBaja(m.tx, base);
    expect(m.bajaCreate.mock.calls[0][0].data).toMatchObject({
      ResponsableUsuarioId: null,
      Observacion: "",
    });
    await registrarBaja(m.tx, { ...base, observacion: "x".repeat(500) });
    expect(m.bajaCreate.mock.calls[1][0].data.Observacion).toHaveLength(400);
  });

  it("baja el stock de la sucursal, aunque quede negativo", async () => {
    const m = armarTx({ motivo: { Id: 55n } });
    await registrarBaja(m.tx, base);
    expect(m.stockUpsert).toHaveBeenCalledTimes(1);
    expect(m.stockUpsert).toHaveBeenCalledWith({
      where: { ArticuloId_SucursalId: { ArticuloId: 10n, SucursalId: 5n } },
      update: { Stock: { decrement: 3 } },
      create: { ArticuloId: 10n, SucursalId: 5n, TenantId: 1n, Stock: -3 },
    });
  });

  it("un artículo que no descuenta stock registra la baja sin tocar el stock", async () => {
    const m = armarTx({
      motivo: { Id: 55n },
      articulo: { Id: 10n, DescuentaStock: false, EsCombo: false, ArticulosCombo: [] },
    });
    await registrarBaja(m.tx, base);
    expect(m.bajaCreate).toHaveBeenCalledTimes(1);
    expect(m.stockUpsert).not.toHaveBeenCalled();
  });

  it("un combo baja el stock de sus componentes, no el del combo", async () => {
    const m = armarTx({
      motivo: { Id: 55n },
      articulo: {
        Id: 10n,
        DescuentaStock: true,
        EsCombo: true,
        ArticulosCombo: [
          { ComponenteId: 101n, CantidadRequerida: "2" },
          { ComponenteId: 102n, CantidadRequerida: "0.5" },
        ],
      },
    });
    await registrarBaja(m.tx, base);
    expect(m.bajaCreate.mock.calls[0][0].data.ArticuloId).toBe(10n);
    expect(m.stockUpsert).toHaveBeenCalledTimes(2);
    expect(m.stockUpsert.mock.calls[0][0]).toMatchObject({
      where: { ArticuloId_SucursalId: { ArticuloId: 101n, SucursalId: 5n } },
      update: { Stock: { decrement: 6 } },
      create: { Stock: -6 },
    });
    expect(m.stockUpsert.mock.calls[1][0]).toMatchObject({
      where: { ArticuloId_SucursalId: { ArticuloId: 102n, SucursalId: 5n } },
      update: { Stock: { decrement: 1.5 } },
    });
  });

  it("filtra por comercio: un artículo de otro comercio se rechaza con 404 sin escribir nada", async () => {
    const m = armarTx({ articulo: null });
    await expect(registrarBaja(m.tx, base)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.articuloFindFirst.mock.calls[0][0].where).toEqual({ Id: 10n, TenantId: 1n });
    expect(m.bajaCreate).not.toHaveBeenCalled();
    expect(m.motivoCreate).not.toHaveBeenCalled();
    expect(m.stockUpsert).not.toHaveBeenCalled();
  });

  it("rechaza una sucursal que no es del comercio", async () => {
    const m = armarTx({ sucursales: 0 });
    await expect(registrarBaja(m.tx, base)).rejects.toMatchObject({ statusCode: 400 });
    expect(m.sucursalCount.mock.calls[0][0].where).toMatchObject({ Id: 5n, TenantId: 1n });
    expect(m.bajaCreate).not.toHaveBeenCalled();
  });

  it.each([0, -2, Number.NaN, Number.POSITIVE_INFINITY, 0.0004])(
    "rechaza la cantidad inválida %s",
    async (cantidad) => {
      const m = armarTx({});
      await expect(registrarBaja(m.tx, { ...base, cantidad })).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(m.bajaCreate).not.toHaveBeenCalled();
      expect(m.stockUpsert).not.toHaveBeenCalled();
    },
  );

  it.each([
    [0.125, 0.125],
    [0.001, 0.001],
    [0.0005, 0.001],
    [1.2344, 1.234],
  ])("con 3 decimales: una baja de %s baja %s (R5, A6)", async (cantidad, esperado) => {
    const m = armarTx({ motivo: { Id: 55n } });
    await registrarBaja(m.tx, { ...base, cantidad });
    expect(m.bajaCreate.mock.calls[0][0].data.Cantidad).toBe(esperado);
    expect(m.stockUpsert.mock.calls[0][0]).toMatchObject({
      update: { Stock: { decrement: esperado } },
      create: { Stock: -esperado },
    });
  });

  it.each([
    // 3 × 0,1 da 0,30000000000000004 sin redondear (E6).
    [3, "0.100", 0.3],
    [3, "0.355", 1.065],
    [0.355, "2", 0.71],
    [0.125, "0.5", 0.063],
  ])("combo: %s × %s baja %s del componente (D4)", async (cantidad, requerido, esperado) => {
    const m = armarTx({
      motivo: { Id: 55n },
      articulo: {
        Id: 10n,
        DescuentaStock: true,
        EsCombo: true,
        ArticulosCombo: [{ ComponenteId: 101n, CantidadRequerida: requerido }],
      },
    });
    await registrarBaja(m.tx, { ...base, cantidad });
    expect(m.stockUpsert.mock.calls[0][0]).toMatchObject({
      update: { Stock: { decrement: esperado } },
      create: { Stock: -esperado },
    });
  });

  it("rechaza un motivo vacío", async () => {
    const m = armarTx({});
    await expect(registrarBaja(m.tx, { ...base, motivo: "   " })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(m.bajaCreate).not.toHaveBeenCalled();
  });
});
