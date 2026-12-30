import { beforeEach, describe, expect, it, vi } from "vitest";
import { TIPOS_VENTA, TIPOS_VENTA_NETA } from "@/lib/analiticas/ventas";
import { TIPOS_COMPROBANTE_FISCAL } from "@/lib/constants/afip";
import { createComprobanteBaseSchema } from "@/lib/services/comprobantes";
import { TIPOS_DEBE_CTA_CTE } from "@/lib/cuentaCorriente";
import { esCompartible } from "./compartible";
import { anularRemitoEntrega, crearRemitoEntrega } from "./remitoEntrega";

const { numerar, foto } = vi.hoisted(() => ({ numerar: vi.fn(), foto: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({ getNextNumeroComprobante: numerar }));
vi.mock("./datosImpresion", () => ({ tomarFotoComprobante: foto }));

const articulo = (Id: bigint, Descripcion: string, Porcentaje = "21") => ({ Id, Codigo: Number(Id) + 100, Descripcion, Iva: { Porcentaje } });

/** Solo tiene lo que el remito puede tocar: escribir en caja, stock o pagos rompería el test. */
const tx = {
  persona: { count: vi.fn() },
  articulo: { findMany: vi.fn() },
  comprobante: { create: vi.fn(), updateMany: vi.fn() },
  detalleComprobante: { createMany: vi.fn() },
  comprobante_Remito: { create: vi.fn() },
};
const base = { tenantId: 7n, usuarioId: 5n, empleadoId: 6n, sucursalId: 3n, clienteId: 9n };

beforeEach(() => {
  vi.clearAllMocks();
  numerar.mockResolvedValue(45);
  tx.persona.count.mockResolvedValue(1);
  tx.articulo.findMany.mockResolvedValue([articulo(1n, "Gaseosa"), articulo(2n, "Yerba")]);
  tx.comprobante.create.mockResolvedValue({ Id: 100n });
  tx.comprobante.updateMany.mockResolvedValue({ count: 1 });
});

describe("crearRemitoEntrega", () => {
  it("guarda lo entregado con su precio y numeración propia por sucursal, y no toca nada más", async () => {
    const r = await crearRemitoEntrega(tx as never, {
      ...base,
      renglones: [
        { articuloId: 1n, cantidad: 12, precioUnitario: 2000 },
        { articuloId: 2n, cantidad: 0, precioUnitario: 500 },
      ],
    });
    expect(r).toEqual({ comprobanteId: 100n, numero: 45, total: 24000 });
    expect(numerar).toHaveBeenCalledWith(7n, 12, 3n, tx);
    expect(tx.comprobante.create.mock.calls[0][0].data).toMatchObject({
      TipoComprobante: 12, Numero: 45, Total: 24000, DescontoStock: false, SucursalId: 3n,
    });
    const { data } = tx.detalleComprobante.createMany.mock.calls[0][0];
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ ComprobanteId: 100n, Codigo: "101", Cantidad: 12, Precio: 2000, SubTotal: 24000 });
    expect(tx.comprobante_Remito.create).toHaveBeenCalledWith({ data: { Id: 100n, ClienteId: 9n } });
    expect(foto).toHaveBeenCalledWith(tx, 100n, 7n);
  });

  it("sin nada entregado, o con un cliente o un artículo de otro comercio, no escribe", async () => {
    const con = (cantidad: number, articuloId = 1n) =>
      crearRemitoEntrega(tx as never, { ...base, renglones: [{ articuloId, cantidad, precioUnitario: 1 }] });
    await expect(con(0)).rejects.toMatchObject({ statusCode: 400 });
    await expect(con(1, 99n)).rejects.toMatchObject({ statusCode: 404 });
    tx.persona.count.mockResolvedValue(0);
    await expect(con(1)).rejects.toMatchObject({ statusCode: 404 });
    expect(numerar).not.toHaveBeenCalled();
    expect(tx.comprobante.create).not.toHaveBeenCalled();
  });
});

describe("anularRemitoEntrega", () => {
  it("lo da de baja una sola vez", async () => {
    await anularRemitoEntrega(tx as never, { tenantId: 7n, comprobanteId: 100n });
    expect(tx.comprobante.updateMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n, TipoComprobante: 12 });
    tx.comprobante.updateMany.mockResolvedValue({ count: 0 });
    await expect(anularRemitoEntrega(tx as never, { tenantId: 7n, comprobanteId: 100n })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("COMP-4: el remito de entrega no es una venta", () => {
  it("no está entre las ventas, las deudas ni lo fiscal, y se comparte por link", () => {
    for (const lista of [TIPOS_VENTA, TIPOS_VENTA_NETA, TIPOS_DEBE_CTA_CTE, TIPOS_COMPROBANTE_FISCAL]) {
      expect(lista).not.toContain(12);
    }
    expect(esCompartible({ tipoComprobante: 12 })).toBe(true);
  });

  it("no se puede cargar desde el POS", () => {
    const venta = {
      tipoComprobante: 12, clienteId: 9, formasPago: [],
      detalles: [{ articuloId: 1, codigo: "1", descripcion: "x", cantidad: 1, precio: 1, iva: 21, subtotal: 1 }],
    };
    expect(createComprobanteBaseSchema.safeParse(venta).success).toBe(false);
    expect(createComprobanteBaseSchema.safeParse({ ...venta, tipoComprobante: 5 }).success).toBe(true);
  });
});
