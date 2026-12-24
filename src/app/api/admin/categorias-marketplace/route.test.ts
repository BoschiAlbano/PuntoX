/**
 * /api/admin/categorias-marketplace: CRUD, alcance, deshabilitar, rehabilitar y reasignar (A1).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { conLocksDeCategorias } from "@/lib/marketplace/categoriasLocks";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({ registrarAuditoria: vi.fn() }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/lib/marketplace/categoriasLocks", () => ({ conLocksDeCategorias: vi.fn() }));
vi.mock("@/DB/prisma", () => {
  const modelos = () => ({
    categoriaMarketplace: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      aggregate: vi.fn(),
      delete: vi.fn(),
    },
    rubroCategoriaMarketplace: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    articulo: { groupBy: vi.fn() },
  });
  const tx = modelos();
  return { default: { ...modelos(), __tx: tx } };
});

type Mocks = ReturnType<typeof Object.create> & Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const tx = (prisma as unknown as { __tx: Mocks }).__tx;
const db = prisma as unknown as Mocks;

const URL_BASE = "http://localhost:3000/api/admin/categorias-marketplace";
const pedir = (method: string, qs = "", body?: unknown) =>
  new NextRequest(`${URL_BASE}${qs}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const habilitada = { Id: 3n, Nombre: "Bebidas", EstaEliminado: false };
const deshabilitada = { Id: 3n, Nombre: "Bebidas", EstaEliminado: true };
const reemplazo = { Id: 5n, Nombre: "Almacén" };

/** Dos comercios (7 y 8), tres rubros, 4 publicaciones públicas. */
function relaciones() {
  tx.rubroCategoriaMarketplace.findMany.mockResolvedValue([
    { TenantId: 7n, RubroId: 70n },
    { TenantId: 7n, RubroId: 71n },
    { TenantId: 8n, RubroId: 80n },
  ]);
  tx.articulo.groupBy.mockResolvedValue([
    { RubroId: 70n, _count: { _all: 3 } },
    { RubroId: 80n, _count: { _all: 1 } },
  ]);
}

