/** Categorías del Marketplace para la tienda (SPEC-PROV-011 D8): solo habilitadas, solo tiendas. */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";

const { db, getAuthContext } = vi.hoisted(() => ({
  db: { categoriaMarketplace: { findMany: vi.fn() } },
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext }));

import { GET } from "./route";

const req = () => new NextRequest("http://localhost/api/marketplace/categorias");

describe("GET /api/marketplace/categorias", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthContext.mockResolvedValue({ tenantId: 1n, usuarioId: 2n, sucursalId: 0 });
  });

  it("pide marketplace:get y tipo TIENDA", async () => {
    db.categoriaMarketplace.findMany.mockResolvedValue([]);
    await GET(req());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("lista solo las habilitadas, en orden, con id y nombre", async () => {
    db.categoriaMarketplace.findMany.mockResolvedValue([
      { Id: 1n, Nombre: "Almacén" },
      { Id: 2n, Nombre: "Bebidas" },
    ]);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: [
        { id: 1, nombre: "Almacén" },
        { id: 2, nombre: "Bebidas" },
      ],
    });
    expect(db.categoriaMarketplace.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { EstaEliminado: false } }),
    );
  });

  it("si la sesión rechaza (proveedor), no lee nada", async () => {
    getAuthContext.mockRejectedValue(Object.assign(new Error("x"), { statusCode: 403 }));
    const res = await GET(req());
    expect(res.status).not.toBe(200);
    expect(db.categoriaMarketplace.findMany).not.toHaveBeenCalled();
  });
});
