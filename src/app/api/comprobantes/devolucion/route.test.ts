/**
 * /api/comprobantes/devolucion (SPEC-COMP-003, T04): permisos, validación,
 * sucursal, respuesta y lectura de lo devuelto por renglón. El núcleo
 * `crearDevolucion()` va mockeado: sus controles (R1, Consumidor Final, caja, D15)
 * se prueban en su propio test; acá se verifica que la ruta los propaga.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { crearDevolucion } from "@/lib/comprobantes/crearDevolucion";
import {
  GET_PERMISSIONS,
  SET_PERMISSIONS,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/comprobantes/crearDevolucion", () => ({ crearDevolucion: vi.fn() }));

const URL_BASE = "http://localhost:3000/api/comprobantes/devolucion";

const pedidoPost = (body: Record<string, unknown> = {}) =>
  new NextRequest(URL_BASE, {
    method: "POST",
    body: JSON.stringify({
      comprobanteId: 7,
      items: [{ detalleId: 1, cantidad: 1 }],
      tipoPago: TIPO_PAGO.EFECTIVO,
      ...body,
    }),
  });

const pedidoGet = (query = "?comprobanteId=7") => new NextRequest(`${URL_BASE}${query}`);

const mensaje = async (res: Response) => {
  const data = await res.json();
  return data.error?.message ?? data.error;
};

describe("POST /api/comprobantes/devolucion", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: 4,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 2n,
      EmpleadoId: 3n,
      Sucursales: [{ SucursalId: 9n }],
    } as any);
    vi.mocked(crearDevolucion).mockResolvedValue({
      Id: 20n,
      Numero: "D-0001",
      Total: "1350.50",
      Fecha: new Date("2026-12-17T12:00:00Z"),
    } as any);
  });

  it("403 sin permiso ventas:set (y pide ese permiso)", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(pedidoPost());
    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: SET_PERMISSIONS.VENTAS,
    });
    expect(crearDevolucion).not.toHaveBeenCalled();
  });

  it("201 con id, número, total y fecha como números y texto, sin BigInt ni Decimal", async () => {
    const res = await POST(pedidoPost());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      comprobante: {
        id: 20,
        numero: "D-0001",
        total: 1350.5,
        fecha: "2026-12-17T12:00:00.000Z",
      },
    });
  });

  it("llama al núcleo con el comercio de la sesión y la sucursal del encabezado", async () => {
    await POST(pedidoPost());
    expect(crearDevolucion).toHaveBeenCalledWith({
      tenantId: 1n,
      usuarioId: 2n,
      empleadoId: 3n,
      sucursalId: 4n,
      comprobanteOrigenId: 7n,
      renglones: [{ detalleId: 1, cantidad: 1 }],
      formaDevolucion: TIPO_PAGO.EFECTIVO,
    });
  });

  it("sin sucursal en el encabezado usa la por defecto del usuario", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2 } as any);
    await POST(pedidoPost());
    expect(vi.mocked(crearDevolucion).mock.calls[0][0].sucursalId).toBe(9n);
  });

  it("400 si el usuario no tiene sucursal", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2 } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 2n,
      EmpleadoId: 3n,
      Sucursales: [],
    } as any);
    const res = await POST(pedidoPost());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("sucursal");
    expect(crearDevolucion).not.toHaveBeenCalled();
  });

  it("el comercio sale de la sesión, no del body", async () => {
    await POST(pedidoPost({ tenantId: 99 }));
    expect(vi.mocked(crearDevolucion).mock.calls[0][0].tenantId).toBe(1n);
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ TenantId: 1n }) }),
    );
  });

  it("400 con body inválido (sin renglones, cantidad cero o forma inexistente)", async () => {
    for (const body of [
      { items: [] },
      { items: [{ detalleId: 1, cantidad: 0 }] },
      { tipoPago: 999 },
      { comprobanteId: "abc" },
    ]) {
      const res = await POST(pedidoPost(body));
      expect(res.status).toBe(400);
      expect(await mensaje(res)).toBe("Datos inválidos");
    }
    expect(crearDevolucion).not.toHaveBeenCalled();
  });

  it("404 si el comprobante no es de este comercio (R6, propagado del núcleo)", async () => {
    vi.mocked(crearDevolucion).mockRejectedValue(createError.notFound("Comprobante no encontrado"));
    const res = await POST(pedidoPost());
    expect(res.status).toBe(404);
    expect(await mensaje(res)).toBe("Comprobante no encontrado");
  });

  it("400 si pide más de lo que queda por devolver (R1, propagado del núcleo)", async () => {
    vi.mocked(crearDevolucion).mockRejectedValue(
      createError.validation('De "Yerba" se puede acreditar como máximo 0'),
    );
    const res = await POST(pedidoPost());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("como máximo 0");
  });

  it("400 con los textos de D15 si es una factura u otro tipo (propagado del núcleo)", async () => {
    vi.mocked(crearDevolucion).mockRejectedValueOnce(
      createError.validation("Las facturas se corrigen con una Nota de Crédito"),
    );
    const factura = await POST(pedidoPost());
    expect(factura.status).toBe(400);
    expect(await mensaje(factura)).toBe("Las facturas se corrigen con una Nota de Crédito");

    vi.mocked(crearDevolucion).mockRejectedValueOnce(
      createError.validation("La devolución es solo para presupuestos y remitos de venta"),
    );
    const otro = await POST(pedidoPost());
    expect(otro.status).toBe(400);
    expect(await mensaje(otro)).toBe(
      "La devolución es solo para presupuestos y remitos de venta",
    );
  });

  it("400 si devuelve a cuenta corriente al Consumidor Final (propagado del núcleo)", async () => {
    vi.mocked(crearDevolucion).mockRejectedValue(
      createError.validation(
        "El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución.",
      ),
    );
    const res = await POST(pedidoPost({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("Consumidor Final");
  });

  it("409 sin caja abierta (propagado del núcleo)", async () => {
    vi.mocked(crearDevolucion).mockRejectedValue(
      createError.conflict("No hay una caja abierta en esta sucursal"),
    );
    const res = await POST(pedidoPost());
    expect(res.status).toBe(409);
  });
});

describe("GET /api/comprobantes/devolucion", () => {
  const origen = (over: Record<string, unknown> = {}) => ({
    Id: 7n,
    TipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
    Numero: "P-0007",
    DetalleComprobante: [
      { Id: 1n, ArticuloId: 10n, Codigo: "A1", Descripcion: "Yerba", Cantidad: "5", Precio: "1500.00", SubTotal: "7500.00", Iva: "21", Costo: "1000.00" },
      { Id: 2n, ArticuloId: 11n, Codigo: "B2", Descripcion: "Azúcar", Cantidad: "2", Precio: "800.00", SubTotal: "1600.00", Iva: "21", Costo: "500.00" },
    ],
    Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: [],
    ...over,
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 2 } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(origen() as any);
  });

  it("403 sin permiso ventas:get (y pide ese permiso)", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(pedidoGet());
    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.VENTAS,
    });
    expect(prisma.comprobante.findFirst).not.toHaveBeenCalled();
  });

  it("404 si el comprobante no es de este comercio (filtra por TenantId)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    const res = await GET(pedidoGet());
    expect(res.status).toBe(404);
    expect(prisma.comprobante.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ Id: 7n, TenantId: 1n }) }),
    );
  });

  it("400 si falta o es inválido el comprobanteId", async () => {
    expect((await GET(pedidoGet(""))).status).toBe(400);
    expect((await GET(pedidoGet("?comprobanteId=abc"))).status).toBe(400);
    expect(prisma.comprobante.findFirst).not.toHaveBeenCalled();
  });

  it("400 con los textos de D15 si es una factura u otro tipo", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValueOnce(
      origen({ TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B }) as any,
    );
    const factura = await GET(pedidoGet());
    expect(factura.status).toBe(400);
    expect(await mensaje(factura)).toBe("Las facturas se corrigen con una Nota de Crédito");

    vi.mocked(prisma.comprobante.findFirst).mockResolvedValueOnce(
      origen({ TipoComprobante: TIPO_COMPROBANTE_VENTA.NOTA_CREDITO }) as any,
    );
    const otro = await GET(pedidoGet());
    expect(otro.status).toBe(400);
    expect(await mensaje(otro)).toBe(
      "La devolución es solo para presupuestos y remitos de venta",
    );
  });

  it("sin devoluciones previas, todo lo vendido está disponible", async () => {
    const res = await GET(pedidoGet());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      comprobanteId: 7,
      tipoComprobante: TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
      numero: "P-0007",
      renglones: [
        { detalleId: 1, articuloId: 10, codigo: "A1", descripcion: "Yerba", vendido: 5, devuelto: 0, disponible: 5, precio: 1500 },
        { detalleId: 2, articuloId: 11, codigo: "B2", descripcion: "Azúcar", vendido: 2, devuelto: 0, disponible: 2, precio: 800 },
      ],
    });
  });

  it("con devoluciones previas descuenta lo devuelto por artículo (remito incluido)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      origen({
        TipoComprobante: TIPO_COMPROBANTE_VENTA.REMITO,
        Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante: [
          {
            Comprobante_Comprobante_Devolucion_IdToComprobante: {
              DetalleComprobante: [{ ArticuloId: 10n, Cantidad: "1.5" }],
            },
          },
          {
            Comprobante_Comprobante_Devolucion_IdToComprobante: {
              DetalleComprobante: [
                { ArticuloId: 10n, Cantidad: "0.5" },
                { ArticuloId: 11n, Cantidad: "2" },
              ],
            },
          },
        ],
      }) as any,
    );
    const res = await GET(pedidoGet());
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.tipoComprobante).toBe(TIPO_COMPROBANTE_VENTA.REMITO);
    expect(data.renglones).toEqual([
      expect.objectContaining({ detalleId: 1, vendido: 5, devuelto: 2, disponible: 3 }),
      expect.objectContaining({ detalleId: 2, vendido: 2, devuelto: 2, disponible: 0 }),
    ]);
  });

  it("solo cuenta devoluciones no eliminadas", async () => {
    await GET(pedidoGet());
    const select = vi.mocked(prisma.comprobante.findFirst).mock.calls[0][0] as any;
    expect(
      select.select.Comprobante_Devolucion_Comprobante_Devolucion_ComprobanteIdToComprobante.where,
    ).toEqual({ Comprobante_Comprobante_Devolucion_IdToComprobante: { EstaEliminado: false } });
    expect(select.where.EstaEliminado).toBe(false);
  });
});
