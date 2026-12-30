/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Tests de `GET /api/cajas/abiertas` (SPEC-CAJA-002 T08, escenario 26).
 * Mocks de sesión, autorización y Prisma; `handleError` y el monitor son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import * as modulo from "./route";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionCaja } from "@/lib/caja/autorizacionCaja";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/caja/autorizacionCaja", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/caja/autorizacionCaja")>()),
  resolverAutorizacionCaja: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    caja: { findMany: vi.fn() },
    formaPago: { findMany: vi.fn() },
    movimiento: { groupBy: vi.fn() },
    gasto: { groupBy: vi.fn() },
    movimientoRendicion: { findMany: async () => [], groupBy: async () => [] },
    sucursal: { findMany: vi.fn() },
    usuarioSucursal: { findMany: vi.fn() },
  },
}));

const db = prisma as any;

type Aut = Partial<{
  usuarioActivo: boolean;
  esAdministrador: boolean;
  esSuperAdmin: boolean;
  permisos: string[];
  operarCaja: boolean;
}>;

const autorizar = (a: Aut = {}) =>
  vi.mocked(resolverAutorizacionCaja).mockResolvedValue({
    usuarioActivo: true,
    esAdministrador: false,
    esSuperAdmin: false,
    permisos: [],
    operarCaja: true,
    ...a,
  } as never);

const SUPERVISOR: Aut = { permisos: ["caja_supervision:page", "caja_supervision:get"] };

const sesion = (extra: Record<string, unknown> = {}) =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 10,
    sucursalId: 0,
    ...extra,
  } as never);

const pedir = (query = "") =>
  GET(new NextRequest(`http://localhost:3000/api/cajas/abiertas${query}`));

const cajaAbierta = (id: bigint, titular: bigint, sucursalId: bigint, montoInicial = "1000") => ({
  Id: id,
  TenantId: 1n,
  SucursalId: sucursalId,
  UsuarioAperturaId: titular,
  MontoInicial: montoInicial,
  FechaApertura: new Date("2026-12-10T11:00:00.000Z"),
  FechaCierre: null,
  UsuarioCierreId: null,
  ModalidadCaja: "POR_USUARIO",
  EstaEliminado: false,
  Usuario_Caja_UsuarioAperturaIdToUsuario: {
    Id: titular,
    Nombre: `usuario${titular}`,
    Persona_Empleado: null,
  },
});