describe("/api/admin/categorias-marketplace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      isSuperAdmin: true,
      usuarioId: 77n,
      tenantId: 1n,
    } as never);
    vi.mocked(conLocksDeCategorias).mockImplementation((async (_o: unknown, fn: (t: unknown) => unknown) =>
      fn(tx)) as never);
    vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 1, omitidas: 0, fallidas: 0 });
    tx.categoriaMarketplace.updateMany.mockResolvedValue({ count: 1 });
    tx.rubroCategoriaMarketplace.updateMany.mockResolvedValue({ count: 3 });
  });

  describe("permisos", () => {
    it("403 a quien no es superadmin, en todos los métodos y sin tocar la base", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ isSuperAdmin: false } as never);
      const respuestas = [
        await GET(pedir("GET")),
        await POST(pedir("POST", "", { Nombre: "X" })),
        await PATCH(pedir("PATCH", "", { Id: 1, Nombre: "X" })),
        await DELETE(pedir("DELETE", "?Id=1")),
      ];
      expect(respuestas.map((r) => r.status)).toEqual([403, 403, 403, 403]);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
      expect(db.categoriaMarketplace.findMany).not.toHaveBeenCalled();
      expect(db.categoriaMarketplace.create).not.toHaveBeenCalled();
    });
  });

  describe("GET", () => {
    it("lista con la cantidad de relaciones", async () => {
      db.categoriaMarketplace.findMany.mockResolvedValue([
        { Id: 1n, Nombre: "Bebidas", Orden: 1, EstaEliminado: false, _count: { Rubros: 4 } },
      ]);
      const res = await GET(pedir("GET"));
      expect((await res.json()).data[0]).toMatchObject({ Nombre: "Bebidas", relaciones: 4 });
    });

    it("impacto sin Id: 400", async () => {
      expect((await GET(pedir("GET", "?impacto=true"))).status).toBe(400);
    });

    it("impacto de una habilitada: rubros, comercios distintos y publicaciones públicas", async () => {
      db.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      db.rubroCategoriaMarketplace.findMany.mockResolvedValue([
        { TenantId: 7n, RubroId: 70n },
        { TenantId: 7n, RubroId: 71n },
        { TenantId: 8n, RubroId: 80n },
      ]);
      db.articulo.groupBy.mockResolvedValue([
        { RubroId: 70n, _count: { _all: 3 } },
        { RubroId: 80n, _count: { _all: 1 } },
      ]);
      const res = await GET(pedir("GET", "?Id=3&impacto=true"));
      expect(await res.json()).toEqual({
        deshabilitada: false,
        rubros: 3,
        comercios: 2,
        publicacionesPublicas: 4,
      });
      // Solo cuenta publicaciones PUBLICA, no quitadas, de artículos no dados de baja
      expect(db.articulo.groupBy.mock.calls[0][0].where).toMatchObject({
        EstaEliminado: false,
        Publicacion: { is: { Visibilidad: "PUBLICA", EstaEliminado: false } },
      });
      expect(db.categoriaMarketplace.updateMany).not.toHaveBeenCalled();
    });

    it("impacto de una deshabilitada devuelve los pendientes", async () => {
      db.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      db.rubroCategoriaMarketplace.findMany.mockResolvedValue([{ TenantId: 7n, RubroId: 70n }]);
      db.articulo.groupBy.mockResolvedValue([{ RubroId: 70n, _count: { _all: 2 } }]);
      const body = await (await GET(pedir("GET", "?Id=3&impacto=true"))).json();
      expect(body).toMatchObject({ deshabilitada: true, rubros: 1, comercios: 1, publicacionesPublicas: 2 });
    });

    it("404 si no existe e Id inválido da 400", async () => {
      db.categoriaMarketplace.findUnique.mockResolvedValue(null);
      expect((await GET(pedir("GET", "?Id=99"))).status).toBe(404);
      expect((await GET(pedir("GET", "?Id=abc"))).status).toBe(400);
    });
  });

  describe("POST y PATCH (CRUD)", () => {
    it("alta: nombre repetido da 409; sin orden queda al final", async () => {
      db.categoriaMarketplace.findFirst.mockResolvedValueOnce({ Id: 1n });
      expect((await POST(pedir("POST", "", { Nombre: "Bebidas" }))).status).toBe(409);

      db.categoriaMarketplace.findFirst.mockResolvedValueOnce(null);
      db.categoriaMarketplace.aggregate.mockResolvedValue({ _max: { Orden: 13 } });
      db.categoriaMarketplace.create.mockResolvedValue({ Id: 20n, Nombre: "Nueva", Orden: 14 });
      const res = await POST(pedir("POST", "", { Nombre: "  Nueva " }));
      expect(res.status).toBe(201);
      expect(db.categoriaMarketplace.create).toHaveBeenCalledWith({ data: { Nombre: "Nueva", Orden: 14 } });
    });

    it("alta: nombre vacío da 400", async () => {
      expect((await POST(pedir("POST", "", { Nombre: "  " }))).status).toBe(400);
    });

    it("renombrar y reordenar; nombre de otra categoría da 409", async () => {
      db.categoriaMarketplace.findUnique.mockResolvedValue({ Id: 3n });
      db.categoriaMarketplace.findFirst.mockResolvedValueOnce({ Id: 9n });
      expect((await PATCH(pedir("PATCH", "", { Id: 3, Nombre: "Lácteos" }))).status).toBe(409);

      db.categoriaMarketplace.findFirst.mockResolvedValueOnce(null);
      db.categoriaMarketplace.update.mockResolvedValue({ Id: 3n, Nombre: "Lácteos", Orden: 4 });
      const res = await PATCH(pedir("PATCH", "", { Id: 3, Nombre: "Lácteos", Orden: 4 }));
      expect(res.status).toBe(200);
      expect(db.categoriaMarketplace.update).toHaveBeenCalledWith({
        where: { Id: 3n },
        data: { Nombre: "Lácteos", Orden: 4 },
      });
    });

    it("PATCH sin cambios da 400 y una categoría inexistente 404", async () => {
      expect((await PATCH(pedir("PATCH", "", { Id: 3 }))).status).toBe(400);
      db.categoriaMarketplace.findUnique.mockResolvedValue(null);
      expect((await PATCH(pedir("PATCH", "", { Id: 3, Orden: 2 }))).status).toBe(404);
    });
  });

  describe("DELETE: deshabilitar", () => {
    it("con reemplazo: G exclusivo, una sola updateMany de relaciones, sin avisos, con auditoría", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(reemplazo);
      relaciones();

      const res = await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        accion: "DESHABILITAR",
        rubrosAfectados: 3,
        comerciosAfectados: 2,
        publicacionesPublicas: 4,
        comerciosConAvisoNuevo: 0,
        comerciosConAvisoPendiente: 0,
        comerciosConFalloDeAviso: 0,
        reasignadas: true,
      });
      expect(conLocksDeCategorias).toHaveBeenCalledWith({ global: "exclusivo" }, expect.any(Function));
      expect(tx.categoriaMarketplace.updateMany).toHaveBeenCalledWith({
        where: { Id: 3n, EstaEliminado: false },
        data: { EstaEliminado: true },
      });
      // El reemplazo se revalida adentro: habilitado
      expect(tx.categoriaMarketplace.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { Id: 5n, EstaEliminado: false } }),
      );
      expect(tx.rubroCategoriaMarketplace.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.rubroCategoriaMarketplace.updateMany).toHaveBeenCalledWith({
        where: { CategoriaMarketplaceId: 3n },
        data: { CategoriaMarketplaceId: 5n },
      });
      expect(notificarAdministradores).not.toHaveBeenCalled();
      expect(registrarAuditoria).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 1n,
          usuarioId: 77n,
          accion: "DESHABILITAR_CATEGORIA_MKT",
          valorNuevo: expect.objectContaining({ reemplazoId: 5, rubrosAfectados: 3 }),
        }),
      );
    });

    it("sin reemplazo: no toca relaciones y avisa a cada comercio con deduplicación", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      relaciones();
      vi.mocked(notificarAdministradores)
        .mockResolvedValueOnce({ creadas: 2, omitidas: 0, fallidas: 0 })
        .mockResolvedValueOnce({ creadas: 0, omitidas: 0, fallidas: 1 });

      const res = await DELETE(pedir("DELETE", "?Id=3"));
      const body = await res.json();
      expect(body).toMatchObject({
        rubrosAfectados: 3,
        comerciosAfectados: 2,
        comerciosConAvisoNuevo: 1,
        comerciosConAvisoPendiente: 0,
        comerciosConFalloDeAviso: 1,
        comerciosConAvisoNuevoIds: [7],
        comerciosConAvisoPendienteIds: [],
        comerciosConFalloDeAvisoIds: [8],
        reasignadas: false,
      });
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).toHaveBeenCalledTimes(2);
      expect(notificarAdministradores).toHaveBeenCalledWith(
        7n,
        expect.objectContaining({ entidadTipo: "CATEGORIA_MKT", entidadId: "3" }),
        { deduplicar: true },
      );
      // La auditoría guarda los tres conjuntos con sus ids
      expect(registrarAuditoria).toHaveBeenCalledWith(
        expect.objectContaining({
          valorNuevo: expect.objectContaining({
            comerciosConAvisoNuevo: [7],
            comerciosConAvisoPendiente: [],
            comerciosConFalloDeAviso: [8],
          }),
        }),
      );
    });

    it("un comercio que ya tenía el aviso sin leer queda como pendiente (no como nuevo ni leído)", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      relaciones();
      vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 0, omitidas: 1, fallidas: 0 });
      const body = await (await DELETE(pedir("DELETE", "?Id=3"))).json();
      expect(body).toMatchObject({
        comerciosConAvisoNuevo: 0,
        comerciosConAvisoPendiente: 2,
        comerciosConFalloDeAviso: 0,
        comerciosConAvisoPendienteIds: [7, 8],
      });
    });

    it("fallo al generar el aviso (fallidas > 0, sin avisos nuevos) cuenta como fallo, aunque otro admin ya tuviera uno pendiente", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      relaciones();
      vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 0, omitidas: 1, fallidas: 1 });
      const body = await (await DELETE(pedir("DELETE", "?Id=3"))).json();
      expect(body).toMatchObject({
        comerciosConAvisoNuevo: 0,
        comerciosConAvisoPendiente: 0,
        comerciosConFalloDeAviso: 2,
      });
    });

    it("un comercio con un aviso nuevo y otro destinatario fallido cuenta como aviso nuevo", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      relaciones();
      vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 1, omitidas: 0, fallidas: 1 });
      const body = await (await DELETE(pedir("DELETE", "?Id=3"))).json();
      expect(body).toMatchObject({ comerciosConAvisoNuevo: 2, comerciosConFalloDeAviso: 0 });
    });

    it("si el aviso lanza, la acción igual responde 200 y el comercio queda con fallo de aviso", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      relaciones();
      vi.mocked(notificarAdministradores).mockRejectedValue(new Error("caída"));
      const res = await DELETE(pedir("DELETE", "?Id=3"));
      expect(res.status).toBe(200);
      expect((await res.json()).comerciosConFalloDeAviso).toBe(2);
    });

    it("sin relaciones no avisa a nadie ni actualiza relaciones", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.rubroCategoriaMarketplace.findMany.mockResolvedValue([]);
      const body = await (await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"))).json();
      expect(body).toMatchObject({ rubrosAfectados: 0, comerciosAfectados: 0 });
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
    });

    it("la segunda deshabilitación simultánea da 409 y no avisa ni audita", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.categoriaMarketplace.updateMany.mockResolvedValue({ count: 0 });
      const res = await DELETE(pedir("DELETE", "?Id=3"));
      expect(res.status).toBe(409);
      expect(notificarAdministradores).not.toHaveBeenCalled();
      expect(registrarAuditoria).not.toHaveBeenCalled();
    });

    it("reemplazo igual a la categoría: 400 sin abrir la transacción", async () => {
      const res = await DELETE(pedir("DELETE", "?Id=3&reemplazoId=3"));
      expect(res.status).toBe(400);
      expect(conLocksDeCategorias).not.toHaveBeenCalled();
    });

    it("reemplazo deshabilitado o inexistente: 400 y no se reasigna nada", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(null);
      relaciones();
      const res = await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"));
      expect(res.status).toBe(400);
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
      expect(registrarAuditoria).not.toHaveBeenCalled();
    });

    it("sin cambios parciales: si falla la actualización de relaciones, el error sale y no hay avisos ni auditoría", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(reemplazo);
      relaciones();
      tx.rubroCategoriaMarketplace.updateMany.mockRejectedValue(new Error("falla"));
      const res = await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"));
      expect(res.status).toBe(500);
      expect(notificarAdministradores).not.toHaveBeenCalled();
      expect(registrarAuditoria).not.toHaveBeenCalled();
    });

    it("si la cantidad actualizada difiere de la leída, 409 (la transacción se revierte)", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(reemplazo);
      relaciones();
      tx.rubroCategoriaMarketplace.updateMany.mockResolvedValue({ count: 2 });
      const res = await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"));
      expect(res.status).toBe(409);
      expect(registrarAuditoria).not.toHaveBeenCalled();
    });

    it("un conflicto de lock del helper (409) se propaga", async () => {
      vi.mocked(conLocksDeCategorias).mockRejectedValue(createError.conflict("Hay otro cambio"));
      expect((await DELETE(pedir("DELETE", "?Id=3"))).status).toBe(409);
    });

    it("404 si no existe y 400 sin Id", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(null);
      expect((await DELETE(pedir("DELETE", "?Id=3"))).status).toBe(404);
      expect((await DELETE(pedir("DELETE"))).status).toBe(400);
    });
  });

  describe("DELETE: rehabilitar", () => {
    it("rehabilita sin tocar relaciones ni avisar", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      const res = await DELETE(pedir("DELETE", "?Id=3"));
      expect(res.status).toBe(200);
      expect((await res.json()).accion).toBe("REHABILITAR");
      expect(tx.categoriaMarketplace.updateMany).toHaveBeenCalledWith({
        where: { Id: 3n, EstaEliminado: true },
        data: { EstaEliminado: false },
      });
      expect(tx.rubroCategoriaMarketplace.findMany).not.toHaveBeenCalled();
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
      expect(notificarAdministradores).not.toHaveBeenCalled();
      expect(registrarAuditoria).toHaveBeenCalledTimes(1);
      expect(registrarAuditoria).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 1n,
          usuarioId: 77n,
          accion: "REHABILITAR_CATEGORIA_MKT",
          valorNuevo: expect.objectContaining({ categoriaId: 3, estaEliminado: false }),
        }),
      );
    });

    it("con reemplazoId: 400 (solo se indica al deshabilitar)", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      expect((await DELETE(pedir("DELETE", "?Id=3&reemplazoId=5"))).status).toBe(400);
      expect(tx.categoriaMarketplace.updateMany).not.toHaveBeenCalled();
    });

    it("si otro la rehabilitó antes, 409", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.categoriaMarketplace.updateMany.mockResolvedValue({ count: 0 });
      expect((await DELETE(pedir("DELETE", "?Id=3"))).status).toBe(409);
    });
  });

  describe("DELETE: permanente", () => {
    it("borra solo si está deshabilitada y sin relaciones", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.rubroCategoriaMarketplace.count.mockResolvedValue(0);
      tx.categoriaMarketplace.delete.mockResolvedValue({});
      const res = await DELETE(pedir("DELETE", "?Id=3&permanente=true"));
      expect(res.status).toBe(200);
      expect(tx.categoriaMarketplace.delete).toHaveBeenCalledWith({ where: { Id: 3n } });
    });

    it("409 si sigue habilitada o si alguna relación la usa", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      expect((await DELETE(pedir("DELETE", "?Id=3&permanente=true"))).status).toBe(409);

      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.rubroCategoriaMarketplace.count.mockResolvedValue(2);
      expect((await DELETE(pedir("DELETE", "?Id=3&permanente=true"))).status).toBe(409);
      expect(tx.categoriaMarketplace.delete).not.toHaveBeenCalled();
    });

    it("el borrado que falla por una FK responde 409", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.rubroCategoriaMarketplace.count.mockResolvedValue(0);
      tx.categoriaMarketplace.delete.mockRejectedValue(new Error("FK"));
      expect((await DELETE(pedir("DELETE", "?Id=3&permanente=true"))).status).toBe(409);
    });
  });

  describe("PATCH REASIGNAR", () => {
    const reasignar = (body: Record<string, unknown> = {}) =>
      PATCH(pedir("PATCH", "", { Id: 3, accion: "REASIGNAR", reemplazoId: 5, ...body }));

    it("reasigna lo pendiente de una deshabilitada con una sola updateMany y audita", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(reemplazo);
      relaciones();
      const res = await reasignar();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ accion: "REASIGNAR", rubrosAfectados: 3, comerciosAfectados: 2 });
      expect(conLocksDeCategorias).toHaveBeenCalledWith({ global: "exclusivo" }, expect.any(Function));
      expect(tx.rubroCategoriaMarketplace.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.rubroCategoriaMarketplace.updateMany).toHaveBeenCalledWith({
        where: { CategoriaMarketplaceId: 3n },
        data: { CategoriaMarketplaceId: 5n },
      });
      expect(notificarAdministradores).not.toHaveBeenCalled();
      expect(registrarAuditoria).toHaveBeenCalledWith(
        expect.objectContaining({ accion: "REASIGNAR_CATEGORIA_MKT", usuarioId: 77n }),
      );
    });

    it("409 si la categoría sigue habilitada", async () => {
      tx.categoriaMarketplace.findUnique.mockResolvedValue(habilitada);
      expect((await reasignar()).status).toBe(409);
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
    });

    it("400 con reemplazo igual a la categoría, deshabilitado o inexistente", async () => {
      expect((await reasignar({ reemplazoId: 3 })).status).toBe(400);
      tx.categoriaMarketplace.findUnique.mockResolvedValue(deshabilitada);
      tx.categoriaMarketplace.findFirst.mockResolvedValue(null);
      relaciones();
      expect((await reasignar()).status).toBe(400);
      expect(tx.rubroCategoriaMarketplace.updateMany).not.toHaveBeenCalled();
    });

    it("400 sin reemplazoId y 404 si la categoría no existe", async () => {
      expect((await PATCH(pedir("PATCH", "", { Id: 3, accion: "REASIGNAR" }))).status).toBe(400);
      tx.categoriaMarketplace.findUnique.mockResolvedValue(null);
      expect((await reasignar()).status).toBe(404);
    });
  });
});
