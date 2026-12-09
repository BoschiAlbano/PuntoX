/**
 * Tests de POST /api/facturacion/electronica/[id]/reprocesar.
 *
 * Cubre el gating de plan y, de SPEC-COR-001 (A5 / D8), la sucursal del reproceso:
 * la del comprobante; si no tiene, la del header; si no hay ninguna, 400.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { planIncluyeAFIP } from "@/lib/planes/features";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/planes/features", () => ({
  planIncluyeAFIP: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findUnique: vi.fn() },
  },
}));

const db = prisma as any;

function crearReq() {
  return new NextRequest(
    "http://localhost:3000/api/facturacion/electronica/1/reprocesar",
    { method: "POST" },
  );
}

const ctx = { params: Promise.resolve({ id: "1" }) };

describe("POST /api/facturacion/electronica/[id]/reprocesar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 0,
    } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  });

  it("retorna 403 cuando el plan no incluye Facturación Electrónica", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);

    const res = await POST(crearReq(), ctx);
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error).toContain("no incluye Facturación Electrónica");
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
  });

  describe("A5 / D8: sucursal del reproceso", () => {
    it("usa la sucursal del comprobante aunque venga otra en el header", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        sucursalId: 9,
      } as any);
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n,
        SucursalId: 5n,
        FacturaElectronica: null,
      });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
      } as any);

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(200);
      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 5n);
    });

    it("sin sucursal en el comprobante usa la del header", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        sucursalId: 9,
      } as any);
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n,
        SucursalId: null,
        FacturaElectronica: null,
      });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
      } as any);

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(200);
      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 9n);
    });

    it.each([0, undefined])(
      "sin sucursal en el comprobante y header %s: 400 sin llamar a autorizarComprobante",
      async (header) => {
        vi.mocked(getAuthContext).mockResolvedValue({
          tenantId: 1,
          sucursalId: header,
        } as any);
        db.comprobante.findUnique.mockResolvedValue({
          Id: 1n,
          SucursalId: null,
          FacturaElectronica: null,
        });

        const res = await POST(crearReq(), ctx);
        const data = await res.json();

        expect(res.status).toBe(400);
        expect(data.error).toBe("No se pudo determinar la sucursal");
        expect(autorizarComprobante).not.toHaveBeenCalled();
      },
    );
  });
});
