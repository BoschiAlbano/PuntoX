import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { createError } from "@/lib/errors/types";
import { listarPromocionesTienda } from "@/lib/marketplace/catalogo";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { __db: true } }));
vi.mock("@/lib/marketplace/catalogo", () => ({ listarPromocionesTienda: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));

const req = (query = "") => new NextRequest(`http://localhost/api/marketplace/promociones${query}`);

describe("GET /api/marketplace/promociones (SPEC-PROV-013)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 70, sucursalId: 3 } as never);
    vi.mocked(assertDentroDelLimite).mockResolvedValue(undefined);
    vi.mocked(listarPromocionesTienda).mockResolvedValue({ data: [{ id: 1 }], total: 9 } as never);
  });

  it("pide marketplace:get y tipo TIENDA; un proveedor recibe 403 sin leer", async () => {
    await GET(req());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
    vi.mocked(listarPromocionesTienda).mockClear();
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Solo para tiendas"));
    expect((await GET(req())).status).toBe(403);
    expect(listarPromocionesTienda).not.toHaveBeenCalled();
  });

  it("toma la tienda de la sesión y responde paginado", async () => {
    const res = await GET(req("?limit=8&tiendaTenantId=999"));
    expect(listarPromocionesTienda).toHaveBeenCalledWith(expect.anything(), { tiendaTenantId: 7, page: 1, limit: 8 });
    expect(await res.json()).toMatchObject({
      data: [{ id: 1 }],
      pagination: { total: 9, page: 1, limit: 8, totalPages: 2 },
    });
  });

  it.each(["?limit=0", "?limit=101", "?page=x"])("rechaza %s con 400 sin leer", async (query) => {
    expect((await GET(req(query))).status).toBe(400);
    expect(listarPromocionesTienda).not.toHaveBeenCalled();
  });

  it("comparte el límite del catálogo y responde 429 sin leer", async () => {
    vi.mocked(assertDentroDelLimite).mockRejectedValue(createError.tooManyRequests("Demasiadas consultas", 30));
    expect((await GET(req())).status).toBe(429);
    expect(assertDentroDelLimite).toHaveBeenCalledWith(LIMITES_API.exploracionMarketplace, "70", expect.any(String));
    expect(listarPromocionesTienda).not.toHaveBeenCalled();
  });
});
