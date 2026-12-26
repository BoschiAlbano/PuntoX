/**
 * Baja de rubro del proveedor (SPEC-PROV-011 T07B): GET del impacto y POST.
 * Mocks: getAuthContext (respeta `tipoComercio`), prisma y los helpers de lock; el servicio
 * `bajaRubro`, `categoriasLocks` y `handleError` son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { getAuthContext, type TipoComercio } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({ registrarAuditoria: vi.fn() }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const db = {
    rubro: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    articulo: { findMany: vi.fn(), updateMany: vi.fn() },
    articuloComboItem: { findMany: vi.fn() },
    articuloStock: { findMany: vi.fn() },
    detallePedidoB2B: { findMany: vi.fn() },
    detalleTransferenciaStock: { findMany: vi.fn() },
    publicacionArticulo: { updateMany: vi.fn() },
    rubroCategoriaMarketplace: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  return { default: db };
});

type M = ReturnType<typeof vi.fn>;
const db = prisma as unknown as Record<string, Record<string, M>> & { $queryRaw: M; $transaction: M };

const URL = "http://localhost/api/portal-proveedor/rubros/baja";
const post = (body: unknown) => new NextRequest(URL, { method: "POST", body: JSON.stringify(body) });

const PUBLICA = {
  Id: 1n,
  Codigo: 1,
  Descripcion: "Alfajor",
  Publicacion: { Visibilidad: "PUBLICA", EstaEliminado: false },
  ArticuloStock: [],
};

function sesion(over: { tipo?: TipoComercio; permissions?: string[]; admin?: boolean } = {}) {
  const { tipo = "PROVEEDOR", permissions = [], admin = false } = over;
  vi.mocked(getAuthContext).mockImplementation((async (o?: { tipoComercio?: TipoComercio }) => {
    if (o?.tipoComercio && o.tipoComercio !== tipo) {
      throw createError.forbidden("Esta función es solo para proveedores");
    }
    return {
      tenantId: 7,
      usuarioId: 3,
      sucursalId: 0,
      tipoComercio: tipo,
      permissions,
      isAdministrador: admin,
      isSuperAdmin: false,
    };
  }) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  sesion({ permissions: ["productos:set"] });
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: false });
  db.articulo.findMany.mockResolvedValue([PUBLICA]);
  db.articuloComboItem.findMany.mockResolvedValue([]);
  db.rubro.findMany.mockResolvedValue([{ Id: 30n, Descripcion: "Varios" }]);
  db.articulo.updateMany.mockResolvedValue({ count: 1 });
  db.$queryRaw.mockResolvedValue([{ Id: 1n, Descripcion: "Alfajor" }]);
  db.articuloStock.findMany.mockResolvedValue([]);
  db.detallePedidoB2B.findMany.mockResolvedValue([]);
  db.detalleTransferenciaStock.findMany.mockResolvedValue([]);
  db.publicacionArticulo.updateMany.mockResolvedValue({ count: 1 });
  db.rubro.updateMany.mockResolvedValue({ count: 1 });
});

describe("GET /portal-proveedor/rubros/baja", () => {
  it("devuelve el impacto con el permiso de lectura de productos y solo para proveedores", async () => {
    const res = await GET(new NextRequest(`${URL}?rubroId=10`));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.huella).toBe("1:1");
    expect(data.articulos[0]).toMatchObject({ id: 1, visibilidad: "PUBLICA", integraCombo: false });
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.PRODUCTOS, tipoComercio: "PROVEEDOR" }),
    );
    // el comercio sale de la sesión
    expect(db.articulo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 7n, RubroId: 10n, EstaEliminado: false } }),
    );
  });

  it("400 sin rubroId y 403 en una tienda", async () => {
    expect((await GET(new NextRequest(URL))).status).toBe(400);
    sesion({ tipo: "TIENDA" });
    expect((await GET(new NextRequest(`${URL}?rubroId=10`))).status).toBe(403);
  });
});

describe("POST /portal-proveedor/rubros/baja", () => {
  const mover = { rubroId: 10, grupos: [{ accion: "MOVER", rubroDestinoId: 30, articuloIds: [1], visibilidad: "SOLO_CLIENTES" }], idsConfirmados: [1] };

  it("pide productos:set y solo proveedor; una tienda recibe 403 sin tocar la base", async () => {
    sesion({ tipo: "TIENDA" });
    const res = await POST(post({ ...mover, grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1] }] }));
    expect(res.status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.PRODUCTOS, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("400 con un body inválido", async () => {
    expect((await POST(post({ rubroId: "x" }))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("pasar a solo clientes sin publicaciones:set responde 403 y no escribe", async () => {
    const res = await POST(post(mover));
    expect(res.status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("con publicaciones:set pasa a solo clientes y da de baja el rubro", async () => {
    sesion({ permissions: ["productos:set", "publicaciones:set"] });
    const res = await POST(post(mover));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data).toMatchObject({ success: true, rubroId: 10, dadosDeBaja: 0 });
    expect(db.publicacionArticulo.updateMany).toHaveBeenCalledTimes(1);
  });

  it("el administrador no necesita el permiso suelto", async () => {
    sesion({ admin: true, permissions: [] });
    expect((await POST(post(mover))).status).toBe(200);
  });

  it("sin cambiar visibilidad no exige publicaciones:set", async () => {
    db.rubroCategoriaMarketplace.findMany.mockResolvedValue([
      { RubroId: 30n, Categoria: { EstaEliminado: false }, Rubro: { EstaEliminado: false } },
    ]);
    const res = await POST(post({ ...mover, grupos: [{ accion: "MOVER", rubroDestinoId: 30, articuloIds: [1] }] }));
    expect(res.status).toBe(200);
    expect(db.publicacionArticulo.updateMany).not.toHaveBeenCalled();
  });

  it("409 CAMBIO_EL_RUBRO se propaga con el impacto y sin escribir", async () => {
    const res = await POST(
      post({ rubroId: 10, grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1] }], idsConfirmados: [1, 2] }),
    );
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.details).toMatchObject({ codigo: "CAMBIO_EL_RUBRO", impacto: { huella: "1:1" } });
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
    expect(db.rubro.updateMany).not.toHaveBeenCalled();
  });

  it("409 PRODUCTOS_CON_RESERVAS se propaga con los productos", async () => {
    db.$queryRaw.mockResolvedValue([{ Id: 1n, Descripcion: "Alfajor" }]);
    db.articuloStock.findMany.mockResolvedValue([{ ArticuloId: 1n, CantidadReservada: "2" }]);
    const res = await POST(
      post({ rubroId: 10, grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1] }], idsConfirmados: [1] }),
    );
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.details).toMatchObject({
      codigo: "PRODUCTOS_CON_RESERVAS",
      productos: [{ id: 1, descripcion: "Alfajor", reservado: 2 }],
    });
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
  });

  it("audita BAJA_RUBRO después del commit con actor y contexto (movidos, destinos, visibilidad)", async () => {
    sesion({ permissions: ["productos:set", "publicaciones:set"] });
    const res = await POST(post(mover));
    expect(res.status).toBe(200);
    expect(registrarAuditoria).toHaveBeenCalledTimes(1);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 7,
        usuarioId: 3,
        accion: "BAJA_RUBRO",
        valorNuevo: expect.objectContaining({
          rubroId: 10,
          productosMovidos: 1,
          productosDadosDeBaja: 0,
          destinos: [{ rubroDestinoId: 30, cantidad: 1, pasaronASoloClientes: 1 }],
          cambioVisibilidad: true,
        }),
      }),
    );
  });

  it("si la auditoría falla, la baja igual responde 200", async () => {
    sesion({ permissions: ["productos:set", "publicaciones:set"] });
    vi.mocked(registrarAuditoria).mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(post(mover))).status).toBe(200);
  });

  it("si la baja falla (409), no audita nada", async () => {
    await POST(post({ rubroId: 10, grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1] }], idsConfirmados: [1, 2] }));
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("caso (a): rubro sin activos y no dado de baja, grupos e idsConfirmados vacíos: 200 y audita", async () => {
    db.articulo.findMany.mockResolvedValue([]);
    const res = await POST(post({ rubroId: 10, grupos: [], idsConfirmados: [] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, rubroId: 10, movidos: [], dadosDeBaja: 0 });
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: "BAJA_RUBRO",
        valorNuevo: expect.objectContaining({ productosMovidos: 0, cambioVisibilidad: false }),
      }),
    );
  });

  it("caso (b): rubro ya dado de baja y SIN activos: 409 YA_DADO_DE_BAJA, sin escribir ni auditar", async () => {
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    db.articulo.findMany.mockResolvedValue([]);
    const vacio = await POST(post({ rubroId: 10, grupos: [], idsConfirmados: [] }));
    expect(vacio.status).toBe(409);
    expect((await vacio.json()).error.details).toMatchObject({ motivo: "YA_DADO_DE_BAJA" });
    expect(db.articulo.updateMany).not.toHaveBeenCalled();
    expect(db.rubro.updateMany).not.toHaveBeenCalled();
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("modo heredados: rubro ya dado de baja con activos, DAR_DE_BAJA: 200, no toca el rubro y audita rubroYaDadoDeBaja", async () => {
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    const res = await POST(
      post({ rubroId: 10, grupos: [{ accion: "DAR_DE_BAJA", articuloIds: [1] }], idsConfirmados: [1] }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      success: true,
      dadosDeBaja: 1,
      rubroDadoDeBaja: false,
      rubroYaDadoDeBaja: true,
    });
    expect(db.articulo.updateMany).toHaveBeenCalledTimes(1);
    expect(db.rubro.updateMany).not.toHaveBeenCalled();
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: "BAJA_RUBRO",
        valorNuevo: expect.objectContaining({ rubroYaDadoDeBaja: true, productosDadosDeBaja: 1 }),
      }),
    );
  });

  it("modo heredados: MOVER a solo clientes exige publicaciones:set; con el permiso mueve y no da de baja el rubro", async () => {
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    expect((await POST(post(mover))).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();

    sesion({ permissions: ["productos:set", "publicaciones:set"] });
    const res = await POST(post(mover));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ rubroDadoDeBaja: false, rubroYaDadoDeBaja: true });
    expect(db.rubro.updateMany).not.toHaveBeenCalled();
  });

  it("modo normal: la respuesta indica que se dio de baja el rubro y la auditoría rubroYaDadoDeBaja=false", async () => {
    sesion({ permissions: ["productos:set", "publicaciones:set"] });
    const res = await POST(post(mover));
    expect(await res.json()).toMatchObject({ rubroDadoDeBaja: true, rubroYaDadoDeBaja: false });
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({ valorNuevo: expect.objectContaining({ rubroYaDadoDeBaja: false }) }),
    );
  });

  it("GET de impacto de un rubro ya dado de baja: 200 con estaEliminado=true y sus activos legados", async () => {
    db.rubro.findFirst.mockResolvedValue({ Id: 10n, Descripcion: "Golosinas", EstaEliminado: true });
    const res = await GET(new NextRequest(`${URL}?rubroId=10`));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.rubro.estaEliminado).toBe(true);
    expect(data.articulos).toHaveLength(1);
  });

  it("cancelar no es una llamada: sin POST no hay transacción ni escrituras", () => {
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.rubro.updateMany).not.toHaveBeenCalled();
  });
});
