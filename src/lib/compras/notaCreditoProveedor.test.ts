/**
 * crearNotaCreditoProveedor() (SPEC-PROV-009 T04: D9, D18, D24, R6).
 * Prisma mockeado: se verifica lo que escribe y, sobre todo, lo que NO toca.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearNotaCreditoProveedor } from "./notaCreditoProveedor";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { TIPO_COMPROBANTE_COMPRA } from "@/lib/constants/comprobantes";

vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));

const TENANT_ID = 1n;
const SUCURSAL_ID = 42n;
const COMPROBANTE_ID = 300n;

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

function crearTx() {
  return {
    proveedor: { findFirst: vi.fn(async () => ({ Id: 9n }) as unknown) },
    comprobante: {
      findFirst: vi.fn(
        async () => ({ Id: 100n, Comprobante_Compra: { ProveedorId: 9n } }) as unknown,
      ),
      create: vi.fn(async () => ({ Id: COMPROBANTE_ID, Numero: 4 })),
    },
    articulo: {
      findMany: vi.fn(
        async () =>
          [
            { Id: 50n, Codigo: 1050, Descripcion: "Yerba", Iva: { Porcentaje: "21" } },
            { Id: 51n, Codigo: 1051, Descripcion: "Azúcar", Iva: null },
          ] as unknown[],
      ),
      update: vi.fn(async () => ({})),
    },
    comprobante_Compra: { create: vi.fn(async () => ({})) },
    detalleComprobante: { create: vi.fn(async () => ({})) },
    // Todo esto NO se tiene que tocar (D24)
    articuloStock: { upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    precioLista: { update: vi.fn(), updateMany: vi.fn() },
    caja: { updateMany: vi.fn(), count: vi.fn() },
    detalleCaja: { create: vi.fn(), update: vi.fn() },
    formaPago: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    movimiento_CuentaCorrienteProveedor: { create: vi.fn() },
    comprobante_CtaCteProveedor: { create: vi.fn() },
  };
}

function params(extra: Record<string, unknown> = {}) {
  return {
    tx: tx as never,
    tenantId: TENANT_ID,
    usuarioId: 7n,
    empleadoId: 3n,
    sucursalId: SUCURSAL_ID,
    proveedorId: 9n,
    compraOrigenId: 100n,
    pedidoB2BId: 31n,
    observacion: "NC A 0003-00000890",
    renglones: [
      { articuloId: 50n, cantidad: 4, subtotal: 400 },
      { articuloId: 51n, cantidad: 2, subtotal: 100.5 },
    ],
    total: 500.5,
    fecha: new Date("2026-12-10T12:00:00.000Z"),
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(4);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) =>
    cb(tx)) as never);
});

describe("crearNotaCreditoProveedor — lo que registra", () => {
  it("crea el comprobante tipo 13 con el total, numerado por comercio", async () => {
    const nc = await crearNotaCreditoProveedor(params());
    expect(nc.Id).toBe(COMPROBANTE_ID);
    // Numeración por comercio: tipo 13, sin sucursal
    expect(getNextNumeroComprobante).toHaveBeenCalledWith(
      TENANT_ID,
      TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR,
      null,
      tx,
    );
    expect(tx.comprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        TipoComprobante: 13,
        Numero: 4,
        SubTotal: 500.5,
        Total: 500.5,
        Descuento: 0,
        TenantId: TENANT_ID,
        SucursalId: SUCURSAL_ID,
        EstaEliminado: false,
      }),
    });
  });

  it("guarda compra de origen, pedido, MueveStock=false, observación y sin percepciones", async () => {
    await crearNotaCreditoProveedor(params());
    expect(tx.comprobante_Compra.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Id: COMPROBANTE_ID,
        ProveedorId: 9n,
        CompraOrigenId: 100n,
        PedidoB2BId: 31n,
        MueveStock: false,
        Observacion: "NC A 0003-00000890",
        PrecepcionTemp: 0,
        PrecepcionPyP: 0,
        PrecepcionIva: 0,
        PrecepcionIB: 0,
      }),
    });
  });

  it("recorta la observación a 300 y no escribe PedidoB2BId si no viene", async () => {
    await crearNotaCreditoProveedor(params({ observacion: "n".repeat(500), pedidoB2BId: undefined }));
    const { data } = tx.comprobante_Compra.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect((data.Observacion as string).length).toBe(300);
    expect(data).not.toHaveProperty("PedidoB2BId");
  });

  it("crea un renglón por artículo con su código, descripción, IVA y precio unitario", async () => {
    await crearNotaCreditoProveedor(params());
    expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(2);
    expect(tx.detalleComprobante.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        ComprobanteId: COMPROBANTE_ID,
        ArticuloId: 50n,
        Codigo: "1050",
        Descripcion: "Yerba",
        Cantidad: 4,
        Iva: 21,
        Precio: 100,
        SubTotal: 400,
        TenantId: TENANT_ID,
      }),
    });
    expect(tx.detalleComprobante.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ ArticuloId: 51n, Iva: 0, Precio: 50.25, SubTotal: 100.5 }),
    });
  });

  it("sin tx abre su propia transacción", async () => {
    await crearNotaCreditoProveedor(params({ tx: undefined }));
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.comprobante.create).toHaveBeenCalledTimes(1);
  });
});

describe("crearNotaCreditoProveedor — no toca stock, costos ni caja (D24)", () => {
  it("no sube ni baja stock, no cambia PrecioCosto ni listas", async () => {
    await crearNotaCreditoProveedor(params());
    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(tx.articuloStock.update).not.toHaveBeenCalled();
    expect(tx.articuloStock.updateMany).not.toHaveBeenCalled();
    expect(tx.articulo.update).not.toHaveBeenCalled();
    expect(tx.precioLista.update).not.toHaveBeenCalled();
    expect(tx.precioLista.updateMany).not.toHaveBeenCalled();
  });

  it("no pide caja ni escribe en ella: sin acumuladores, detalle de caja, formas de pago ni movimiento", async () => {
    await crearNotaCreditoProveedor(params());
    expect(exigirCajaParaEscritura).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.detalleCaja.create).not.toHaveBeenCalled();
    expect(tx.detalleCaja.update).not.toHaveBeenCalled();
    expect(tx.formaPago.create).not.toHaveBeenCalled();
    expect(tx.movimiento.create).not.toHaveBeenCalled();
    expect(tx.movimiento_CuentaCorrienteProveedor.create).not.toHaveBeenCalled();
  });
});

describe("crearNotaCreditoProveedor — R6: los renglones suman el total", () => {
  it("renglones que no suman el total: 400 y no escribe nada", async () => {
    await expect(crearNotaCreditoProveedor(params({ total: 600 }))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(tx.comprobante.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("acepta una diferencia de un centavo y rechaza dos", async () => {
    await expect(crearNotaCreditoProveedor(params({ total: 500.51 }))).resolves.toBeDefined();
    await expect(crearNotaCreditoProveedor(params({ total: 500.52 }))).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("compara en centavos (0,1 + 0,2 = 0,3)", async () => {
    await expect(
      crearNotaCreditoProveedor(
        params({
          renglones: [
            { articuloId: 50n, cantidad: 1, subtotal: 0.1 },
            { articuloId: 51n, cantidad: 1, subtotal: 0.2 },
          ],
          total: 0.3,
        }),
      ),
    ).resolves.toBeDefined();
  });

  it("rechaza sin renglones, con total cero, cantidad cero o sin número de NC", async () => {
    for (const extra of [
      { renglones: [], total: 10 },
      { total: 0, renglones: [{ articuloId: 50n, cantidad: 1, subtotal: 0 }] },
      { total: 10, renglones: [{ articuloId: 50n, cantidad: 0, subtotal: 10 }] },
      { observacion: "   " },
    ]) {
      await expect(crearNotaCreditoProveedor(params(extra))).rejects.toMatchObject({
        statusCode: 400,
      });
    }
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });
});

describe("crearNotaCreditoProveedor — pertenencia al comercio", () => {
  it("proveedor de otro comercio: 404 y no escribe", async () => {
    tx.proveedor.findFirst.mockResolvedValue(null);
    await expect(crearNotaCreditoProveedor(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.proveedor.findFirst).toHaveBeenCalledWith({
      where: { Id: 9n, TenantId: TENANT_ID },
      select: { Id: true },
    });
    expect(getNextNumeroComprobante).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("compra de origen de otro comercio: 404, y la búsqueda filtra por comercio y tipo compra", async () => {
    tx.comprobante.findFirst.mockResolvedValue(null);
    await expect(crearNotaCreditoProveedor(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          Id: 100n,
          TenantId: TENANT_ID,
          TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
        }),
      }),
    );
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("compra de otro proveedor: 400", async () => {
    tx.comprobante.findFirst.mockResolvedValue({
      Id: 100n,
      Comprobante_Compra: { ProveedorId: 77n },
    });
    await expect(crearNotaCreditoProveedor(params())).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });

  it("artículo que no es del comercio: 404", async () => {
    tx.articulo.findMany.mockResolvedValue([
      { Id: 50n, Codigo: 1050, Descripcion: "Yerba", Iva: null },
    ]);
    await expect(crearNotaCreditoProveedor(params())).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { Id: { in: [50n, 51n] }, TenantId: TENANT_ID },
      }),
    );
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });
});
