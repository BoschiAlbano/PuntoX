/**
 * Tests de POST /api/cobros/[id]: cobro de una factura pendiente del modo
 * "puesto de caja separado".
 *
 * Lo central: la factura se autoriza en ARCA al cobrarla (antes nunca se
 * enviaba y quedaba sin CAE), con el punto de venta de la sucursal donde se
 * emitió, y un error de ARCA no deshace el cobro.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import {
  autorizarComprobante,
  isFacturacionElectronicaHabilitada,
} from "@/lib/services/facturacion.service";
import {
  ESTADO_FACTURA,
  TIPO_COMPROBANTE_VENTA,
  TIPO_PAGO,
} from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  autorizarComprobante: vi.fn(),
  isFacturacionElectronicaHabilitada: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const tx = {
    comprobante_Factura: { update: vi.fn() },
    comprobante: { update: vi.fn() },
    formaPago: { create: vi.fn(async () => ({ Id: BigInt(900) })) },
    formaPago_CtaCte: { create: vi.fn() },
    movimiento: { create: vi.fn() },
    caja: { update: vi.fn() },
    detalleCaja: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(),
      create: vi.fn(),
    },
  };
  return {
    default: {
      usuario: { findFirst: vi.fn() },
      caja: { findFirst: vi.fn() },
      comprobante: { findFirst: vi.fn() },
      persona_Cliente: { findFirst: vi.fn() },
      facturaElectronica: { findUnique: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});

const SUCURSAL_FACTURA = BigInt(7);
const SUCURSAL_CAJA = BigInt(3);

function facturaPendiente(overrides: Record<string, unknown> = {}) {
  return {
    Id: BigInt(55),
    Numero: BigInt(12),
    TipoComprobante: TIPO_COMPROBANTE_VENTA.FACTURA_B,
    Total: 1000,
    SubTotal: 1000,
    Descuento: 0,
    Fecha: new Date("2026-12-02T12:00:00Z"),
    SucursalId: SUCURSAL_FACTURA,
    Comprobante_Factura: {
      Id: BigInt(55),
      ClienteId: BigInt(1),
      Estado: ESTADO_FACTURA.PENDIENTE,
      Persona_Cliente: {
        ActivarCtaCte: false,
        TieneLimiteCompra: false,
        MontoMaximoCtaCte: 0,
        Persona: { Id: BigInt(1), Nombre: "Consumidor", Apellido: "Final", Dni: null },
      },
    },
    DetalleComprobante: [],
    ...overrides,
  };
}

function cobrar(body: unknown = { formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }] }) {
  const req = new NextRequest("http://localhost:3000/api/cobros/55", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id: "55" }) });
}

describe("POST /api/cobros/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: { id: "auth-1" } as any,
      sucursalId: 3,
      isSuperAdmin: false,
      permissions: ["caja:set"],
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: BigInt(10),
      SucursalId: SUCURSAL_CAJA,
    } as any);
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(facturaPendiente() as any);
  });

  it("retorna 403 sin permiso de caja", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await cobrar();
    expect(res.status).toBe(403);
  });

  it("retorna 400 si los pagos no suman el total", async () => {
    const res = await cobrar({ formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 500 }] });
    expect(res.status).toBe(400);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("autoriza la factura en ARCA al cobrarla, con la sucursal donde se emitió", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: true,
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
    });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue({ PuntoVenta: 4 } as any);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(1), SUCURSAL_FACTURA);
    expect(data.cobro).toMatchObject({
      arcaStatus: "AUTORIZADO",
      cae: "76123456789012",
      caeFchVto: "20261212",
      cbteNumero: 48,
      puntoVenta: 4,
    });
  });

  it("usa la sucursal de la caja si la factura no tiene sucursal", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue(
      facturaPendiente({ SucursalId: null }) as any,
    );
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" });
    vi.mocked(prisma.facturaElectronica.findUnique).mockResolvedValue(null);

    await cobrar();
    expect(autorizarComprobante).toHaveBeenCalledWith(BigInt(55), BigInt(1), SUCURSAL_CAJA);
  });

  it("si ARCA rechaza, el cobro queda hecho y devuelve el error", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockResolvedValue({
      success: false,
      errores: "10016: fecha anterior al último comprobante",
    });

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("RECHAZADO");
    expect(data.cobro.arcaErrores).toContain("10016");
    expect(data.cobro.cae).toBeUndefined();
  });

  it("si ARCA tira una excepción, el cobro igual responde 200 con el aviso", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(autorizarComprobante).mockRejectedValue(new Error("ECONNRESET"));

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.cobro.arcaStatus).toBe("RECHAZADO");
    expect(data.cobro.arcaErrores).toMatch(/reintentala desde Caja/);
  });

  it("no llama a ARCA si el comercio no tiene la facturación electrónica habilitada", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await cobrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
    expect(data.cobro.arcaStatus).toBeNull();
  });

  it("no llama a ARCA si al cobrar se pasa a cobro de cuenta corriente", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);

    const res = await cobrar({
      formasPago: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: 1000 }],
      tipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
    });

    expect(res.status).toBe(200);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });
});
