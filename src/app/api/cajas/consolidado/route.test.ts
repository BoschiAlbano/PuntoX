/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Tests de `GET /api/cajas/consolidado` (SPEC-CAJA-002 T08, escenarios 27 a 29, 37 y 38).
 * Mocks de sesión, autorización y Prisma; `handleError` y el consolidado son los reales.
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

const pedir = (query = "") =>
  GET(new NextRequest(`http://localhost:3000/api/cajas/consolidado${query}`));

const usuario = (id: bigint) => ({ Id: id, Nombre: `usuario${id}`, Persona_Empleado: null });

const cajaAbierta = (id: bigint, titular: bigint, sucursalId: bigint, montoInicial: string) => ({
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
  Usuario_Caja_UsuarioAperturaIdToUsuario: usuario(titular),
});

const forma = (id: bigint, monto: string, cajaId: bigint, sucursalId: bigint, titular: bigint) => ({
  Id: id,
  TenantId: 1n,
  TipoPago: 1,
  Monto: monto,
  Comprobante: {
    TipoComprobante: 2,
    Movimiento: [
      {
        Id: id * 100n,
        TenantId: 1n,
        CajaId: cajaId,
        SucursalId: sucursalId,
        UsuarioId: titular,
        TipoMovimiento: 1,
        Usuario: usuario(titular),
      },
    ],
  },
  Gasto: null,
});

/** `caja.findMany` por bloque: A (abiertas), B (candidatas) y C (cerradas). */
function cajas(e: { abiertas?: any[]; candidatas?: any[]; cerradas?: any[] }) {
  db.caja.findMany.mockImplementation(async ({ where }: any) => {
    if (where.FechaCierre === null) return e.abiertas ?? [];
    if (where.OR) return e.candidatas ?? [];
    return e.cerradas ?? [];
  });
}

