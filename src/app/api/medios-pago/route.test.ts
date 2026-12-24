import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    tarjeta: { findMany: vi.fn() },
    plataformaPago: { findMany: vi.fn() },
  },
}));

const req = () => new NextRequest("http://localhost/api/medios-pago");

describe("GET /api/medios-pago", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 1 } as never);
    vi.mocked(prisma.tarjeta.findMany).mockResolvedValue([{ Id: BigInt(3), Descripcion: "Visa" }] as never);
    vi.mocked(prisma.plataformaPago.findMany).mockResolvedValue([{ Id: BigInt(4), Nombre: "Payway" }] as never);
  });

  it("pide sesión pero ningún permiso de módulo, y filtra por comercio", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      MediosPagoHabilitados: [5, 1],
      TipoFormaPagoPorDefectoVenta: 0,
      TipoFormaPagoPorDefectoCompra: 3,
    } as never);
    const json = await (await GET(req())).json();
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).not.toHaveProperty("permission");
    expect(json).toEqual({
      habilitados: [1, 5],
      porDefecto: { venta: 1, compra: 3 },
      tarjetas: [{ id: 3, nombre: "Visa" }],
      plataformas: [{ id: 4, nombre: "Payway" }],
    });
    for (const f of [prisma.configuracion.findFirst, prisma.tarjeta.findMany, prisma.plataformaPago.findMany]) {
      expect(vi.mocked(f as ReturnType<typeof vi.fn>).mock.calls[0][0].where).toEqual({ TenantId: BigInt(1), EstaEliminado: false });
    }
  });

  it("sin configuración: los cinco medios y Efectivo", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    const json = await (await GET(req())).json();
    expect(json.habilitados).toHaveLength(5);
    expect(json.porDefecto).toEqual({ venta: 1, compra: 1 });
  });

  it("sin sesión da error", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));
    expect((await GET(req())).status).toBe(401);
  });
});
