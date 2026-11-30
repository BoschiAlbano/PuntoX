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
