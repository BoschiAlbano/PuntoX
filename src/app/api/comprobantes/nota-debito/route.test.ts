/**
 * POST /api/comprobantes/nota-debito: validaciones antes de emitir y datos
 * con los que se crea la nota.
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
import { createNotaDebito } from "@/lib/services/comprobantes";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    comprobante: { findFirst: vi.fn() },
    caja: { findFirst: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({})),
  },
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/services/comprobantes", () => ({ createNotaDebito: vi.fn() }));
vi.mock("@/lib/services/contadores", () => ({
  getNextNumeroComprobante: vi.fn().mockResolvedValue(7),
}));

const pedido = (body: Record<string, unknown>) =>
  new NextRequest("http://localhost:3000/api/comprobantes/nota-debito", {
    method: "POST",
    body: JSON.stringify({
      facturaId: 3,
      concepto: "Intereses por mora",
      importe: 1210,
      alicuotaIva: 21,
      tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
      ...body,
    }),
  });

const factura = (over: Record<string, unknown> = {}) => ({
  Id: 3n,
  TipoComprobante: 2, // FACTURA_B
  Comprobante_Factura: {
    ClienteId: 55n,
    Estado: 2, // CONFIRMADO
    Persona_Cliente: { ActivarCtaCte: true },
  },
  FacturaElectronica: { Estado: "AUTORIZADO" },
  ...over,
});

async function mensaje(res: Response) {
  const data = await res.json();
  return data.error?.message ?? data.error;
}

describe("POST /api/comprobantes/nota-debito", () => {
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
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 10n } as any);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    vi.mocked(createNotaDebito).mockResolvedValue({
      Id: 8n,
      Numero: 7,
      Total: 1210,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("emite la nota sobre la factura, a nombre de su cliente", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    const res = await POST(pedido({}));
    expect(res.status).toBe(201);
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        facturaAsociadaId: 3n,
        clienteId: 55,
        cajaId: 10n,
        sucursalId: 4n,
        numero: 7,
        importe: 1210,
        alicuotaIva: 21,
        tipoPago: TIPO_PAGO.CUENTA_CORRIENTE,
      }),
    );
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("en una factura C ignora la alícuota (no se discrimina IVA)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ TipoComprobante: 3 }) as any,
    );
    await POST(pedido({ alicuotaIva: 10.5 }));
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ alicuotaIva: 0 }),
    );
  });

  it("con ARCA habilitado envía la nota a ARCA", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "123" });
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    const res = await POST(pedido({}));
    const data = await res.json();
    expect(autorizarComprobante).toHaveBeenCalledWith(8n, 1n, 4n);
    expect(data.comprobante).toMatchObject({ arcaStatus: "AUTORIZADO", cae: "123" });
  });

  it("404 si la factura no existe o no es Factura A/B/C", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(null);
    const res = await POST(pedido({}));
    expect(res.status).toBe(404);
  });

  it("400 si la factura está pendiente de cobro", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 1,
          Persona_Cliente: { ActivarCtaCte: true },
        },
      }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("pendiente de cobro");
    expect(createNotaDebito).not.toHaveBeenCalled();
  });

  it("400 si ARCA está habilitado y la factura no está autorizada", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({ FacturaElectronica: { Estado: "RECHAZADO" } }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("no está autorizada por ARCA");
  });

  it("400 si se cobra en cuenta corriente y el cliente no la tiene habilitada", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      factura({
        Comprobante_Factura: {
          ClienteId: 55n,
          Estado: 2,
          Persona_Cliente: { ActivarCtaCte: false },
        },
      }) as any,
    );
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("cuenta corriente");
  });

  it("400 sin caja abierta", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(factura() as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const res = await POST(pedido({}));
    expect(res.status).toBe(400);
    expect(await mensaje(res)).toContain("caja abierta");
  });

  it("400 con datos inválidos (concepto corto, alícuota o forma de cobro no permitidas)", async () => {
    for (const body of [
      { concepto: "x" },
      { importe: 0 },
      { alicuotaIva: 5 },
      { tipoPago: TIPO_PAGO.CHEQUE },
    ]) {
      const res = await POST(pedido(body));
      expect(res.status).toBe(400);
    }
    expect(createNotaDebito).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001 Tarea 8 (D8, R10): la caja se busca en la sucursal del
// comprobante con buscarCajaAbierta; si el usuario la tiene abierta en otra
// sucursal, 400 con el aviso del helper y sin escribir nada.
// ---------------------------------------------------------------------------
describe("POST /api/comprobantes/nota-debito: caja por sucursal (D8, R10)", () => {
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
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);
    vi.mocked(createNotaDebito).mockResolvedValue({
      Id: 8n,
      Numero: 7,
      Total: 1210,
      Fecha: new Date("2026-11-30T12:00:00Z"),
    } as any);
  });

  it("caja abierta en otra sucursal: 400 con el mensaje del helper, sin transacción ni escrituras", async () => {
    cajas({ enOtra: { Id: 20n, SucursalId: 5n, Sucursal: { Nombre: "Sucursal Norte" } } });

    const res = await POST(pedido({}));

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe(MENSAJE_OTRA);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("caja en la sucursal del header: la busca con esa sucursal, el usuario y el comercio, y la usa", async () => {
    cajas({ enSucursal: { Id: 10n, SucursalId: 4n } });

    const res = await POST(pedido({}));

    expect(res.status).toBe(201);
    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({
      TenantId: 1n,
      UsuarioAperturaId: 2n,
      SucursalId: 4n,
      FechaCierre: null,
    });
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sucursalId: 4n, cajaId: 10n }),
    );
  });

  it("sin header usa la sucursal EsDefault del usuario también para buscar la caja", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      sucursalId: undefined,
    } as any);
    cajas({ enSucursal: { Id: 11n, SucursalId: 9n } });

    const res = await POST(pedido({}));

    expect(res.status).toBe(201);
    const where = vi.mocked(prisma.caja.findFirst).mock.calls[0][0]?.where;
    expect(where).toMatchObject({ SucursalId: 9n });
    expect(createNotaDebito).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sucursalId: 9n, cajaId: 11n }),
    );
  });

  it("sin ninguna caja abierta: su mensaje de siempre, sin transacción", async () => {
    cajas({});

    const res = await POST(pedido({}));

    expect(res.status).toBe(400);
    expect(await mensaje(res)).toBe("No tenés una caja abierta");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(createNotaDebito).not.toHaveBeenCalled();
  });
});
