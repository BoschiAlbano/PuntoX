/**
 * Tests para la API de cajas (GET): listado/historial con alcance por sucursal
 * (SPEC-CAJA-001 T14). Mocks de sesión y Prisma; `handleError` real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { consultarSesionCaja } from "@/lib/caja/sesionCaja";
import { calcularGananciaVentasCajas } from "@/lib/caja/ganancias";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/lib/caja/sesionCaja", () => ({
  consultarSesionCaja: vi.fn(),
}));
vi.mock("@/lib/caja/ganancias", () => ({
  calcularGananciaVentasCajas: vi.fn(
    async (ids: bigint[]) => new Map(ids.map((id) => [id, 0])),
  ),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    caja: { count: vi.fn(), findMany: vi.fn() },
    sucursal: { findFirst: vi.fn() },
    usuarioSucursal: { findMany: vi.fn() },
  },
}));

type Autorizacion = {
  usuarioActivo: boolean;
  esAdministrador: boolean;
  esSuperAdmin: boolean;
  permisos: string[];
};

const autorizar = (a: Partial<Autorizacion> = {}) =>
  vi.mocked(consultarSesionCaja).mockResolvedValue({
    autorizacion: {
      usuarioActivo: true,
      esAdministrador: false,
      esSuperAdmin: false,
      permisos: [],
      ...a,
    },
  } as any);

const sesion = (extra: Record<string, unknown> = {}) =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 10,
    user: { id: "user-123" } as any,
    sucursalId: 0,
    isSuperAdmin: false,
    isAdministrador: false,
    permissions: [],
    ...extra,
  } as any);

const pedir = (query = "") =>
  GET(new NextRequest(`http://localhost:3000/api/cajas${query}`));

/** `where` con el que se consultó `caja.findMany`. */
const whereConsultado = () =>
  (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;

describe("GET /api/cajas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([]);
    sesion();
    autorizar({ permisos: ["caja:get"] });
  });

  it("retorna 403 si no hay sesión con permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pedir();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBeDefined();
  });

  it("retorna 200 con data y pagination estándar", async () => {
    vi.mocked(prisma.caja.count).mockResolvedValue(25);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);

    const res = await pedir("?sucursalId=3&page=2&limit=10");
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.data).toEqual([]);
    expect(data.pagination).toMatchObject({ total: 25, page: 2, limit: 10, totalPages: 3 });
    expect(data.meta).toBeUndefined();
  });

  describe("permisos", () => {
    it("403 sin caja:get ni supervisión (caja:set no alcanza para consultar)", async () => {
      autorizar({ permisos: ["caja:page", "caja:set"] });
      const res = await pedir("?sucursalId=3");
      expect(res.status).toBe(403);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("403 con solo caja_supervision:page o solo caja_supervision:set", async () => {
      autorizar({ permisos: ["caja_supervision:page", "caja_supervision:set"] });
      const res = await pedir();
      expect(res.status).toBe(403);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("usuario bloqueado o inexistente en la base: 403", async () => {
      autorizar({ usuarioActivo: false, permisos: ["caja:get"] });
      const res = await pedir();
      expect(res.status).toBe(403);
    });

    it("supervisión de consulta (page+get) alcanza aunque no tenga caja:get", async () => {
      autorizar({ permisos: ["caja_supervision:page", "caja_supervision:get"] });
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);
      const res = await pedir("?sucursalId=3");
      expect(res.status).toBe(200);
    });

    it("los permisos salen de la base (consultarSesionCaja), no del contexto de sesión", async () => {
      sesion({ permissions: ["caja:get"] }); // JWT dice que sí...
      autorizar({ permisos: [] }); // ...la base dice que no
      const res = await pedir();
      expect(res.status).toBe(403);
      expect(consultarSesionCaja).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ tenantId: 1n, usuarioId: 10 }),
      );
    });
  });

  describe("alcance por sucursal", () => {
    it("filtra siempre por el comercio de la sesión", async () => {
      sesion({ tenantId: 7 });
      autorizar({ esAdministrador: true });
      await pedir();
      expect(whereConsultado()).toMatchObject({ TenantId: 7n, EstaEliminado: false });
    });

    it("sin sucursalId, un empleado ve solo las sucursales que tiene asignadas", async () => {
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([
        { SucursalId: 3n },
        { SucursalId: 5n },
      ] as any);

      const res = await pedir();

      expect(res.status).toBe(200);
      expect(whereConsultado().SucursalId).toEqual({ in: [3n, 5n] });
      expect(vi.mocked(prisma.usuarioSucursal.findMany).mock.calls[0][0]).toMatchObject({
        where: { UsuarioId: 10n, TenantId: 1n },
      });
    });

    it("un empleado sin sucursales asignadas no ve ninguna caja (nunca todo el comercio)", async () => {
      await pedir();
      expect(whereConsultado().SucursalId).toEqual({ in: [] });
    });

    it("con sucursalId asignada filtra por esa sucursal", async () => {
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);
      await pedir("?sucursalId=3");
      expect(whereConsultado().SucursalId).toBe(3n);
    });

    it("con sucursalId NO asignada responde 403 sin consultar cajas", async () => {
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);
      const res = await pedir("?sucursalId=9");
      expect(res.status).toBe(403);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("un supervisor (page+get) sin ADMINISTRADOR también queda limitado a sus sucursales", async () => {
      autorizar({ permisos: ["caja_supervision:page", "caja_supervision:get"] });
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 4n }] as any);
      await pedir();
      expect(whereConsultado().SucursalId).toEqual({ in: [4n] });
    });

    it("ADMINISTRADOR ve todas las sucursales del comercio (sin filtro de sucursal ni asignaciones)", async () => {
      autorizar({ esAdministrador: true, permisos: [] });
      const res = await pedir();
      expect(res.status).toBe(200);
      expect(whereConsultado()).not.toHaveProperty("SucursalId");
      expect(prisma.usuarioSucursal.findMany).not.toHaveBeenCalled();
    });

    it("SUPERADMIN tiene el mismo alcance que ADMINISTRADOR, dentro del comercio de su sesión", async () => {
      autorizar({ esSuperAdmin: true, permisos: [] });
      const res = await pedir();
      expect(res.status).toBe(200);
      expect(whereConsultado()).toMatchObject({ TenantId: 1n });
      expect(whereConsultado()).not.toHaveProperty("SucursalId");
    });

    it("ADMINISTRADOR pidiendo una sucursal de otro comercio: 404", async () => {
      autorizar({ esAdministrador: true });
      vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);

      const res = await pedir("?sucursalId=99");

      expect(res.status).toBe(404);
      expect(vi.mocked(prisma.sucursal.findFirst).mock.calls[0][0]).toMatchObject({
        where: { Id: 99n, TenantId: 1n },
      });
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("ADMINISTRADOR pidiendo una sucursal propia filtra por ella", async () => {
      autorizar({ esAdministrador: true });
      await pedir("?sucursalId=3");
      expect(whereConsultado().SucursalId).toBe(3n);
    });

    it("sucursalId inválido: 400", async () => {
      const res = await pedir("?sucursalId=abc");
      expect(res.status).toBe(400);
    });
  });

  describe("filtros de fecha (hora Argentina)", () => {
    beforeEach(() => autorizar({ esAdministrador: true }));

    it("fechaHasta YYYY-MM-DD incluye todo el día argentino: límite superior EXCLUSIVO al día siguiente 00:00 AR", async () => {
      await pedir("?fechaHasta=2026-10-22");
      const filtro = whereConsultado().FechaApertura;
      expect(filtro.lt).toEqual(new Date("2026-10-23T00:00:00.000-03:00"));
      expect(filtro).not.toHaveProperty("lte");
      // 23:59 de Argentina del 22 (02:59 UTC del 23) entra; 00:00 AR del 23 no.
      const ultimoMinuto = new Date("2026-10-22T23:59:00.000-03:00");
      expect(ultimoMinuto < filtro.lt).toBe(true);
      expect(new Date("2026-10-23T00:00:00.000-03:00") < filtro.lt).toBe(false);
    });

    it("el límite no es medianoche UTC (cortaba a las 21 h de Argentina)", async () => {
      await pedir("?fechaHasta=2026-10-22");
      const { lt } = whereConsultado().FechaApertura;
      expect(lt.getTime()).not.toBe(new Date("2026-10-22T00:00:00.000Z").getTime());
      expect(new Date("2026-10-22T22:00:00.000-03:00") < lt).toBe(true);
    });

    it("fechaDesde YYYY-MM-DD es el comienzo del día argentino", async () => {
      await pedir("?fechaDesde=2026-10-22&fechaHasta=2026-10-22");
      const filtro = whereConsultado().FechaApertura;
      expect(filtro.gte).toEqual(new Date("2026-10-22T00:00:00.000-03:00"));
      expect(filtro.lt).toEqual(new Date("2026-10-23T00:00:00.000-03:00"));
    });

    it("un día de fin de mes y de año cierra bien (31/12 → 1/1)", async () => {
      await pedir("?fechaHasta=2026-12-31");
      expect(whereConsultado().FechaApertura.lt).toEqual(new Date("2027-01-01T00:00:00.000-03:00"));
    });

    it("una fecha-hora completa se respeta tal cual (inclusive)", async () => {
      await pedir("?fechaHasta=2026-10-22T12:30:00.000Z");
      const filtro = whereConsultado().FechaApertura;
      expect(filtro.lte).toEqual(new Date("2026-10-22T12:30:00.000Z"));
      expect(filtro).not.toHaveProperty("lt");
    });

    it("una fecha inválida es 400", async () => {
      const res = await pedir("?fechaHasta=2026-13-45");
      expect(res.status).toBe(400);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });
  });

  describe("estado y datos devueltos", () => {
    beforeEach(() => autorizar({ esAdministrador: true }));

    it("estado=abierta filtra FechaCierre nula; estado=cerrada la excluye", async () => {
      await pedir("?estado=abierta");
      expect(whereConsultado().FechaCierre).toBeNull();
      vi.mocked(prisma.caja.findMany).mockClear();
      await pedir("?estado=cerrada");
      expect(whereConsultado().FechaCierre).toEqual({ not: null });
    });

    it("sigue devolviendo Ganancia (legacy) junto con GananciaVentas", async () => {
      const decimal = (n: number) => n as any;
      vi.mocked(prisma.caja.count).mockResolvedValue(1);
      vi.mocked(prisma.caja.findMany).mockResolvedValue([
        {
          Id: 4n,
          TenantId: 1n,
          SucursalId: 3n,
          UsuarioAperturaId: 10n,
          UsuarioCierreId: null,
          MontoInicial: decimal(100),
          MontoCierre: null,
          TotalEntradaEfectivo: decimal(0),
          TotalSalidaEfectivo: decimal(0),
          TotalEntradaTarjeta: decimal(0),
          TotalSalidaTarjeta: decimal(0),
          TotalEntradaCheque: decimal(0),
          TotalSalidaCheque: decimal(0),
          TotalEntradaCtaCte: decimal(0),
          TotalSalidaCtaCte: decimal(0),
          TotalEntradaTransf: decimal(0),
          TotalSalidaTransf: decimal(0),
          Ganancia: decimal(0),
          Usuario_Caja_UsuarioAperturaIdToUsuario: null,
          Usuario_Caja_UsuarioCierreIdToUsuario: null,
        },
      ] as any);

      const res = await pedir();
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.data[0]).toMatchObject({ Id: 4, SucursalId: 3, Ganancia: 0, GananciaVentas: 0 });
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-002 T09 — filtros del historial y ganancia agrupada. Antes eran los
// tests de caracterización de T01 ("cambia en CAJA-002 (T09)").
// ---------------------------------------------------------------------------
describe("Historial CAJA-002 T09", () => {
  const cajaDeLista = (id: bigint) => ({
    Id: id,
    TenantId: 1n,
    SucursalId: 3n,
    UsuarioAperturaId: 10n,
    UsuarioCierreId: null,
    MontoInicial: 100,
    MontoCierre: null,
    TotalEntradaEfectivo: 0,
    TotalSalidaEfectivo: 0,
    TotalEntradaTarjeta: 0,
    TotalSalidaTarjeta: 0,
    TotalEntradaCheque: 0,
    TotalSalidaCheque: 0,
    TotalEntradaCtaCte: 0,
    TotalSalidaCtaCte: 0,
    TotalEntradaTransf: 0,
    TotalSalidaTransf: 0,
    Ganancia: 0,
    Usuario_Caja_UsuarioAperturaIdToUsuario: null,
    Usuario_Caja_UsuarioCierreIdToUsuario: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([]);
    sesion();
    autorizar({ esAdministrador: true });
  });

  describe("ganancia sin N+1", () => {
    it("10 filas → UNA sola llamada agrupada con los Id de la página", async () => {
      const ids = Array.from({ length: 10 }, (_, i) => BigInt(i + 1));
      vi.mocked(prisma.caja.count).mockResolvedValue(44);
      vi.mocked(prisma.caja.findMany).mockResolvedValue(ids.map(cajaDeLista) as any);

      const res = await pedir("?limit=10");
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.data).toHaveLength(10);
      expect(calcularGananciaVentasCajas).toHaveBeenCalledTimes(1);
      expect(vi.mocked(calcularGananciaVentasCajas).mock.calls[0][0]).toEqual(ids);
    });

    it("cada fila lleva la GananciaVentas de su caja (y 0 si el mapa no la trae)", async () => {
      vi.mocked(prisma.caja.findMany).mockResolvedValue([cajaDeLista(1n), cajaDeLista(2n)] as any);
      vi.mocked(calcularGananciaVentasCajas).mockResolvedValueOnce(new Map([[1n, 125.5]]));

      const data = await (await pedir()).json();

      expect(data.data.map((c: any) => c.GananciaVentas)).toEqual([125.5, 0]);
    });

    it("sin filas se pide la ganancia de una lista vacía; la lista y el conteo salen de dos consultas con el mismo where, paginadas", async () => {
      await pedir("?page=3&limit=10");

      expect(vi.mocked(calcularGananciaVentasCajas).mock.calls[0][0]).toEqual([]);
      expect(prisma.caja.count).toHaveBeenCalledTimes(1);
      expect(prisma.caja.findMany).toHaveBeenCalledTimes(1);
      const args = vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any;
      expect(args).toMatchObject({ skip: 20, take: 10, orderBy: { FechaApertura: "desc" } });
      expect(vi.mocked(prisma.caja.count).mock.calls[0][0]).toEqual({ where: args.where });
    });
  });

  describe("filtros nuevos", () => {
    it("sin filtros el where es sólo comercio y no eliminadas (administrador)", async () => {
      await pedir();
      expect(Object.keys(whereConsultado()).sort()).toEqual(["EstaEliminado", "TenantId"]);
    });

    it("responsableId, usuarioCierreId, modalidad y tipoCierre entran al where junto al comercio", async () => {
      const res = await pedir(
        "?responsableId=7&modalidad=POR_USUARIO&tipoCierre=EXCEPCIONAL&usuarioCierreId=9",
      );

      expect(res.status).toBe(200);
      expect(whereConsultado()).toMatchObject({
        TenantId: 1n,
        EstaEliminado: false,
        UsuarioAperturaId: 7n,
        UsuarioCierreId: 9n,
        ModalidadCaja: "POR_USUARIO",
        TipoCierre: "EXCEPCIONAL",
      });
      // El conteo usa el mismo where que la lista.
      expect(vi.mocked(prisma.caja.count).mock.calls[0][0]).toEqual({ where: whereConsultado() });
    });

    it("los enums se aceptan en minúscula y se normalizan", async () => {
      await pedir("?modalidad=compartida&tipoCierre=ordinario");
      expect(whereConsultado()).toMatchObject({
        ModalidadCaja: "COMPARTIDA",
        TipoCierre: "ORDINARIO",
      });
    });

    it("los filtros vacíos se ignoran", async () => {
      const res = await pedir("?responsableId=&modalidad=&tipoCierre=&usuarioCierreId=&estado=");
      expect(res.status).toBe(200);
      expect(Object.keys(whereConsultado()).sort()).toEqual(["EstaEliminado", "TenantId"]);
    });

    it.each([
      "responsableId=abc",
      "responsableId=0",
      "responsableId=-3",
      "responsableId=1.5",
      "usuarioCierreId=x",
      "usuarioCierreId=0",
      "modalidad=OTRA",
      "tipoCierre=AUTOMATICO",
    ])("valor inválido (%s): 400 sin consultar cajas", async (query) => {
      const res = await pedir(`?${query}`);
      expect(res.status).toBe(400);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
      expect(prisma.caja.count).not.toHaveBeenCalled();
    });

    it("los filtros no amplían el alcance: un empleado con responsableId sigue limitado a sus sucursales", async () => {
      autorizar({ permisos: ["caja:get"] });
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);

      await pedir("?responsableId=7&usuarioCierreId=9&modalidad=POR_USUARIO");

      expect(whereConsultado()).toMatchObject({
        TenantId: 1n,
        SucursalId: { in: [3n] },
        UsuarioAperturaId: 7n,
        UsuarioCierreId: 9n,
      });
    });

    it("con filtros, una sucursal no asignada sigue dando 403 sin consultar cajas", async () => {
      autorizar({ permisos: ["caja:get"] });
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);

      const res = await pedir("?sucursalId=9&responsableId=7&modalidad=POR_USUARIO");

      expect(res.status).toBe(403);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("con filtros, un administrador pidiendo una sucursal de otro comercio sigue dando 404", async () => {
      vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
      const res = await pedir("?sucursalId=99&tipoCierre=EXCEPCIONAL");
      expect(res.status).toBe(404);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });

    it("pagination se mantiene con filtros", async () => {
      vi.mocked(prisma.caja.count).mockResolvedValue(25);
      const data = await (await pedir("?modalidad=POR_USUARIO&page=2&limit=10")).json();
      expect(data.pagination).toMatchObject({ total: 25, page: 2, limit: 10, totalPages: 3 });
    });
  });

  describe("cajas POR_USUARIO ajenas (sin supervisión)", () => {
    const restriccion = {
      OR: [{ ModalidadCaja: { not: "POR_USUARIO" } }, { UsuarioAperturaId: 10n }],
    };

    beforeEach(() => {
      vi.mocked(prisma.usuarioSucursal.findMany).mockResolvedValue([{ SucursalId: 3n }] as any);
    });

    it("cajero con sólo caja:get: las POR_USUARIO se listan únicamente si son suyas; las demás modalidades siguen visibles", async () => {
      autorizar({ permisos: ["caja:get"] });
      await pedir("?sucursalId=3");
      expect(whereConsultado().AND).toEqual([restriccion]);
      // El conteo usa el mismo where: paginación coherente.
      expect(vi.mocked(prisma.caja.count).mock.calls[0][0]).toEqual({ where: whereConsultado() });
    });

    it("responsableId de otro usuario no saltea la restricción (se combinan con AND)", async () => {
      autorizar({ permisos: ["caja:get"] });
      await pedir("?sucursalId=3&responsableId=7&modalidad=POR_USUARIO");
      expect(whereConsultado()).toMatchObject({ UsuarioAperturaId: 7n, ModalidadCaja: "POR_USUARIO" });
      expect(whereConsultado().AND).toEqual([restriccion]);
    });

    it("supervisión de consulta (page+get) no tiene la restricción", async () => {
      autorizar({ permisos: ["caja_supervision:page", "caja_supervision:get"] });
      await pedir("?sucursalId=3");
      expect(whereConsultado()).not.toHaveProperty("AND");
    });

    it("supervisión sólo con caja:get de supervisión sin page, más caja:get: sigue restringido", async () => {
      autorizar({ permisos: ["caja:get", "caja_supervision:get"] });
      await pedir("?sucursalId=3");
      expect(whereConsultado().AND).toEqual([restriccion]);
    });

    it("ADMINISTRADOR y SUPERADMIN ven todo: sin restricción", async () => {
      autorizar({ esAdministrador: true });
      await pedir();
      expect(whereConsultado()).not.toHaveProperty("AND");
      vi.mocked(prisma.caja.findMany).mockClear();
      autorizar({ esSuperAdmin: true });
      await pedir();
      expect(whereConsultado()).not.toHaveProperty("AND");
    });
  });

  describe("estado", () => {
    it.each([
      ["abierta", null],
      ["ABIERTA", null],
    ])("estado=%s filtra FechaCierre nula", async (valor, esperado) => {
      await pedir(`?estado=${valor}`);
      expect(whereConsultado().FechaCierre).toBe(esperado);
    });

    it.each(["cerrada", "CERRADA"])("estado=%s excluye FechaCierre nula", async (valor) => {
      await pedir(`?estado=${valor}`);
      expect(whereConsultado().FechaCierre).toEqual({ not: null });
    });

    it.each(["todas", "TODAS"])("estado=%s no filtra por cierre", async (valor) => {
      const res = await pedir(`?estado=${valor}`);
      expect(res.status).toBe(200);
      expect(whereConsultado()).not.toHaveProperty("FechaCierre");
    });

    it("un estado desconocido es 400 (antes se ignoraba)", async () => {
      const res = await pedir("?estado=cualquiera");
      expect(res.status).toBe(400);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });
  });
});
