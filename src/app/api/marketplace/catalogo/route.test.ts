import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { armarCatalogo } from "@/lib/marketplace/catalogo";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import prisma from "@/DB/prisma";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/marketplace/catalogo", () => ({ armarCatalogo: vi.fn() }));

const req = (query = "") =>
  new NextRequest(`http://localhost/api/marketplace/catalogo${query}`);

const RESULTADO = {
  data: [{ publicacionId: 1, descripcion: "Yerba 1kg" }],
  pagination: { total: 1, page: 1, limit: 12, totalPages: 1 },
  filtros: { proveedores: [], marcas: [], rubros: [] },
  sinProveedores: false,
};

describe("GET /api/marketplace/catalogo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
    vi.mocked(armarCatalogo).mockResolvedValue(RESULTADO as never);
  });

  it("pide marketplace:get y tipo TIENDA", async () => {
    await GET(req());

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });
  });

  it("responde lo que arma el catálogo, con la tienda de la sesión y los valores por defecto", async () => {
    const res = await GET(req());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESULTADO);
    expect(armarCatalogo).toHaveBeenCalledWith(prisma, {
      tiendaTenantId: 7,
      filtros: {
        q: undefined,
        proveedorId: undefined,
        marcaId: undefined,
        rubroId: undefined,
        orden: "az",
      },
      page: 1,
      limit: 12,
    });
  });

  it("pasa los filtros de la query como números y el orden", async () => {
    await GET(
      req("?q=%20yerba%20&proveedorId=3&marcaId=4&rubroId=5&orden=nuevos&page=2&limit=24"),
    );

    expect(armarCatalogo).toHaveBeenCalledWith(prisma, {
      tiendaTenantId: 7,
      filtros: { q: "yerba", proveedorId: 3, marcaId: 4, rubroId: 5, orden: "nuevos" },
      page: 2,
      limit: 24,
    });
  });

  it("un proveedorId que la tienda no ve se delega: lo decide el catálogo, sin error", async () => {
    const vacio = { ...RESULTADO, data: [], sinProveedores: false };
    vi.mocked(armarCatalogo).mockResolvedValue(vacio as never);

    const res = await GET(req("?proveedorId=999"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(vacio);
    expect(vi.mocked(armarCatalogo).mock.calls[0][1].filtros).toMatchObject({
      proveedorId: 999,
    });
  });

  it("el comercio sale de la sesión: un tenantId en la query se ignora", async () => {
    await GET(req("?tenantId=99&tiendaTenantId=99"));

    expect(vi.mocked(armarCatalogo).mock.calls[0][1].tiendaTenantId).toBe(7);
  });

  it.each([
    ["orden inválido", "?orden=caro"],
    ["id no numérico", "?proveedorId=abc"],
    ["límite mayor al máximo", "?limit=1000"],
    ["página en cero", "?page=0"],
  ])("%s responde 400 y no arma el catálogo", async (_nombre, query) => {
    const res = await GET(req(query));

    expect(res.status).toBe(400);
    expect(armarCatalogo).not.toHaveBeenCalled();
  });

  it("un proveedor recibe 403 y no se arma el catálogo", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );

    const res = await GET(req());

    expect(res.status).toBe(403);
    expect(armarCatalogo).not.toHaveBeenCalled();
  });
});
