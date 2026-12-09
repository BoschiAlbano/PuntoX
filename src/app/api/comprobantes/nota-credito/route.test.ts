/**
 * POST /api/comprobantes/nota-credito: validaciones y datos con los que se
 * crea la nota (salen de la factura, no del pedido).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import { createNotaCredito } from "@/lib/services/comprobantes";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  comprobante_NotaCredito: { findMany: vi.fn() },
}));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    configuracion: { findFirst: vi.fn() },
    $transaction: vi.fn((fn: (t: unknown) => unknown) => fn(tx)),
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/comprobantes", () => ({ createNotaCredito: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn().mockResolvedValue(4),
}));

const pedido = (body: Record<string, unknown> = {}) =>
  new NextRequest("http://localhost:3000/api/comprobantes/nota-credito", {
    method: "POST",
    body: JSON.stringify({
      facturaId: 3,
      items: [{ detalleId: 1, cantidad: 1 }],
      tipoPago: TIPO_PAGO.EFECTIVO,
      ...body,
    }),
  });

const factura = (over: Record<string, unknown> = {}) => ({
  Id: 3n,
  SubTotal: 3000,
  Descuento: 300,
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2,
    Persona_Cliente: { ActivarCtaCte: false },
  },
  FacturaElectronica: null,
  DetalleComprobante: [
    { Id: 1n, ArticuloId: 10n, Codigo: "1", Descripcion: "Yerba", Cantidad: 2, Precio: 1500, SubTotal: 3000, Iva: 21, Costo: 1000 },
  ],
  ...over,
});

const mensaje = async (res: Response) => {
  const data = await res.json();
  return data.error?.message ?? data.error;
};

describe("POST /api/comprobantes/nota-credito", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: 4,
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 2n,
      EmpleadoId: 3n,
      Sucursales: [{ SucursalId: 4n }],
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 10n } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: true,
    } as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("emite con precios y descuento de la factura, asociada por su Id", async () => {
    const res = await POST(pedido());
    expect(res.status).toBe(201);
    const args = vi.mocked(createNotaCredito).mock.calls[0];
    expect(args[1]).toMatchObject({
      tipoComprobante: 6,
      clienteId: 55,
      descuento: 150,
      detalles: [expect.objectContaining({ articuloId: 10, cantidad: 1, precio: 1500, subtotal: 1500 })],
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1350 }],
    });
    expect(args[9]).toBe(true); // vuelve al stock
    expect(args[12]).toBe(3n); // factura asociada
    expect(tx.$queryRaw).toHaveBeenCalled(); // bloqueo de la factura
  });

  it("400 si pide más de lo que queda por acreditar", async () => {
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([
      {
        Comprobante_Comprobante_NotaCredito_IdToComprobante: {
          DetalleComprobante: [{ ArticuloId: 10n, Cantidad: 2 }],
        },
      },
    ]);
    const res = await POST(pedido());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("como máximo 0");
    expect(createNotaCredito).not.toHaveBeenCalled();
  });

  it("404 si la factura no es de este comercio", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    expect((await POST(pedido())).status).toBe(404);
  });

  it("400 con ARCA habilitado y factura sin autorizar", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    const res = await POST(pedido());
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("no está autorizada por ARCA");
  });

  it("con ARCA envía la nota", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "AUTORIZADO" } }) as any,
    );
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
    await POST(pedido());
    expect(autorizarComprobante).toHaveBeenCalledWith(9n, 1n, 4n);
  });

  it("400 en cuenta corriente sin habilitar, y sin caja abierta", async () => {
    let res = await POST(pedido({ tipoPago: TIPO_PAGO.CUENTA_CORRIENTE }));
    expect(await mensaje(res)).toContain("cuenta corriente");
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    res = await POST(pedido());
    expect(await mensaje(res)).toContain("caja abierta");
    expect(createNotaCredito).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001 Tarea 8 (D8, R10): la caja se busca en la sucursal del
// comprobante con buscarCajaAbierta; si el usuario la tiene abierta en otra
// sucursal, 400 con el aviso del helper y sin escribir nada.
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-credito: caja por sucursal (D8, R10)", () => {
  const MENSAJE_OTRA = "Tu caja está abierta en Sucursal Norte: cambiá a esa sucursal";

  /** `caja.findFirst` según la consulta: en la sucursal (`SucursalId` = valor) o en otra (`{ not }`). */
  function cajas(opciones: { enSucursal?: unknown; enOtra?: unknown }) {
    vi.mocked(prisma.caja.findFirst).mockImplementation((async (args: any) =>
      args.where.SucursalId?.not !== undefined
        ? (opciones.enOtra ?? null)
        : (opciones.enSucursal ?? null)) as any);
  }

  beforeEach(() => {
    vi.clearAllMocks();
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
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      FacturaDescuentaStock: true,
    } as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    tx.comprobante_NotaCredito.findMany.mockResolvedValue([]);
    vi.mocked(createNotaCredito).mockResolvedValue({
      Id: 9n,
      Numero: 4,
      Total: 1350,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("caja abierta en otra sucursal: 400 con el mensaje del helper, sin transacción ni escrituras", async () => {
    cajas({ enOtra: { Id: 20n, SucursalId: 5n, Sucursal: { Nombre: "Sucursal Norte" } } });

    const res = await POST(pedido());

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe(MENSAJE_OTRA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("caja en la sucursal del header: la busca con esa sucursal, el usuario y el comercio, y la usa", async () => {
    cajas({ enSucursal: { Id: 10n, SucursalId: 4n } });

    const res = await POST(pedido());

    expect(res.status).toBe(201);
    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({
      TenantId: 1n,
      UsuarioAperturaId: 2n,
      SucursalId: 4n,
      FechaCierre: null,
    });
    const args = vi.mocked(createNotaCredito).mock.calls[0];
    expect(args[10]).toBe(4n); // sucursal de la nota
    expect(args[11]).toBe(10n); // caja encontrada
  });

  it("sin header usa la sucursal EsDefault del usuario también para buscar la caja", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: undefined,
    } as any);
    cajas({ enSucursal: { Id: 11n, SucursalId: 9n } });

    const res = await POST(pedido());

    expect(res.status).toBe(201);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({ SucursalId: 9n });
    expect(vi.mocked(createNotaCredito).mock.calls[0][11]).toBe(11n);
  });

  it("sin ninguna caja abierta: su mensaje de siempre, sin transacción", async () => {
    cajas({});

    const res = await POST(pedido());

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe("No tenés una caja abierta");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaCredito).not.toHaveBeenCalled();
  });
});
