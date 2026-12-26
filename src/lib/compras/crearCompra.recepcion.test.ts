/**
 * crearCompra() con cantidad para el stock, pedido B2B y observación
 * (SPEC-PROV-009, T03: R2). La compra manual no cambia: ver
 * `crearCompra.caracterizacion.test.ts` y `crearCompra.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearCompra } from "./crearCompra";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createCompraSchema } from "@/lib/validations/compra.schema";

vi.mock("@/DB/prisma", () => ({
  default: {
    proveedor: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    articulo: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: vi.fn() }));
vi.mock("@/lib/services/notificaciones", () => ({ resolveStockNotifications: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({ exigirCajaParaEscritura: vi.fn() }));

const TENANT_ID = 1n;
const SUCURSAL_ID = 42n;
const COMPROBANTE_ID = 100n;

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => []), // lock de Articulo (orden de locks)
    comprobante: { create: vi.fn(async () => ({ Id: COMPROBANTE_ID, Numero: 15 })) },
    comprobante_Compra: { create: vi.fn(async () => ({})) },
    detalleComprobante: { create: vi.fn(async () => ({})) },
    articuloStock: { upsert: vi.fn(async () => ({})) },
    articulo: { update: vi.fn(async () => ({})) },
    precioLista: { updateMany: vi.fn(async () => ({})), update: vi.fn(async () => ({})) },
    configuracion: { findFirst: vi.fn().mockResolvedValue(null) },
    formaPago: { create: vi.fn(async () => ({})) },
    caja: { updateMany: vi.fn(async () => ({ count: 1 })), count: vi.fn(async () => 1) },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    movimiento: { create: vi.fn(async () => ({ Id: 200n })) },
    movimiento_CuentaCorrienteProveedor: { create: vi.fn(async () => ({})) },
    comprobante_CtaCteProveedor: { create: vi.fn(async () => ({})) },
  };
}

/** Compra de 10 unidades facturadas a $100 (total $1000). */
function datos(detalle: Record<string, unknown> = {}) {
  const base = createCompraSchema.parse({
    proveedorId: 9,
    detalles: [
      {
        articuloId: 50,
        codigo: "A-50",
        descripcion: "Yerba",
        cantidad: 10,
        costoUnitario: 100,
        subtotal: 1000,
      },
    ],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
    fecha: "2026-12-07T12:00:00.000Z",
  });
  const renglon = { ...base.detalles[0], ...detalle };
  return {
    ...base,
    detalles: [renglon],
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: renglon.subtotal }],
  };
}

function params(extra: Record<string, unknown> = {}, detalle: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: 7n,
    empleadoId: 3n,
    sucursalId: SUCURSAL_ID,
    datos: datos(detalle),
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({
    Id: 9n,
    RazonSocial: "Distribuidora Norte",
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({} as never);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: 20n } } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(15);
  vi.mocked(resolveStockNotifications).mockResolvedValue(undefined as never);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([
    { Id: 50n, Iva: { Porcentaje: "21" }, Precios: [], ArticuloStock: [] },
  ] as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) =>
    cb(tx)) as never);
});

describe("crearCompra — cantidad para el stock (R2)", () => {
  it("el stock sube por cantidadStock y el renglón de la compra conserva la cantidad facturada", async () => {
    await crearCompra(params({}, { cantidadStock: 8 }));
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: { ArticuloId_SucursalId: { ArticuloId: 50n, SucursalId: SUCURSAL_ID } },
      update: { Stock: { increment: 8 } },
      create: { ArticuloId: 50n, SucursalId: SUCURSAL_ID, Stock: 8, TenantId: TENANT_ID },
    });
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Cantidad: 10, SubTotal: 1000, Costo: 100 }),
    });
  });

  it("cantidadStock mayor que la cantidad también se respeta (bulto × factor)", async () => {
    await crearCompra(params({}, { cantidad: 2, subtotal: 200, cantidadStock: 24 }));
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 24 } } }),
    );
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Cantidad: 2 }),
    });
  });

  it("sin cantidadStock entra la cantidad de la compra (compra manual)", async () => {
    await crearCompra(params());
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { Stock: { increment: 10 } } }),
    );
  });

  it("cantidadStock 0 (no llegó nada): no toca el stock pero sí registra la compra y el costo", async () => {
    await crearCompra(params({}, { cantidadStock: 0 }));
    expect(tx.articuloStock.upsert).not.toHaveBeenCalled();
    expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.articulo.update).toHaveBeenCalledWith({
      where: { Id: 50n },
      data: { PrecioCosto: 100 },
    });
  });

  it("cantidadStock negativa: 400 y no se abre la transacción", async () => {
    await expect(crearCompra(params({}, { cantidadStock: -1 }))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("crearCompra — pedido B2B y observación (SPEC-PROV-009)", () => {
  it("guarda el PedidoB2BId en Comprobante_Compra", async () => {
    await crearCompra(params({ pedidoB2BId: 31 }));
    expect(tx.comprobante_Compra.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ Id: COMPROBANTE_ID, ProveedorId: 9n, PedidoB2BId: 31n }),
    });
  });

  it("sin pedido no escribe PedidoB2BId (compra manual)", async () => {
    await crearCompra(params());
    const { data } = tx.comprobante_Compra.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(data).not.toHaveProperty("PedidoB2BId");
  });

  it("guarda la observación en Comprobante_Compra.Observacion, recortada a 300", async () => {
    await crearCompra(params({ observacion: "Factura A 0003-00004567 de Distribuidora Norte" }));
    expect(tx.comprobante_Compra.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Observacion: "Factura A 0003-00004567 de Distribuidora Norte",
      }),
    });

    tx.comprobante_Compra.create.mockClear();
    await crearCompra(params({ observacion: "x".repeat(450) }));
    const { data } = tx.comprobante_Compra.create.mock.calls[0][0] as unknown as {
      data: { Observacion: string };
    };
    expect(data.Observacion).toHaveLength(300);
  });

  it("sin observación no escribe Observacion (compra manual)", async () => {
    await crearCompra(params());
    const { data } = tx.comprobante_Compra.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(data).not.toHaveProperty("Observacion");
  });

  it("la observación queda en la descripción del movimiento de la compra", async () => {
    await crearCompra(params({ observacion: "Factura A 0003-00004567 de Distribuidora Norte" }));
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Descripcion:
          "Compra a proveedor: Distribuidora Norte - Comprobante #15 - Factura A 0003-00004567 de Distribuidora Norte",
      }),
    });
  });

  it("sin observación la descripción es la de siempre", async () => {
    await crearCompra(params());
    expect(tx.movimiento.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Descripcion: "Compra a proveedor: Distribuidora Norte - Comprobante #15",
      }),
    });
  });
});
