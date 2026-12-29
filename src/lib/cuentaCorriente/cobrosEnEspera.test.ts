import { describe, expect, it, vi } from "vitest";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { AppErrorClass } from "@/lib/errors/types";
import { resolverCobrosDelPedido, resolverCobrosEnEspera } from "./cobrosEnEspera";

const T = TIPO_COMPROBANTE_VENTA;

interface Cobro {
  Id: bigint;
  TenantId: bigint;
  ClienteId: bigint;
  EsperaFactura: boolean;
  FacturaImputadaId: bigint | null;
}
interface Factura {
  Id: bigint;
  TenantId: bigint;
  TipoComprobante: number;
  ClienteCC: bigint[]; // clientes con parte en cuenta corriente
  EstaEliminado?: boolean;
}

/** `tx` simulado: cobros (tipo 7) y facturas en memoria, con los filtros que usa la función. */
function txCon(cobros: Cobro[], facturas: Factura[]) {
  const findMany = vi.fn(async ({ where }: any) =>
    cobros
      .filter(
        (c) =>
          where.Id.in.includes(c.Id) &&
          c.TenantId === where.TenantId &&
          where.TipoComprobante === T.CUENTA_CORRIENTE_CLIENTE,
      )
      .map((c) => ({
        Id: c.Id,
        Comprobante_CuentaCorriente: { ClienteId: c.ClienteId, EsperaFactura: c.EsperaFactura },
      })),
  );
  const findFirst = vi.fn(async ({ where }: any) => {
    const f = facturas.find(
      (x) =>
        x.Id === where.Id &&
        x.TenantId === where.TenantId &&
        !x.EstaEliminado &&
        where.TipoComprobante.in.includes(x.TipoComprobante),
    );
    return f
      ? { FormaPago: f.ClienteCC.map((ClienteId) => ({ FormaPago_CtaCte: { ClienteId } })) }
      : null;
  });
  const updateMany = vi.fn(async ({ where, data }: any) => {
    let count = 0;
    for (const c of cobros) {
      if (!where.Id.in.includes(c.Id) || c.TenantId !== where.Comprobante.TenantId) continue;
      if (where.EsperaFactura !== c.EsperaFactura) continue;
      c.EsperaFactura = data.EsperaFactura;
      if ("FacturaImputadaId" in data) c.FacturaImputadaId = data.FacturaImputadaId;
      count++;
    }
    return { count };
  });
  return {
    tx: { comprobante: { findMany, findFirst }, comprobante_CuentaCorriente: { updateMany } } as any,
    findFirst,
    updateMany,
  };
}

const cobro = (Id: bigint, extra: Partial<Cobro> = {}): Cobro => ({
  Id,
  TenantId: 1n,
  ClienteId: 10n,
  EsperaFactura: true,
  FacturaImputadaId: null,
  ...extra,
});
const factura = (Id: bigint, extra: Partial<Factura> = {}): Factura => ({
  Id,
  TenantId: 1n,
  TipoComprobante: T.FACTURA_B,
  ClienteCC: [10n],
  ...extra,
});

const capturar = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as AppErrorClass | null;

