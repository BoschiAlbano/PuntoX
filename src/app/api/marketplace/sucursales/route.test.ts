import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { sucursal: { findMany: vi.fn() } } }));

const req = () => new NextRequest("http://localhost/api/marketplace/sucursales");

describe("GET /api/marketplace/sucursales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  });

  it("pide marketplace:get y tipo TIENDA, y devuelve solo las activas de la tienda", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      { Id: BigInt(3), Nombre: "Casa Central", Direccion: "Av. Siempre Viva 1" },
    ] as never);

    const res = await GET(req());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: [{ id: 3, nombre: "Casa Central", direccion: "Av. Siempre Viva 1" }],
    });
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
    expect(vi.mocked(prisma.sucursal.findMany).mock.calls[0][0]).toMatchObject({
      where: { TenantId: 7, EstaActiva: true, EstaEliminado: false },
    });
  });

  it("un proveedor recibe 403 y no se consulta la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const res = await GET(req());

    expect(res.status).toBe(403);
    expect(prisma.sucursal.findMany).not.toHaveBeenCalled();
  });
});
