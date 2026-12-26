/**
 * Categorías del proveedor (SPEC-PROV-011 T06): GET y PUT.
 * Mocks: getAuthContext (respeta `tipoComercio`), prisma (la transacción usa el mismo objeto) y
 * los helpers de lock; `categoriasLocks` y `handleError` son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const db = {
    rubro: { findMany: vi.fn() },
    articulo: { groupBy: vi.fn() },
    categoriaMarketplace: { findMany: vi.fn(), count: vi.fn() },
    rubroCategoriaMarketplace: { findMany: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(),
  };
  return { default: db };
});

type M = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  rubro: { findMany: M };
  articulo: { groupBy: M };
  categoriaMarketplace: { findMany: M; count: M };
  rubroCategoriaMarketplace: { findMany: M; deleteMany: M; upsert: M };
  $transaction: M;
};

const TENANT = 7;
const URL = "http://localhost/api/portal-proveedor/categorias";
const put = (body: unknown) => new NextRequest(URL, { method: "PUT", body: JSON.stringify(body) });
const orden: string[] = [];

function sesion(tipo: TipoComercio = "PROVEEDOR") {
  vi.mocked(getAuthContext).mockImplementation((async (o?: { tipoComercio?: TipoComercio }) => {
    if (o?.tipoComercio && o.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return { tenantId: TENANT, usuarioId: 3, sucursalId: 0, tipoComercio: tipo };
  }) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  orden.length = 0;
  sesion();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(configurarTimeoutLocks).mockImplementation(async () => void orden.push("timeout"));
  vi.mocked(bloquearClave).mockImplementation(async (_t, c) => void orden.push(`X:${c}`));
  vi.mocked(bloquearClaveCompartida).mockImplementation(async (_t, c) => void orden.push(`S:${c}`));
  // Rubros propios: 1 y 2. Devuelve solo los pedidos que son del comercio.
  db.rubro.findMany.mockImplementation(async ({ where }: { where: { Id: { in: bigint[] } } }) =>
    [
      { Id: 1n, Descripcion: "Bebidas" },
      { Id: 2n, Descripcion: "Snacks" },
    ].filter((r) => where.Id.in.includes(r.Id)),
  );
  db.categoriaMarketplace.count.mockResolvedValue(1);
  db.rubroCategoriaMarketplace.findMany.mockResolvedValue([]);
  db.rubroCategoriaMarketplace.deleteMany.mockResolvedValue({ count: 1 });
  db.rubroCategoriaMarketplace.upsert.mockResolvedValue({});
  db.articulo.groupBy.mockResolvedValue([]);
});

describe("GET /api/portal-proveedor/categorias", () => {
  it("lista rubros con categoría, estado y publicaciones públicas; pide permiso y filtra por comercio", async () => {
    db.rubro.findMany.mockResolvedValue([
      { Id: 1n, Descripcion: "Bebidas", EstaEliminado: false, CategoriaMarketplace: [{ Categoria: { Id: 10n, Nombre: "Almacén", EstaEliminado: false } }] },
      { Id: 2n, Descripcion: "Limpieza", EstaEliminado: false, CategoriaMarketplace: [{ Categoria: { Id: 11n, Nombre: "Hogar", EstaEliminado: true } }] },
      { Id: 3n, Descripcion: "Varios", EstaEliminado: false, CategoriaMarketplace: [] },
    ]);
    db.articulo.groupBy.mockResolvedValue([{ RubroId: 1n, _count: { _all: 12 } }]);
    db.categoriaMarketplace.findMany.mockResolvedValue([{ Id: 10n, Nombre: "Almacén" }]);

    const res = await GET(new NextRequest(URL));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PUBLICACIONES, tipoComercio: "PROVEEDOR" }),
    );
    expect(json.rubros).toEqual([
      { rubroId: 1, nombre: "Bebidas", categoria: { id: 10, nombre: "Almacén" }, estado: "VALIDA", publicacionesPublicas: 12 },
      { rubroId: 2, nombre: "Limpieza", categoria: { id: 11, nombre: "Hogar" }, estado: "CATEGORIA_DESHABILITADA", publicacionesPublicas: 0 },
      { rubroId: 3, nombre: "Varios", categoria: null, estado: "SIN_CATEGORIA", publicacionesPublicas: 0 },
    ]);
    expect(json.categorias).toEqual([{ id: 10, nombre: "Almacén" }]);
    expect(db.rubro.findMany.mock.calls[0][0].where).toEqual({ TenantId: 7n, EstaEliminado: false });
    expect(db.articulo.groupBy.mock.calls[0][0].where.TenantId).toBe(7n);
  });

  it("un comercio que no es proveedor recibe 403", async () => {
    sesion("TIENDA" as TipoComercio);
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(403);
    expect(db.rubro.findMany).not.toHaveBeenCalled();
  });
});

describe("PUT /api/portal-proveedor/categorias", () => {
  it("asigna y reemplaza por una habilitada: todo en una transacción con G compartido y T exclusivo", async () => {
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 10 }, { rubroId: 2, categoriaId: 10 }] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ asignados: 2, quitados: 0 });
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PUBLICACIONES, tipoComercio: "PROVEEDOR" }),
    );
    expect(orden).toEqual(["timeout", "S:catmkt:categorias", "X:catmkt:tenant:7"]);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 15_000, maxWait: 10_000 });
    expect(db.rubroCategoriaMarketplace.upsert).toHaveBeenCalledTimes(2);
    expect(db.rubroCategoriaMarketplace.upsert.mock.calls[0][0]).toMatchObject({
      where: { TenantId_RubroId: { TenantId: 7n, RubroId: 1n } },
      update: { CategoriaMarketplaceId: 10n },
    });
    // Los rubros se validan en el comercio de la sesión, en una sola consulta.
    expect(db.rubro.findMany).toHaveBeenCalledTimes(1);
    expect(db.rubro.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 7n });
  });

  it("quitar la categoría de un rubro sin publicaciones públicas se permite", async () => {
    db.rubroCategoriaMarketplace.findMany.mockResolvedValue([{ RubroId: 1n }]);
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: null }] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ asignados: 0, quitados: 1 });
    expect(db.rubroCategoriaMarketplace.deleteMany).toHaveBeenCalledWith({ where: { TenantId: 7n, RubroId: 1n } });
  });

  it("quitar con publicaciones públicas responde 409 con cantidad y cómo resolverlo, y no escribe nada", async () => {
    db.rubroCategoriaMarketplace.findMany.mockResolvedValue([{ RubroId: 1n }]);
    db.articulo.groupBy.mockResolvedValue([{ RubroId: 1n, _count: { _all: 12 } }]);

    const res = await PUT(
      put({ asignaciones: [{ rubroId: 2, categoriaId: 10 }, { rubroId: 1, categoriaId: null }] }),
    );
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(JSON.stringify(json)).toContain("El rubro «Bebidas» tiene 12 publicaciones públicas");
    expect(JSON.stringify(json)).toContain("Solo clientes");
    expect(JSON.stringify(json)).toContain("/portal-proveedor/categorias");
    expect(db.rubroCategoriaMarketplace.upsert).not.toHaveBeenCalled();
    expect(db.rubroCategoriaMarketplace.deleteMany).not.toHaveBeenCalled();
  });

  it("un rubro que no tenía categoría se puede 'quitar' aunque haya públicas (ya estaba sin ella)", async () => {
    db.articulo.groupBy.mockResolvedValue([{ RubroId: 1n, _count: { _all: 3 } }]);
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: null }] }));
    expect(res.status).toBe(200);
  });

  it("una categoría deshabilitada o inexistente responde 400 sin escribir", async () => {
    db.categoriaMarketplace.count.mockResolvedValue(0);
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 99 }] }));

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("no existe o está deshabilitada");
    expect(db.categoriaMarketplace.count.mock.calls[0][0].where).toMatchObject({ EstaEliminado: false });
    expect(db.rubroCategoriaMarketplace.upsert).not.toHaveBeenCalled();
  });

  it("un rubro de otro comercio responde 400 y no escribe", async () => {
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 10 }, { rubroId: 555, categoriaId: 10 }] }));

    expect(res.status).toBe(400);
    expect(db.rubroCategoriaMarketplace.upsert).not.toHaveBeenCalled();
    // El tenantId sale de la sesión: nunca del body.
    expect(db.rubro.findMany.mock.calls[0][0].where.TenantId).toBe(7n);
  });

  it("ignora un tenantId que venga en el body", async () => {
    await PUT(put({ tenantId: 999, asignaciones: [{ rubroId: 1, categoriaId: 10 }] }));
    expect(db.rubroCategoriaMarketplace.upsert.mock.calls[0][0].create.TenantId).toBe(7n);
  });

  it("body inválido o rubros repetidos responden 400", async () => {
    expect((await PUT(put({}))).status).toBe(400);
    expect((await PUT(put({ asignaciones: [] }))).status).toBe(400);
    expect((await PUT(put({ asignaciones: [{ rubroId: "x", categoriaId: 1 }] }))).status).toBe(400);
    expect(
      (await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 10 }, { rubroId: 1, categoriaId: null }] }))).status,
    ).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("lock vencido (55P03) responde 409 con el mensaje de cambio en curso", async () => {
    vi.mocked(bloquearClave).mockRejectedValue(Object.assign(new Error("lock timeout"), { code: "55P03" }));
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 10 }] }));

    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("Hay otro cambio de categorías en curso");
    expect(db.rubroCategoriaMarketplace.upsert).not.toHaveBeenCalled();
  });

  it("un comercio que no es proveedor recibe 403", async () => {
    sesion("TIENDA" as TipoComercio);
    const res = await PUT(put({ asignaciones: [{ rubroId: 1, categoriaId: 10 }] }));
    expect(res.status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
