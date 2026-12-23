/**
 * Lecturas de las compras de la propia tienda (SPEC-PROV-009, `TIENDA-1`, R4). Prisma mockeado: se
 * verifica que CADA consulta filtra por `TenantId` de la tienda de la sesión, y el resultado.
 */
import { describe, it, expect, vi } from "vitest";
import {
  buscarCompraParecida,
  leerObservacionesNcDelPedido,
  leerPagadoEnLaCompra,
  leerPagosAlProveedorDelPedido,
} from "./comprasTienda";

const TIENDA = 100n;

function crearDb(fila: unknown = null) {
  return {
    comprobante: { findFirst: vi.fn(async () => fila as never) },
    formaPago: { findMany: vi.fn(async () => [] as never[]) },
    comprobante_CtaCteProveedor: { findMany: vi.fn(async () => [] as never[]) },
    comprobante_Compra: { findMany: vi.fn(async () => [] as never[]) },
  };
}

const params = {
  tiendaTenantId: TIENDA,
  proveedorLocalId: 9n,
  pedidoId: 1n,
  total: 36000,
  desde: new Date("2026-11-15T15:00:00Z"),
};

describe("buscarCompraParecida (D19)", () => {
  it("busca una compra de la tienda al proveedor local, del mismo total, que no sea de este pedido", async () => {
    const db = crearDb({ Id: 77n, Fecha: new Date("2026-12-05T15:00:00Z"), Total: "36000.00" });
    const r = await buscarCompraParecida(db as never, params);

    expect(r).toEqual({ id: 77, fecha: new Date("2026-12-05T15:00:00Z"), total: 36000 });
    expect(db.comprobante.findFirst).toHaveBeenCalledWith({
      where: {
        TenantId: TIENDA,
        TipoComprobante: 8,
        EstaEliminado: false,
        Total: 36000,
        Fecha: { gte: new Date("2026-11-15T15:00:00Z") },
        Comprobante_Compra: {
          is: { ProveedorId: 9n, OR: [{ PedidoB2BId: null }, { PedidoB2BId: { not: 1n } }] },
        },
      },
      orderBy: { Fecha: "desc" },
      select: { Id: true, Fecha: true, Total: true },
    });
  });

  it("sin compra parecida devuelve null", async () => {
    expect(await buscarCompraParecida(crearDb(null) as never, params)).toBeNull();
  });
});

describe("leerPagadoEnLaCompra", () => {
  it("suma las formas de pago que no son cuenta corriente, de esa compra y de la tienda", async () => {
    const db = crearDb();
    db.formaPago.findMany.mockResolvedValue([{ Monto: "20000.10" }, { Monto: "0.20" }] as never[]);
    const r = await leerPagadoEnLaCompra(db as never, { tiendaTenantId: TIENDA, compraId: 400n });
    expect(r).toBe(20000.3);
    expect(db.formaPago.findMany).toHaveBeenCalledWith({
      where: { TenantId: TIENDA, ComprobanteId: 400n, EstaEliminado: false, TipoPago: { not: 4 } },
      select: { Monto: true },
    });
  });
});

describe("leerPagosAlProveedorDelPedido", () => {
  it("suma los pagos tipo 9 de ese pedido, filtrando por la tienda de la sesión", async () => {
    const db = crearDb();
    db.comprobante_CtaCteProveedor.findMany.mockResolvedValue([
      { Comprobante: { Total: "100000.00" } },
      { Comprobante: { Total: "50.50" } },
    ] as never[]);
    const r = await leerPagosAlProveedorDelPedido(db as never, { tiendaTenantId: TIENDA, pedidoId: 123n });
    expect(r).toBe(100050.5);
    expect(db.comprobante_CtaCteProveedor.findMany).toHaveBeenCalledWith({
      where: {
        PedidoB2BId: 123n,
        Comprobante: { TenantId: TIENDA, EstaEliminado: false, TipoComprobante: 9 },
      },
      select: { Comprobante: { select: { Total: true } } },
    });
  });
});

describe("leerObservacionesNcDelPedido", () => {
  it("devuelve las observaciones de las NC de proveedor (tipo 13) de ese pedido y de la tienda", async () => {
    const db = crearDb();
    db.comprobante_Compra.findMany.mockResolvedValue([
      { Observacion: "NC 1 de P [nc:10]" },
      { Observacion: null },
    ] as never[]);
    const r = await leerObservacionesNcDelPedido(db as never, { tiendaTenantId: TIENDA, pedidoId: 123n });
    expect(r).toEqual(["NC 1 de P [nc:10]", null]);
    expect(db.comprobante_Compra.findMany).toHaveBeenCalledWith({
      where: {
        PedidoB2BId: 123n,
        Comprobante: { TenantId: TIENDA, EstaEliminado: false, TipoComprobante: 13 },
      },
      select: { Observacion: true },
    });
  });
});

describe("todas las consultas filtran por la tienda de la sesión (R4)", () => {
  it("con otra tienda, el TenantId del where es el de esa tienda", async () => {
    const db = crearDb();
    const otra = 999n;
    await buscarCompraParecida(db as never, { ...params, tiendaTenantId: otra });
    await leerPagadoEnLaCompra(db as never, { tiendaTenantId: otra, compraId: 1n });
    await leerPagosAlProveedorDelPedido(db as never, { tiendaTenantId: otra, pedidoId: 1n });
    await leerObservacionesNcDelPedido(db as never, { tiendaTenantId: otra, pedidoId: 1n });

    const donde = (mock: { mock: { calls: unknown[][] } }) => (mock.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(donde(db.comprobante.findFirst).TenantId).toBe(otra);
    expect(donde(db.formaPago.findMany).TenantId).toBe(otra);
    expect((donde(db.comprobante_CtaCteProveedor.findMany).Comprobante as { TenantId: bigint }).TenantId).toBe(otra);
    expect((donde(db.comprobante_Compra.findMany).Comprobante as { TenantId: bigint }).TenantId).toBe(otra);
  });
});