describe("GET /api/cajas/abiertas", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sesion();
    autorizar(SUPERVISOR);
    db.usuarioSucursal.findMany.mockResolvedValue([
      { SucursalId: 3n, Sucursal: { Id: 3n, Nombre: "Sucursal A" } },
    ]);
    db.sucursal.findMany.mockResolvedValue([]);
    db.caja.findMany.mockResolvedValue([]);
    db.formaPago.findMany.mockResolvedValue([]);
    db.movimiento.groupBy.mockResolvedValue([]);
    db.gasto.groupBy.mockResolvedValue([]);
  });

  it("es sólo lectura: el módulo exporta únicamente GET", () => {
    expect(Object.keys(modulo)).toEqual(["GET"]);
  });

  it("exige caja_supervision:get en la sesión: 403 sin permiso, sin tocar la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await pedir();

    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "caja_supervision:get",
    });
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("sólo caja:get no ve cajas ajenas: 403 aunque el JWT diga lo contrario", async () => {
    autorizar({ permisos: ["caja:page", "caja:get", "caja:set"] });

    const res = await pedir();

    expect(res.status).toBe(403);
    expect(db.caja.findMany).not.toHaveBeenCalled();
    expect(db.formaPago.findMany).not.toHaveBeenCalled();
  });

  it("los permisos salen de la base: supervisión sin page (sólo get) es 403", async () => {
    autorizar({ permisos: ["caja_supervision:get"] });

    expect((await pedir()).status).toBe(403);
  });

  it("200 con las cajas abiertas de las sucursales asignadas (esc. 26)", async () => {
    db.caja.findMany.mockResolvedValue([cajaAbierta(201n, 20n, 3n, "20000")]);
    db.formaPago.findMany.mockResolvedValue([]);

    const res = await pedir();
    const cuerpo = await res.json();

    expect(res.status).toBe(200);
    expect(cuerpo.total).toBe(1);
    expect(cuerpo.permisos).toEqual({ cierreExcepcional: false });
    expect(cuerpo.data[0]).toMatchObject({
      id: 201,
      sucursalId: 3,
      sucursalNombre: "Sucursal A",
      titular: { id: 20, nombre: "usuario20" },
      modalidad: "POR_USUARIO",
      estado: "ACTIVA",
      fondoInicial: 20000,
      efectivoEsperado: 20000,
    });
    expect(db.caja.findMany.mock.calls[0][0].where).toMatchObject({
      TenantId: 1n,
      SucursalId: { in: [3n] },
      FechaCierre: null,
    });
  });

  it("el comercio sale de la sesión, nunca de la query", async () => {
    sesion({ tenantId: 7 });
    autorizar({ esAdministrador: true });
    db.sucursal.findMany.mockResolvedValue([{ Id: 3n, Nombre: "Sucursal A" }]);

    await pedir("?tenantId=99");

    expect(db.sucursal.findMany.mock.calls[0][0].where).toEqual({ TenantId: 7n });
    expect(db.caja.findMany.mock.calls[0][0].where.TenantId).toBe(7n);
  });

  it("ADMINISTRADOR ve todas las sucursales del comercio y puede el cierre excepcional", async () => {
    autorizar({ esAdministrador: true });
    db.sucursal.findMany.mockResolvedValue([
      { Id: 3n, Nombre: "Sucursal A" },
      { Id: 4n, Nombre: "Sucursal B" },
    ]);
    db.caja.findMany.mockResolvedValue([cajaAbierta(201n, 20n, 3n), cajaAbierta(301n, 30n, 4n)]);

    const res = await pedir();
    const cuerpo = await res.json();

    expect(res.status).toBe(200);
    expect(cuerpo.data.map((c: any) => c.sucursalNombre)).toEqual(["Sucursal A", "Sucursal B"]);
    expect(cuerpo.permisos.cierreExcepcional).toBe(true);
    expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });

  it("SUPERADMIN tiene el mismo alcance que ADMINISTRADOR", async () => {
    autorizar({ esSuperAdmin: true });
    db.sucursal.findMany.mockResolvedValue([{ Id: 3n, Nombre: "Sucursal A" }]);

    const res = await pedir();

    expect(res.status).toBe(200);
    expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
  });

  it("pedir una sucursal que no tiene asignada: 403 sin leer cajas (esc. 26)", async () => {
    const res = await pedir("?sucursalId=4");

    expect(res.status).toBe(403);
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("pedir una sucursal asignada la filtra", async () => {
    db.usuarioSucursal.findMany.mockResolvedValue([
      { SucursalId: 3n, Sucursal: { Id: 3n, Nombre: "Sucursal A" } },
      { SucursalId: 4n, Sucursal: { Id: 4n, Nombre: "Sucursal B" } },
    ]);

    await pedir("?sucursalId=4");

    expect(db.caja.findMany.mock.calls[0][0].where.SucursalId).toEqual({ in: [4n] });
  });

  it("filtra por responsable dentro del alcance", async () => {
    await pedir("?responsableId=20");

    expect(db.caja.findMany.mock.calls[0][0].where).toMatchObject({
      SucursalId: { in: [3n] },
      UsuarioAperturaId: 20n,
    });
  });

  it("ids inválidos: 400", async () => {
    for (const query of ["?sucursalId=abc", "?responsableId=0", "?sucursalId=-1"]) {
      expect((await pedir(query)).status).toBe(400);
    }
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("sin cajas abiertas responde lista vacía", async () => {
    const res = await pedir();

    expect(await res.json()).toMatchObject({ data: [], total: 0 });
  });

  it("estado SUSPENDIDA cuando el titular ya no puede operar", async () => {
    vi.mocked(resolverAutorizacionCaja).mockImplementation((async (
      _tx: unknown,
      p: { usuarioId: bigint },
    ) => ({
      usuarioActivo: true,
      esAdministrador: false,
      esSuperAdmin: false,
      ...SUPERVISOR,
      operarCaja: p.usuarioId !== 20n, // Laura (20) quedó sin caja:set
    })) as never);
    db.caja.findMany.mockResolvedValue([cajaAbierta(201n, 20n, 3n), cajaAbierta(202n, 30n, 3n)]);

    const cuerpo = await (await pedir()).json();

    expect(cuerpo.data.map((c: any) => [c.titular.id, c.estado])).toEqual([
      [20, "SUSPENDIDA"],
      [30, "ACTIVA"],
    ]);
  });

  it("un error de base de datos se maneja con handleError (500)", async () => {
    db.caja.findMany.mockRejectedValue(new Error("boom"));

    expect((await pedir()).status).toBe(500);
  });
});
