import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    proveedor: { count: vi.fn(), findMany: vi.fn() },
    comprobante: { findMany: vi.fn() },
  },
}));

describe("GET /api/proveedores?Id= (pantalla de edición)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, user: {} } as any);
    vi.mocked(prisma.proveedor.count).mockResolvedValue(0);
    vi.mocked(prisma.proveedor.findMany).mockResolvedValue([]);
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue([]);
  });

  const filtro = async (query: string) => {
    await GET(new NextRequest(`http://localhost:3000/api/proveedores${query}`));
    return vi.mocked(prisma.proveedor.findMany).mock.calls[0][0]!.where!;
  };

  it("filtra por ese registro, aunque esté inactivo", async () => {
    const where = await filtro("?Id=77");
    expect(where).toMatchObject({ Id: 77n, TenantId: 1n });
    expect(where).not.toHaveProperty("EstaEliminado");
  });

  it("un Id inválido no devuelve cualquier registro", async () => {
    expect(await filtro("?Id=abc")).toMatchObject({ Id: 0n });
  });

  it("sin Id lista solo los activos", async () => {
    const where = await filtro("");
    expect(where).toMatchObject({ EstaEliminado: false });
    expect(where).not.toHaveProperty("Id");
  });
});

describe("GET /api/proveedores: SaldoCtaCte con NC de proveedor (SPEC-PROV-009 T04)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, user: {} } as any);
    vi.mocked(prisma.proveedor.count).mockResolvedValue(1);
    vi.mocked(prisma.proveedor.findMany).mockResolvedValue([
      { Id: 55n, RazonSocial: "Norte", LocalidadId: 1n, CondicionIvaId: 1n, EstaEliminado: false },
    ] as any);
  });

  it("la NC resta del saldo (compras 900 - pagos 400 - NC 150,50) y se consulta por comercio, tipo 13 y proveedor", async () => {
    vi.mocked(prisma.comprobante.findMany)
      .mockResolvedValueOnce([
        { Comprobante_Compra: { ProveedorId: 55n }, FormaPago: [{ Monto: "900.00" }] },
      ] as any)
      .mockResolvedValueOnce([
        { Comprobante_CtaCteProveedor: { ProveedorId: 55n }, Total: "400.00" },
      ] as any)
      .mockResolvedValueOnce([
        { Comprobante_Compra: { ProveedorId: 55n }, Total: "150.50" },
      ] as any);

    const res = await GET(new NextRequest("http://localhost:3000/api/proveedores"));
    const data = await res.json();

    expect(data.data[0].SaldoCtaCte).toBe(349.5);
    const ncWhere = (vi.mocked(prisma.comprobante.findMany).mock.calls[2][0] as any).where;
    expect(ncWhere).toEqual({
      TenantId: 1n,
      EstaEliminado: false,
      TipoComprobante: 13,
      Comprobante_Compra: { ProveedorId: { in: [55n] } },
    });
  });
});
