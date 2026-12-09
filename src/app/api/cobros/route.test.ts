/**
 * Tests de GET /api/cobros: facturas pendientes de cobro (modo "puesto de caja
 * separado").
 *
 * Lo central: solo lista las de la sucursal activa (y las viejas sin
 * sucursal), porque una factura se cobra en la caja de la sucursal donde se
 * emitió. Antes se listaban las de todas las sucursales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

function contexto(sucursalId: number) {
  return {
    tenantId: 1,
    usuarioId: 1,
    user: {} as any,
    sucursalId,
    isSuperAdmin: false,
    permissions: ["caja:get"],
  } as any;
}

describe("GET /api/cobros", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.comprobante.count).mockResolvedValue(0);
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
  });

  it("retorna 403 sin permiso de caja", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(new NextRequest("http://localhost:3000/api/cobros"));
    expect(res.status).toBe(403);
  });

  it("filtra por la sucursal activa (y las facturas sin sucursal)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(contexto(3));

    const res = await GET(new NextRequest("http://localhost:3000/api/cobros?page=1&limit=20"));

    expect(res.status).toBe(200);
    const where = vi.mocked(prisma.comprobante.findMany).mock.calls[0][0]?.where;
    expect(where).toMatchObject({
      TenantId: BigInt(1),
      OR: [{ SucursalId: BigInt(3) }, { SucursalId: null }],
    });
  });

  it("el conteo del menú usa el mismo filtro de sucursal", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(contexto(3));
    vi.mocked(prisma.comprobante.count).mockResolvedValue(2);

    const res = await GET(new NextRequest("http://localhost:3000/api/cobros?count=true"));
    const data = await res.json();

    expect(data).toEqual({ count: 2 });
    const where = vi.mocked(prisma.comprobante.count).mock.calls[0][0]?.where;
    expect(where).toMatchObject({ OR: [{ SucursalId: BigInt(3) }, { SucursalId: null }] });
  });

  it("sin sucursal activa no filtra por sucursal", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(contexto(0));

    await GET(new NextRequest("http://localhost:3000/api/cobros?count=true"));

    const where = vi.mocked(prisma.comprobante.count).mock.calls[0][0]?.where;
    expect(where).not.toHaveProperty("OR");
  });

  // SPEC-COR-001, Tarea 6 (A15): clienteId es el de la factura, no el Id del comprobante.
  describe("clienteId (A15)", () => {
    function comprobante(
      factura: Record<string, unknown> | null,
      overrides: Record<string, unknown> = {},
    ) {
      return {
        Id: BigInt(55),
        Numero: BigInt(12),
        TipoComprobante: 2,
        Fecha: new Date("2026-12-02T12:00:00Z"),
        SubTotal: 1000,
        Descuento: 0,
        Total: 1000,
        Comprobante_Factura: factura,
        DetalleComprobante: [],
        ...overrides,
      };
    }

    it("devuelve el ClienteId de la factura, distinto del Id del comprobante", async () => {
      vi.mocked(getAuthContext).mockResolvedValue(contexto(3));
      vi.mocked(prisma.comprobante.count).mockResolvedValue(1);
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([
        comprobante({
          ClienteId: BigInt(777),
          Estado: 1,
          Persona_Cliente: {
            ActivarCtaCte: true,
            Persona: { Id: BigInt(777), Nombre: "Ana", Apellido: "Pérez", Dni: "123" },
          },
        }),
      ] as any);

      const res = await GET(new NextRequest("http://localhost:3000/api/cobros"));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.data[0].id).toBe(55);
      expect(data.data[0].clienteId).toBe(777);
      expect(data.data[0].clienteId).not.toBe(data.data[0].id);
    });

    it("cada comprobante lleva el clienteId de su propia factura", async () => {
      vi.mocked(getAuthContext).mockResolvedValue(contexto(3));
      vi.mocked(prisma.comprobante.count).mockResolvedValue(2);
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([
        comprobante({ ClienteId: BigInt(5), Estado: 1, Persona_Cliente: null }),
        comprobante(
          { ClienteId: BigInt(8), Estado: 1, Persona_Cliente: null },
          { Id: BigInt(56) },
        ),
      ] as any);

      const data = await (
        await GET(new NextRequest("http://localhost:3000/api/cobros"))
      ).json();

      expect(data.data.map((c: any) => [c.id, c.clienteId])).toEqual([
        [55, 5],
        [56, 8],
      ]);
    });

    it("sin factura asociada, clienteId es null", async () => {
      vi.mocked(getAuthContext).mockResolvedValue(contexto(3));
      vi.mocked(prisma.comprobante.count).mockResolvedValue(1);
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([comprobante(null)] as any);

      const data = await (
        await GET(new NextRequest("http://localhost:3000/api/cobros"))
      ).json();

      expect(data.data[0].clienteId).toBeNull();
    });
  });
});