describe("GET /api/cajas/consolidado", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 10, sucursalId: 0 } as never);
    autorizar(SUPERVISOR);
    db.usuarioSucursal.findMany.mockResolvedValue([
      { SucursalId: 3n, Sucursal: { Id: 3n, Nombre: "Sucursal A" } },
      { SucursalId: 4n, Sucursal: { Id: 4n, Nombre: "Sucursal B" } },
    ]);
    db.sucursal.findMany.mockResolvedValue([]);
    cajas({});
    db.formaPago.findMany.mockResolvedValue([]);
    db.movimiento.groupBy.mockResolvedValue([]);
    db.gasto.groupBy.mockResolvedValue([]);
  });

  it("es sólo lectura: el módulo exporta únicamente GET", () => {
    expect(Object.keys(modulo)).toEqual(["GET"]);
  });

  it("exige caja_supervision:get en la sesión", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await pedir();

    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "caja_supervision:get",
    });
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("sólo caja:get no ve cajas ajenas: 403 sin consultar nada", async () => {
    autorizar({ permisos: ["caja:page", "caja:get"] });

    const res = await pedir();

    expect(res.status).toBe(403);
    expect(db.caja.findMany).not.toHaveBeenCalled();
    expect(db.formaPago.findMany).not.toHaveBeenCalled();
  });

  it("consolidado del comercio: agrega únicamente las sucursales autorizadas (esc. 28)", async () => {
    cajas({
      abiertas: [cajaAbierta(201n, 20n, 3n, "1000"), cajaAbierta(301n, 30n, 4n, "500")],
    });
    db.formaPago.findMany.mockResolvedValue([]);

    const res = await pedir();
    const { data } = await res.json();

    expect(res.status).toBe(200);
    expect(data.alcance).toEqual({
      todasLasAutorizadas: true,
      sucursales: [
        { id: 3, nombre: "Sucursal A" },
        { id: 4, nombre: "Sucursal B" },
      ],
    });
    expect(data.cajasAbiertas.total).toMatchObject({ cantidad: 2, fondoInicial: 1500 });
    for (const [arg] of db.caja.findMany.mock.calls) {
      expect(arg.where.SucursalId).toEqual({ in: [3n, 4n] });
    }
  });

  it("ADMINISTRADOR y SUPERADMIN ven todas las sucursales del comercio", async () => {
    for (const rol of [{ esAdministrador: true }, { esSuperAdmin: true }]) {
      vi.clearAllMocks();
      autorizar(rol);
      db.sucursal.findMany.mockResolvedValue([
        { Id: 3n, Nombre: "Sucursal A" },
        { Id: 4n, Nombre: "Sucursal B" },
        { Id: 5n, Nombre: "Sucursal C" },
      ]);
      cajas({});

      const res = await pedir();
      const { data } = await res.json();

      expect(res.status).toBe(200);
      expect(data.alcance.sucursales).toHaveLength(3);
      expect(db.usuarioSucursal.findMany).not.toHaveBeenCalled();
    }
  });

  it("consolidado de una sucursal: sólo esa; una ajena es 403 (esc. 26)", async () => {
    const ok = await pedir("?sucursalId=3");
    const { data } = await ok.json();

    expect(ok.status).toBe(200);
    expect(data.alcance).toEqual({
      todasLasAutorizadas: false,
      sucursales: [{ id: 3, nombre: "Sucursal A" }],
    });

    vi.clearAllMocks();
    cajas({});
    const ajena = await pedir("?sucursalId=9");
    expect(ajena.status).toBe(403);
    expect(db.caja.findMany).not.toHaveBeenCalled();
  });

  it("ADMINISTRADOR pide una sucursal de otro comercio: 404", async () => {
    autorizar({ esAdministrador: true });
    db.sucursal.findMany.mockResolvedValue([]);

    expect((await pedir("?sucursalId=999")).status).toBe(404);
  });

  it("por defecto el período es hoy en hora Argentina y se informa", async () => {
    const res = await pedir();
    const { data } = await res.json();

    const desde = new Date(data.periodo.desde);
    const hasta = new Date(data.periodo.hasta);
    expect(hasta.getTime() - desde.getTime()).toBe(24 * 60 * 60 * 1000);
    expect(desde.getUTCHours()).toBe(3); // 00:00 de Argentina (UTC-3)
  });

  it("desde/hasta en YYYY-MM-DD: el día 'hasta' entra completo y llega a las filas del bloque B (esc. 29)", async () => {
    cajas({ candidatas: [{ Id: 201n, SucursalId: 3n }] });
    db.formaPago.findMany.mockResolvedValue([forma(1n, "250", 201n, 3n, 20n)]);

    const res = await pedir("?sucursalId=3&desde=2026-12-01&hasta=2026-12-10");
    const { data } = await res.json();

    expect(data.periodo).toEqual({
      desde: "2026-12-01T03:00:00.000Z",
      hasta: "2026-12-11T03:00:00.000Z",
    });
    const conFecha = db.formaPago.findMany.mock.calls
      .map(([arg]: any) => arg.where)
      .find((w: any) => w.OR[1].Gasto.Fecha);
    expect(conFecha.OR[1].Gasto.Fecha).toEqual({
      gte: new Date("2026-12-01T03:00:00.000Z"),
      lt: new Date("2026-12-11T03:00:00.000Z"),
    });
    expect(data.flujosPeriodo.total).toMatchObject({ entradas: 250, efectivoNeto: 250 });
  });

  it("bloque C: los arqueos cerrados salen del snapshot guardado, separados de los flujos", async () => {
    cajas({
      cerradas: [
        {
          ...cajaAbierta(101n, 20n, 3n, "1000"),
          FechaCierre: new Date("2026-12-10T20:00:00.000Z"),
          UsuarioCierreId: 20n,
          MontoCierre: "1290",
          EfectivoEsperadoCierre: "1300",
          DiferenciaCierre: "-10",
          MotivoDiferencia: "Faltante",
          TipoCierre: "ORDINARIO",
          MotivoCierreExcepcional: null,
          ResumenFinancieroCierre: null,
          VersionResumenCierre: null,
          Usuario_Caja_UsuarioCierreIdToUsuario: usuario(20n),
        },
      ],
    });

    const { data } = await (await pedir()).json();

    expect(data.arqueosCerrados.arqueos).toHaveLength(1);
    expect(data.arqueosCerrados.arqueos[0]).toMatchObject({
      legacy: true,
      efectivoEsperado: 1300,
      montoContado: 1290,
      diferencia: -10,
    });
    expect(data.arqueosCerrados.total.cantidadLegacy).toBe(1);
    expect(data.flujosPeriodo.total.cantidadFormasPago).toBe(0);
  });

  it("fechas inválidas, rango invertido o demasiado largo: 400 sin tocar la base", async () => {
    for (const query of [
      "?desde=ayer",
      "?desde=2026-12-10&hasta=2026-12-01",
      "?desde=2024-01-01&hasta=2026-12-10",
      "?sucursalId=abc",
    ]) {
      expect((await pedir(query)).status).toBe(400);
    }
    expect(db.caja.findMany).not.toHaveBeenCalled();
    expect(resolverAutorizacionCaja).not.toHaveBeenCalled();
  });

  it("no toma locks ni escribe: sólo lecturas", async () => {
    await pedir();

    for (const [arg] of db.caja.findMany.mock.calls) expect(arg).toHaveProperty("where");
    expect(Object.keys(db.caja)).toEqual(["findMany"]);
    expect(Object.keys(db.formaPago)).toEqual(["findMany"]);
  });
});
