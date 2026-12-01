import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { planIncluyeAFIP } from "@/lib/planes/features";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/planes/features", () => ({ planIncluyeAFIP: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    comprobante: { count: vi.fn() },
  },
}));

const DIA = 24 * 60 * 60 * 1000;
const configActiva = (venceEnDias = 200, produccion = true) => ({
  AfipHabilitado: true,
  AfipCertificado: "crt",
  AfipClavePrivada: "key",
  AfipEntornoProduccion: produccion,
  AfipCertificadoVence: new Date(Date.now() + venceEnDias * DIA),
});
const pedir = async () => {
  const res = await GET(new NextRequest("http://localhost:3000/api/dashboard/arca"));
  return { status: res.status, data: await res.json() };
};

describe("GET /api/dashboard/arca", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 4,
    } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva() as any,
    );
    vi.mocked(prisma.comprobante.count)
      .mockResolvedValueOnce(3) // pendientes
      .mockResolvedValueOnce(1); // rechazadas
  });

  it("400 sin sucursal activa", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    expect((await pedir()).status).toBe(400);
  });

  it("activa: cuenta pendientes y rechazadas de la sucursal en los últimos 5 días", async () => {
    const { status, data } = await pedir();
    expect(status).toBe(200);
    expect(data).toMatchObject({
      estado: "activa",
      produccion: true,
      pendientes: 3,
      rechazadas: 1,
      dias: 5,
    });
    const [pend, rech] = vi.mocked(prisma.comprobante.count).mock.calls.map(
      (c) => (c[0] as any).where,
    );
    for (const where of [pend, rech]) {
      expect(where).toMatchObject({
        TenantId: 1n,
        SucursalId: 4n,
        EstaEliminado: false,
        TipoComprobante: { in: [1, 2, 3, 6, 10] },
      });
      // Desde el inicio del día (hora Argentina) de hace 5 días
      const desde: Date = where.Fecha.gte;
      const dias = (Date.now() - desde.getTime()) / DIA;
      expect(dias).toBeGreaterThan(5);
      expect(dias).toBeLessThanOrEqual(6);
    }
    expect(pend.OR).toEqual([
      { FacturaElectronica: { is: null } },
      { FacturaElectronica: { is: { Estado: "PENDIENTE" } } },
    ]);
    expect(rech.FacturaElectronica).toEqual({ is: { Estado: "RECHAZADO" } });
  });

  it("certificado por vencer: avisa los días y sigue contando", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva(12, false) as any,
    );
    const { data } = await pedir();
    expect(data).toMatchObject({
      estado: "vence-pronto",
      diasParaVencer: 12,
      produccion: false,
      pendientes: 3,
    });
  });

  it("certificado vencido: sin conteos", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva(-1) as any,
    );
    const { data } = await pedir();
    expect(data).toMatchObject({ estado: "vencida", pendientes: null, rechazadas: null });
    expect(prisma.comprobante.count).not.toHaveBeenCalled();
  });

  it("sin certificado cargado: no habilitada", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      ...configActiva(),
      AfipClavePrivada: null,
    } as any);
    expect((await pedir()).data).toMatchObject({
      estado: "no-habilitada",
      pendientes: null,
    });
  });

  it("plan sin ARCA: sin-plan aunque esté configurada", async () => {
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);
    expect((await pedir()).data.estado).toBe("sin-plan");
    expect(prisma.comprobante.count).not.toHaveBeenCalled();
  });
});
