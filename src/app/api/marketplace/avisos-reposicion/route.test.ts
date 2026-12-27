import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { DELETE, GET, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/marketplace/catalogo", () => ({ armarCatalogoGeneral: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    publicacionArticulo: { findUnique: vi.fn() },
    avisoReposicion: { findMany: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
  },
}));

const URL_BASE = "http://localhost/api/marketplace/avisos-reposicion";
const get = () => GET(new NextRequest(URL_BASE));
const post = (body: unknown) => POST(new NextRequest(URL_BASE, { method: "POST", body: JSON.stringify(body) }));
const del = (qs: string) => DELETE(new NextRequest(`${URL_BASE}${qs}`, { method: "DELETE" }));
const conCatalogo = (...data: unknown[]) =>
  vi.mocked(armarCatalogoGeneral).mockResolvedValue({ data } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(prisma.publicacionArticulo.findUnique).mockResolvedValue({ TenantId: 5n, ArticuloId: 90n } as never);
  conCatalogo({ publicacionId: 11, stock: { tipo: "SIN_STOCK" } });
});

describe("/api/marketplace/avisos-reposicion (SPEC-PROV-012 D10)", () => {
  it.each([
    ["GET", get, "marketplace:get"],
    ["POST", () => post({ publicacionId: 11 }), "marketplace:set"],
    ["DELETE", () => del("?publicacionId=11"), "marketplace:set"],
  ])("%s pide su permiso y TIENDA", async (_m, llamar, permission) => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Esta función es solo para tiendas"));
    expect((await llamar()).status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission, tipoComercio: "TIENDA" });
  });

  it("GET devuelve solo los de la tienda de la sesión", async () => {
    vi.mocked(prisma.avisoReposicion.findMany).mockResolvedValue([{ PublicacionId: 11n }] as never);
    expect(await (await get()).json()).toEqual({ publicacionIds: [11] });
    expect(vi.mocked(prisma.avisoReposicion.findMany).mock.calls[0][0]?.where).toEqual({ TiendaTenantId: 7n });
  });

  it("POST lo decide con el catálogo de la tienda, y repetirlo no falla", async () => {
    for (let i = 0; i < 2; i++) expect((await post({ publicacionId: 11 })).status).toBe(200);
    expect(vi.mocked(armarCatalogoGeneral).mock.calls[0][1]).toMatchObject({
      tiendaTenantId: 7,
      filtros: { proveedorId: 5, articuloIds: [90n] },
    });
    expect(prisma.avisoReposicion.createMany).toHaveBeenCalledWith({
      data: [{ TiendaTenantId: 7n, PublicacionId: 11n }],
      skipDuplicates: true,
    });
  });

  it("POST: 404 si no existe o la tienda no la ve", async () => {
    conCatalogo();
    expect((await post({ publicacionId: 11 })).status).toBe(404);
    vi.mocked(prisma.publicacionArticulo.findUnique).mockResolvedValue(null);
    expect((await post({ publicacionId: 11 })).status).toBe(404);
    expect(prisma.avisoReposicion.createMany).not.toHaveBeenCalled();
  });

  it("POST: 409 si ya tiene stock", async () => {
    conCatalogo({ publicacionId: 11, stock: { tipo: "POCAS" } });
    const res = await post({ publicacionId: 11 });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("Este producto ya tiene stock");
    expect(prisma.avisoReposicion.createMany).not.toHaveBeenCalled();
  });

  it("rechaza un tenant en el cuerpo y un id inválido", async () => {
    expect((await post({ publicacionId: 11, tiendaTenantId: 9 })).status).toBe(400);
    expect((await post({ publicacionId: 0 })).status).toBe(400);
    expect((await del("")).status).toBe(400);
  });

  it("DELETE no falla si no existía y filtra por la tienda", async () => {
    vi.mocked(prisma.avisoReposicion.deleteMany).mockResolvedValue({ count: 0 });
    expect((await del("?publicacionId=11")).status).toBe(200);
    expect(prisma.avisoReposicion.deleteMany).toHaveBeenCalledWith({
      where: { TiendaTenantId: 7n, PublicacionId: 11n },
    });
  });
});
