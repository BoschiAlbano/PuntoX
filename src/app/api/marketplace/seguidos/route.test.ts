import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { listarSeguidos } from "@/lib/marketplace/seguimiento";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/marketplace/seguimiento", () => ({ listarSeguidos: vi.fn() }));

const get = (qs = "") => GET(new NextRequest(`http://localhost/api/marketplace/seguidos${qs}`));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(listarSeguidos).mockResolvedValue({ data: [], total: 21 });
});

describe("GET /api/marketplace/seguidos (SPEC-PROV-012 D12)", () => {
  it("lista paginado los de la tienda de la sesión, con ?q=", async () => {
    const res = await get("?q= norte &page=2&limit=10&tiendaTenantId=99");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      data: [],
      pagination: { total: 21, page: 2, limit: 10, totalPages: 3 },
    });
    expect(listarSeguidos).toHaveBeenCalledWith(expect.anything(), {
      tiendaTenantId: 7,
      q: "norte",
      page: 2,
      limit: 10,
    });
  });

  it.each(["?page=0", "?page=abc", "?limit=101"])("%s responde 400", async (qs) => {
    expect((await get(qs)).status).toBe(400);
  });
});
