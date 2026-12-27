import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { seguimientoProveedor: { updateManyAndReturn: vi.fn() } } }));

const patch = (body: unknown) =>
  PATCH(new NextRequest("http://localhost/api/x", { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "5" }),
  });
const actualizar = vi.mocked(prisma.seguimientoProveedor.updateManyAndReturn);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  actualizar.mockResolvedValue([{ Silenciado: false, TiposSilenciados: ["AVISO"] }] as never);
});

describe("PATCH /api/marketplace/proveedores/[id]/preferencias (SPEC-PROV-012 D2)", () => {
  it("silencia un tipo, solo en el seguimiento de la tienda de la sesión", async () => {
    const res = await patch({ tiposSilenciados: ["AVISO"] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ seguimiento: { silenciado: false, tiposSilenciados: ["AVISO"] } });
    expect(actualizar.mock.calls[0][0].where).toEqual({ ProveedorTenantId: 5n, TiendaTenantId: 7n });
  });

  it.each([[{ tiposSilenciados: ["REPOSICION"] }], [{}], [{ silenciado: true, tiendaTenantId: 9 }]])(
    "%j responde 400 sin tocar la base",
    async (body) => {
      expect((await patch(body)).status).toBe(400);
      expect(actualizar).not.toHaveBeenCalled();
    },
  );

  it("404 si no lo sigue", async () => {
    actualizar.mockResolvedValue([] as never);
    expect((await patch({ silenciado: true })).status).toBe(404);
  });
});
