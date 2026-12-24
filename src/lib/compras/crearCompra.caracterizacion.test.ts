/**
 * Caracterización de crearCompra() (SPEC-PROV-009, T03).
 *
 * Fija lo que hace hoy la compra manual en lo que no cubren `crearCompra.test.ts`
 * ni `crearCompra.porUsuario.test.ts` (stock, costo, listas y renglones), para
 * poder tocar la función sin romperla. Estos tests pasan con el código previo a
 * la T03 y tienen que seguir pasando sin cambios.
 * Caja, formas de pago, cuenta corriente y `alConfirmar` ya están fijados en
 * `crearCompra.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { crearCompra } from "./crearCompra";
import prisma from "@/DB/prisma";
import { getNextNumeroComprobante } from "@/lib/services/contadores";
import { exigirCajaParaEscritura } from "@/lib/caja/sesionCaja";
import { resolveStockNotifications } from "@/lib/services/notificaciones";
import { TIPO_COMPROBANTE_COMPRA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { createCompraSchema, type CompraInput } from "@/lib/validations/compra.schema";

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
const CAJA_ID = 20n;
const COMPROBANTE_ID = 100n;
const FECHA = "2026-12-07T12:00:00.000Z";

type Tx = ReturnType<typeof crearTx>;
let tx: Tx;

function crearTx() {
  return {
    $queryRaw: vi.fn(async () => []), // lock de Articulo (orden de locks)
    comprobante: {
      create: vi.fn(async () => ({ Id: COMPROBANTE_ID, Numero: 15, Total: "1000" })),
    },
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

function articuloDb(id: bigint, overrides: Record<string, unknown> = {}) {
  return { Id: id, Iva: { Porcentaje: "21" }, Precios: [], ArticuloStock: [], ...overrides };
}

function renglon(articuloId: number, extra: Record<string, unknown> = {}) {
  return {
    articuloId,
    codigo: `A-${articuloId}`,
    descripcion: `Artículo ${articuloId}`,
    cantidad: 10,
    costoUnitario: 100,
    subtotal: 1000,
    ...extra,
  };
}

function datos(detalles: unknown[], total: number): CompraInput {
  return createCompraSchema.parse({
    proveedorId: 9,
    detalles,
    formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: total }],
    fecha: FECHA,
  });
}

function params(d: CompraInput) {
  return {
    tenantId: TENANT_ID,
    usuarioId: 7n,
    empleadoId: 3n,
    sucursalId: SUCURSAL_ID,
    datos: d,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  tx = crearTx();
  vi.mocked(prisma.proveedor.findFirst).mockResolvedValue({
    Id: 9n,
    RazonSocial: "Distribuidora Sur",
  } as never);
  vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({} as never);
  vi.mocked(exigirCajaParaEscritura).mockResolvedValue({ caja: { Id: CAJA_ID } } as never);
  vi.mocked(getNextNumeroComprobante).mockResolvedValue(15);
  vi.mocked(resolveStockNotifications).mockResolvedValue(undefined as never);
  vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb(50n)] as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (t: Tx) => Promise<unknown>) =>
    cb(tx)) as never);
});

describe("crearCompra (caracterización) — renglones", () => {
  it("cada renglón crea un DetalleComprobante con cantidad, costo, subtotal e IVA del artículo", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb(50n)] as never);
    await crearCompra(params(datos([renglon(50)], 1000)));
    expect(tx.detalleComprobante.create).toHaveBeenCalledTimes(1);
    expect(tx.detalleComprobante.create).toHaveBeenCalledWith({
      data: {
        ComprobanteId: COMPROBANTE_ID,
        ArticuloId: 50n,
        Codigo: "A-50",
        Descripcion: "Artículo 50",
        Cantidad: 10,
        Iva: 21,
        Precio: 100,
        SubTotal: 1000,
        Costo: 100,
        EstaEliminado: false,
        TenantId: TENANT_ID,
      },
    });
  });

  it("la cabecera es una compra (tipo 8) por el total de los subtotales, sin descuento ni IVA", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([articuloDb(50n), articuloDb(51n)] as never);
    await crearCompra(
      params(datos([renglon(50), renglon(51, { cantidad: 5, subtotal: 500 })], 1500)),
    );
    const { data } = tx.comprobante.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({
      TipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA,
      SubTotal: 1500,
      Total: 1500,
      Descuento: 0,
      Iva21: 0,
      Iva105: 0,
      SucursalId: SUCURSAL_ID,
      TenantId: TENANT_ID,
    });
  });

  it("Comprobante_Compra queda pendiente (EstadoFactura 1), con percepciones en 0 y el proveedor", async () => {
    await crearCompra(params(datos([renglon(50)], 1000)));
    expect(tx.comprobante_Compra.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        Id: COMPROBANTE_ID,
        ProveedorId: 9n,
        EstadoFactura: 1,
        PrecepcionTemp: 0,
        PrecepcionPyP: 0,
        PrecepcionIva: 0,
        PrecepcionIB: 0,
      }),
    });
  });
});

describe("crearCompra (caracterización) — stock por sucursal", () => {
  it("suma la cantidad de la compra al stock del artículo en la sucursal recibida", async () => {
    await crearCompra(params(datos([renglon(50, { cantidad: 12, subtotal: 1200 })], 1200)));
    expect(tx.articuloStock.upsert).toHaveBeenCalledTimes(1);
    expect(tx.articuloStock.upsert).toHaveBeenCalledWith({
      where: { ArticuloId_SucursalId: { ArticuloId: 50n, SucursalId: SUCURSAL_ID } },
      update: { Stock: { increment: 12 } },
      create: { ArticuloId: 50n, SucursalId: SUCURSAL_ID, Stock: 12, TenantId: TENANT_ID },
    });
  });

  it("el mismo artículo en dos renglones: un upsert por renglón, cada uno con su cantidad", async () => {
    await crearCompra(
      params(
        datos(
          [
            renglon(50, { cantidad: 3, subtotal: 300 }),
            renglon(50, { cantidad: 4, subtotal: 400 }),
          ],
          700,
        ),
      ),
    );
    const incrementos = tx.articuloStock.upsert.mock.calls.map(
      (c) => (c[0] as unknown as { update: { Stock: { increment: number } } }).update.Stock.increment,
    );
    expect(incrementos).toEqual([3, 4]);
  });

  it("no toca el campo deprecado Articulo.Stock: solo ArticuloStock", async () => {
    await crearCompra(params(datos([renglon(50)], 1000)));
    for (const [arg] of tx.articulo.update.mock.calls) {
      expect((arg as unknown as { data: Record<string, unknown> }).data).not.toHaveProperty("Stock");
    }
  });
});

describe("crearCompra (caracterización) — costo y listas de precios", () => {
  it("actualiza siempre el PrecioCosto del artículo con el costo del renglón", async () => {
    await crearCompra(params(datos([renglon(50, { costoUnitario: 123.45, subtotal: 1234.5 })], 1234.5)));
    expect(tx.articulo.update).toHaveBeenCalledWith({
      where: { Id: 50n },
      data: { PrecioCosto: 123.45 },
    });
  });

  it("con preciosListaActualizados: los guarda tal cual con updateMany y no recalcula", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloDb(50n, { Precios: [{ Id: 1n, PorcentajeGanancia: "30" }] }),
    ] as never);
    await crearCompra(
      params(
        datos(
          [
            renglon(50, {
              preciosListaActualizados: [
                { ListaPrecioId: 3, PorcentajeGanancia: 25, PrecioFinal: 125 },
                { ListaPrecioId: 4, PorcentajeGanancia: 40, PrecioFinal: 140 },
              ],
            }),
          ],
          1000,
        ),
      ),
    );
    expect(tx.precioLista.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.precioLista.updateMany).toHaveBeenCalledWith({
      where: { ArticuloId: 50n, ListaPrecioId: 3n },
      data: { PrecioFinal: 125, PorcentajeGanancia: 25 },
    });
    expect(tx.precioLista.updateMany).toHaveBeenCalledWith({
      where: { ArticuloId: 50n, ListaPrecioId: 4n },
      data: { PrecioFinal: 140, PorcentajeGanancia: 40 },
    });
    expect(tx.precioLista.update).not.toHaveBeenCalled();
  });

  it("sin preciosListaActualizados: recalcula cada lista con su % de ganancia actual, redondeado a centavos", async () => {
    vi.mocked(prisma.articulo.findMany).mockResolvedValue([
      articuloDb(50n, {
        Precios: [
          { Id: 1n, PorcentajeGanancia: "30" },
          { Id: 2n, PorcentajeGanancia: "12.5" },
        ],
      }),
    ] as never);
    await crearCompra(params(datos([renglon(50, { costoUnitario: 99.99, subtotal: 999.9 })], 999.9)));
    expect(tx.precioLista.updateMany).not.toHaveBeenCalled();
    expect(tx.precioLista.update).toHaveBeenCalledWith({
      where: { Id: 1n },
      data: { PrecioFinal: 129.99 },
    });
    expect(tx.precioLista.update).toHaveBeenCalledWith({
      where: { Id: 2n },
      data: { PrecioFinal: 112.49 },
    });
  });
});
