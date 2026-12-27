import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import { DELETE, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    seguimientoProveedor: { createMany: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
    tenant: { findFirst: vi.fn() },
    vinculoComercial: { findFirst: vi.fn() },
  },
}));

const llamar = (handler: typeof POST, id = "5") =>
  handler(new NextRequest("http://localhost/api/x", { method: "POST" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(prisma.tenant.findFirst).mockResolvedValue({ Id: 5n } as never);
  vi.mocked(prisma.vinculoComercial.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.seguimientoProveedor.findUnique).mockResolvedValue({
    Silenciado: false,
    TiposSilenciados: [],
  } as never);
  vi.mocked(prisma.seguimientoProveedor.deleteMany).mockResolvedValue({ count: 0 });
});

describe("/api/marketplace/proveedores/[id]/seguir (SPEC-PROV-012 D1)", () => {
  it.each([["POST", POST], ["DELETE", DELETE]])("%s pide marketplace:set y TIENDA", async (_m, handler) => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para tiendas"));
    expect((await llamar(handler)).status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "marketplace:set",
      tipoComercio: "TIENDA",
    });
  });

  it("seguir dos veces responde lo mismo", async () => {
    for (let i = 0; i < 2; i++) {
      const res = await llamar(POST);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ seguimiento: { silenciado: false, tiposSilenciados: [] } });
    }
    expect(prisma.seguimientoProveedor.createMany).toHaveBeenCalledWith({
      data: [{ ProveedorTenantId: 5n, TiendaTenantId: 7n }],
      skipDuplicates: true,
    });
  });

  it.each(["5", "abc"])("no visible y sin vínculo, o id inválido (%s): 404 con el mismo mensaje", async (id) => {
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    const res = await llamar(POST, id);
    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toBe("No encontramos a este proveedor");
    expect(prisma.seguimientoProveedor.createMany).not.toHaveBeenCalled();
  });

  it("dejar de seguir no falla si no lo seguía ni si ya no es visible", async () => {
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    const res = await llamar(DELETE);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ seguimiento: null });
    expect(prisma.seguimientoProveedor.deleteMany).toHaveBeenCalledWith({
      where: { ProveedorTenantId: 5n, TiendaTenantId: 7n },
    });
  });
});