describe("resolverCobrosEnEspera (D10, R12)", () => {
  it("con una factura del mismo cliente y comercio: la aplica y deja de esperar", async () => {
    const cobros = [cobro(1n), cobro(2n)];
    const { tx, updateMany } = txCon(cobros, [factura(100n)]);
    await resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n, 2n], facturaId: 100n });
    expect(cobros.map((c) => [c.EsperaFactura, c.FacturaImputadaId])).toEqual([
      [false, 100n],
      [false, 100n],
    ]);
    // Filtra por comercio y solo toca los que esperan
    expect(updateMany).toHaveBeenCalledWith({
      where: { Id: { in: [1n, 2n] }, EsperaFactura: true, Comprobante: { TenantId: 1n } },
      data: { EsperaFactura: false, FacturaImputadaId: 100n },
    });
  });

  it("sin factura (pedido anulado): solo deja de esperar, sin tocar FacturaImputadaId", async () => {
    const cobros = [cobro(1n)];
    const { tx, updateMany, findFirst } = txCon(cobros, []);
    await resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: null });
    expect(cobros[0]).toMatchObject({ EsperaFactura: false, FacturaImputadaId: null });
    expect(updateMany.mock.calls[0][0].data).toEqual({ EsperaFactura: false });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("una factura de otro cliente da 400 y no escribe", async () => {
    const cobros = [cobro(1n)];
    const { tx, updateMany } = txCon(cobros, [factura(100n, { ClienteCC: [11n] })]);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 100n }));
    expect(error?.statusCode).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
    expect(cobros[0].EsperaFactura).toBe(true);
  });

  it("si un cobro de varios es de otro cliente que la factura, da 400", async () => {
    const cobros = [cobro(1n), cobro(2n, { ClienteId: 11n })];
    const { tx, updateMany } = txCon(cobros, [factura(100n)]);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n, 2n], facturaId: 100n }));
    expect(error?.statusCode).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("una factura de otro comercio o inexistente da 400", async () => {
    const { tx, updateMany } = txCon([cobro(1n)], [factura(100n, { TenantId: 2n })]);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 100n }));
    expect(error?.statusCode).toBe(400);
    const sinFactura = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 999n }));
    expect(sinFactura?.statusCode).toBe(400);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("una factura que no es de las que suman al debe (por ejemplo una NC) da 400", async () => {
    const { tx } = txCon([cobro(1n)], [factura(100n, { TipoComprobante: T.NOTA_CREDITO })]);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 100n }));
    expect(error?.statusCode).toBe(400);
  });

  it("resolver dos veces da error (409) y no cambia lo resuelto", async () => {
    const cobros = [cobro(1n)];
    const { tx } = txCon(cobros, [factura(100n), factura(101n)]);
    await resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 100n });
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: 101n }));
    expect(error?.statusCode).toBe(409);
    expect(error?.message).toMatch(/ya está resuelto/);
    expect(cobros[0].FacturaImputadaId).toBe(100n);
    // También sin factura
    const sinFactura = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: null }));
    expect(sinFactura?.statusCode).toBe(409);
  });

  it("un cobro que nunca esperó da 409", async () => {
    const { tx, updateMany } = txCon([cobro(1n, { EsperaFactura: false })], []);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: null }));
    expect(error?.statusCode).toBe(409);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("un cobro de otro comercio o inexistente da 404 y no escribe", async () => {
    const { tx, updateMany } = txCon([cobro(1n, { TenantId: 2n })], []);
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: null }));
    expect(error?.statusCode).toBe(404);
    const mezcla = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n, 5n], facturaId: null }));
    expect(mezcla?.statusCode).toBe(404);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("si otro flujo resolvió el cobro en el medio, el updateMany lo detecta (409)", async () => {
    const cobros = [cobro(1n)];
    const { tx } = txCon(cobros, []);
    // Lo lee esperando, pero cuando escribe ya lo resolvió otro
    tx.comprobante.findMany = vi.fn(async () => [
      { Id: 1n, Comprobante_CuentaCorriente: { ClienteId: 10n, EsperaFactura: true } },
    ]);
    cobros[0].EsperaFactura = false;
    const error = await capturar(resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n], facturaId: null }));
    expect(error?.statusCode).toBe(409);
  });

  it("sin cobros no consulta ni escribe", async () => {
    const { tx, updateMany } = txCon([], []);
    await resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [], facturaId: 100n });
    expect(tx.comprobante.findMany).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("ids repetidos cuentan una sola vez", async () => {
    const cobros = [cobro(1n)];
    const { tx } = txCon(cobros, []);
    await resolverCobrosEnEspera(tx, { tenantId: 1n, cobroIds: [1n, 1n], facturaId: null });
    expect(cobros[0].EsperaFactura).toBe(false);
  });
});

describe("resolverCobrosDelPedido (SPEC-CALLE-003 D14, R9)", () => {
  const armar = (ids: bigint[]) => ({
    comprobante: {
      findMany: vi.fn(async () => ids.map((Id) => ({ Id, Comprobante_CuentaCorriente: { ClienteId: 9n, EsperaFactura: true } }))),
      findFirst: vi.fn(async () => ({ FormaPago: [{ FormaPago_CtaCte: { ClienteId: 9n } }] })),
    },
    comprobante_CuentaCorriente: {
      findMany: vi.fn(async () => ids.map((Id) => ({ Id }))),
      updateMany: vi.fn(async () => ({ count: ids.length })),
    },
  });
  const resolver = (tx: ReturnType<typeof armar>, facturaId: bigint | null) =>
    resolverCobrosDelPedido(tx as never, { tenantId: 7n, pedidoId: 3n, facturaId });

  it("al facturar, los cobros del pedido van a su factura", async () => {
    const tx = armar([801n, 802n]);
    await resolver(tx, 500n);
    expect(tx.comprobante_CuentaCorriente.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { PedidoB2BId: 3n, EsperaFactura: true, Comprobante: { TenantId: 7n, EstaEliminado: false } },
    }));
    expect(tx.comprobante_CuentaCorriente.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { EsperaFactura: false, FacturaImputadaId: 500n } }),
    );
  });

  it("cancelado o rechazado, solo dejan de esperar", async () => {
    const tx = armar([801n]);
    await resolver(tx, null);
    expect(tx.comprobante_CuentaCorriente.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { EsperaFactura: false } }),
    );
  });

  it("sin cobros en espera no escribe nada", async () => {
    const tx = armar([]);
    await resolver(tx, 500n);
    expect(tx.comprobante_CuentaCorriente.updateMany).not.toHaveBeenCalled();
  });
});
