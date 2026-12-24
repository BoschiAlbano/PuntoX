/** Listado, contadores y corrección sin registro de ARCA (SPEC-FISC-004 T3 y T5), con el `handleError` real. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { GET, PATCH } from "./route";
import { GET as RESUMEN } from "./resumen/route";

const db = vi.hoisted(() => ({
  sucursal: { findMany: vi.fn() },
  usuario: { findMany: vi.fn() },
  comprobante: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (original) => ({
  ...(await original<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/comprobantes/datosImpresion", async (original) => ({
  ...(await original<typeof import("@/lib/comprobantes/datosImpresion")>()),
  datosImpresionDeComprobanteONulo: vi.fn().mockResolvedValue(null),
}));

const sesion = { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false };
const get = (query = "") => new NextRequest(`http://localhost/api/comprobantes${query}`);
const patch = (body: unknown) =>
  new NextRequest("http://localhost/api/comprobantes", { method: "PATCH", body: JSON.stringify(body) });

const fila = (Id: bigint) => ({
  Id, Fecha: new Date("2026-12-10T15:00:00Z"), Numero: Number(Id), Total: "100.00", TipoComprobante: 2, SucursalId: 5n,
  Sucursal: { Nombre: "Central" }, Usuario: { Nombre: "caja1" }, FormaPago: [{ TipoPago: 1 }], FacturaElectronica: null,
  Comprobante_Factura: { Estado: 2, Persona_Cliente: { Persona: { Id: 3n, Nombre: "Juan", Apellido: "Perez" } } },
  Comprobante_CuentaCorriente: null, Comprobante_Presupuesto: null, Comprobante_Remito: null,
  Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null, Comprobante_NotaDebito: null,
  Comprobante_Devolucion_Comprobante_Devolucion_IdToComprobante: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(sesion as any);
  vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
    accesoSucursal: true, consultarComprobantes: true, gestionarComprobantes: true,
  } as any);
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  db.sucursal.findMany.mockResolvedValue([{ Id: 5n }]);
  db.comprobante.findMany.mockResolvedValue([fila(120n)]);
  db.comprobante.count.mockResolvedValue(45);
  db.usuario.findMany.mockResolvedValue([{ Id: 7n, Nombre: "caja1" }]);
  db.$transaction.mockImplementation(async (fn: any) => fn(db));
});

describe("GET /api/comprobantes (listado)", () => {
  it("pide comprobantes:get", async () => {
    await GET(get());
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
  });

  it("página 3: saltea las anteriores y cuenta con el mismo filtro", async () => {
    const res = await GET(get("?page=3&limit=20"));
    const body = await res.json();
    expect(res.status).toBe(200);
    const args = db.comprobante.findMany.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 40, take: 20, orderBy: [{ Fecha: "desc" }, { Id: "desc" }] });
    expect(args.where).toMatchObject({ TenantId: 1n, EstaEliminado: false, AND: [{ SucursalId: { in: [5n] } }] });
    expect(db.comprobante.count.mock.calls[0][0].where).toEqual(args.where);
    expect(body.pagination).toEqual({ total: 45, page: 3, limit: 20, totalPages: 3 });
    expect(body.data[0]).toMatchObject({ Id: 120, estadoVisible: "No", pago: "cobrado", total: 100 });
  });

  it("nunca pide XML, payloads ni certificados", async () => {
    await GET(get());
    expect(JSON.stringify(db.comprobante.findMany.mock.calls[0][0].select)).not.toMatch(/Xml|Payload|Certificad|Clave|CuitEmisor/i);
  });

  it("403 al filtrar por una sucursal sin acceso, sin consultar comprobantes", async () => {
    expect((await GET(get("?sucursalId=9"))).status).toBe(403);
    expect(db.comprobante.findMany).not.toHaveBeenCalled();
  });

  it("400 con un filtro inválido", async () => {
    expect((await GET(get("?estado=aprobada"))).status).toBe(400);
  });

  it("sin el permiso: 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    expect((await GET(get())).status).toBe(403);
  });
});

describe("GET /api/comprobantes?id= (permiso)", () => {
  const soloCon = (permiso: string) =>
    vi.mocked(getAuthContext).mockImplementation(async (o: any) => {
      if (o.permission !== permiso) throw new PermisoError(`Permiso denegado: ${o.permission}`, 403);
      return sesion as any;
    });

  it.each(["ventas:get", "comprobantes:get"])("alcanza con %s", async (permiso) => {
    soloCon(permiso);
    db.comprobante.findUnique.mockResolvedValue(null);
    expect((await GET(get("?id=1"))).status).toBe(404);
  });

  it("sin ninguno de los dos, 403", async () => {
    soloCon("stock:get");
    expect((await GET(get("?id=1"))).status).toBe(403);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  it("una sesión vencida no se reintenta con el otro permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));
    expect((await GET(get("?id=1"))).status).toBe(401);
    expect(getAuthContext).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/comprobantes/resumen", () => {
  it("un contador por estado y el total es su suma; ignora el filtro de estado", async () => {
    let n = 0;
    db.comprobante.count.mockImplementation(async () => ++n);
    const res = await RESUMEN(get("/resumen?estado=no&tipo=2"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(Object.keys(body.porEstado)).toHaveLength(8);
    expect(body.total).toBe(36);
    expect(body.usuarios).toEqual([{ id: 7, nombre: "caja1" }]);
    expect(db.usuario.findMany.mock.calls[0][0].where.Comprobante.some).toMatchObject({ TenantId: 1n });
    for (const [args] of db.comprobante.count.mock.calls) {
      expect(args.where.AND[0]).toMatchObject({
        TenantId: 1n,
        AND: [{ SucursalId: { in: [5n] } }, { TipoComprobante: 2 }],
      });
    }
  });

  it("pide comprobantes:get", async () => {
    await RESUMEN(get("/resumen"));
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
  });
});

describe("PATCH de una factura sin registro de ARCA", () => {
  const sinRegistro = (extra = {}) => ({
    Id: 55n, TenantId: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date("2026-12-01T15:00:00Z"), FacturaElectronica: null, ...extra,
  });

  it("corrige la fecha solo si sigue sin registro", async () => {
    db.comprobante.findUnique.mockResolvedValue(sinRegistro());
    db.comprobante.updateMany.mockResolvedValue({ count: 1 });
    expect((await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-24" }))).status).toBe(200);
    expect(db.comprobante.updateMany).toHaveBeenCalledWith({
      where: { Id: 55n, TenantId: 1n, FacturaElectronica: { is: null } },
      data: { Fecha: new Date("2026-12-24T15:00:00.000Z") },
    });
  });

  it("409 si entre medio se pidió la autorización", async () => {
    db.comprobante.findUnique.mockResolvedValue(sinRegistro());
    db.comprobante.updateMany.mockResolvedValue({ count: 0 });
    expect((await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-24" }))).status).toBe(409);
  });

  it.each([
    ["un presupuesto", { TipoComprobante: 4 }, true],
    ["un comercio sin ARCA", {}, false],
  ])("%s no se corrige (400)", async (_n, extra, arca) => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(arca);
    db.comprobante.findUnique.mockResolvedValue(sinRegistro(extra));
    expect((await PATCH(patch({ comprobanteId: 55, fecha: "2026-12-24" }))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
