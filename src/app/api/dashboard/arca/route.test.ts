import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import prisma from "@/DB/prisma";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/planes/features", () => ({ planIncluyeAFIP: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    comprobante: { findMany: vi.fn() },
  },
}));
// `handleError` real, pero sin el log de errores esperados (403)
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((error: any) =>
    new Response(JSON.stringify({ error: error?.message }), {
      status: error?.statusCode ?? 500,
    }),
  ),
}));

const DIA = 24 * 60 * 60 * 1000;
const configActiva = (venceEnDias = 200, produccion = true) => ({
  AfipHabilitado: true,
  AfipCertificado: "crt",
  AfipClavePrivada: "key",
  AfipEntornoProduccion: produccion,
  AfipCertificadoVence: new Date(Date.now() + venceEnDias * DIA),
});
const pedir = async () => {
  const res = await GET(new NextRequest("http://localhost:3000/api/dashboard/arca"));
  return { status: res.status, data: await res.json() };
};

/** Autorización fiscal del usuario sobre la sucursal activa. */
const autorizacion = (extra: Record<string, unknown> = {}) => ({
  accesoSucursal: true,
  esAdministrador: false,
  esSuperAdmin: false,
  permisos: ["facturacion:get"],
  ...extra,
});

/** Un comprobante de la ventana con la FE indicada (null = sin FE). */
const comp = (fe: Record<string, unknown> | null) => ({ FacturaElectronica: fe });
const feRechazada = { Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CAE: null, CbteNumero: null };
const feSintetica = { Estado: "RECHAZADO", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CAE: null, CbteNumero: 0 };
const fePendiente = { Estado: "PENDIENTE", EstadoTecnico: "PENDIENTE_PROCESAMIENTO", CAE: null, CbteNumero: null };
const feNoSolicitada = { Estado: "PENDIENTE", EstadoTecnico: "NO_SOLICITADA", CAE: null, CbteNumero: null };

const COMPROBANTES_DEMO = [
  comp(null), // No
  comp(feNoSolicitada), // No
  comp(fePendiente), // Pendiente
  comp(feRechazada), // Rechazada
];

describe("GET /api/dashboard/arca", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 4,
      usuarioId: 8,
    } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacion() as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva() as any,
    );
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue(COMPROBANTES_DEMO as any);
  });

  it("400 sin sucursal activa", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 8 } as any);
    expect((await pedir()).status).toBe(400);
  });

  it("activa: cuenta los de la sucursal en los últimos 5 días y conserva pendientes y rechazadas", async () => {
    const { status, data } = await pedir();
    expect(status).toBe(200);
    expect(data).toMatchObject({
      estado: "activa",
      produccion: true,
      // compatibilidad: pendientes = "No" + "Pendiente"; rechazadas = "Rechazada"
      pendientes: 3,
      rechazadas: 1,
      dias: 5,
    });
    const where = (vi.mocked(prisma.comprobante.findMany).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({
      TenantId: 1n,
      SucursalId: 4n,
      EstaEliminado: false,
      TipoComprobante: { in: [1, 2, 3, 6, 10] },
    });
    // Desde el inicio del día (hora Argentina) de hace 5 días
    const desde: Date = where.Fecha.gte;
    const dias = (Date.now() - desde.getTime()) / DIA;
    expect(dias).toBeGreaterThan(5);
    expect(dias).toBeLessThanOrEqual(6);
  });

  it("trae de la FE solo lo necesario para el estado visible", async () => {
    await pedir();
    const arg = vi.mocked(prisma.comprobante.findMany).mock.calls[0][0] as any;
    expect(arg.select).toEqual({
      FacturaElectronica: {
        select: { Estado: true, EstadoTecnico: true, CAE: true, CbteNumero: true },
      },
    });
  });

  it("certificado por vencer: avisa los días y sigue contando", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva(12, false) as any,
    );
    const { data } = await pedir();
    expect(data).toMatchObject({
      estado: "vence-pronto",
      diasParaVencer: 12,
      produccion: false,
      pendientes: 3,
    });
  });

  it("certificado vencido: sin conteos", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(
      configActiva(-1) as any,
    );
    const { data } = await pedir();
    expect(data).toMatchObject({
      estado: "vencida",
      pendientes: null,
      rechazadas: null,
      porEstado: null,
    });
    expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
  });

  it("sin certificado cargado: no habilitada", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      ...configActiva(),
      AfipClavePrivada: null,
    } as any);
    expect((await pedir()).data).toMatchObject({
      estado: "no-habilitada",
      pendientes: null,
    });
  });

  it("plan sin ARCA: sin-plan aunque esté configurada", async () => {
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);
    expect((await pedir()).data.estado).toBe("sin-plan");
    expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-FISC-003 T10 — permiso y conteos por estado visible
// ---------------------------------------------------------------------------
describe("GET /api/dashboard/arca — permisos y estados visibles (FISC-003 T10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      sucursalId: 4,
      usuarioId: 8,
    } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacion() as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(configActiva() as any);
    vi.mocked(prisma.comprobante.findMany).mockResolvedValue(COMPROBANTES_DEMO as any);
  });

  afterEach(() => {
    vi.mocked(handleError).mockClear();
  });

  describe("permiso", () => {
    it("relee permisos y acceso de la base para la sucursal activa del usuario (getAuthContext sin permiso fijo)", async () => {
      await pedir();

      expect(getAuthContext).toHaveBeenCalledTimes(1);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).not.toHaveProperty("permission");
      expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
        tenantId: 1,
        usuarioId: 8,
        sucursalId: 4,
      });
    });

    it.each([
      ["facturacion:get", ["facturacion:get"]],
      ["comprobantes:get", ["comprobantes:get"]],
      ["ambos", ["facturacion:get", "comprobantes:get"]],
    ])("con %s: 200", async (_nombre, permisos) => {
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacion({ permisos }) as any);
      expect((await pedir()).status).toBe(200);
    });

    it("ADMINISTRADOR y SUPERADMIN: 200 sin ninguna clave", async () => {
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(
        autorizacion({ permisos: [], esAdministrador: true }) as any,
      );
      expect((await pedir()).status).toBe(200);

      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(
        autorizacion({ permisos: [], esSuperAdmin: true }) as any,
      );
      expect((await pedir()).status).toBe(200);
    });

    it.each([
      ["sin ninguno de los dos permisos (ventas:get no alcanza)", { permisos: ["ventas:get", "facturacion:set", "comprobantes:set"] }],
      ["sin permisos", { permisos: [] }],
      ["con el permiso pero sin acceso a la sucursal activa", { permisos: ["facturacion:get"], accesoSucursal: false }],
      ["un ADMINISTRADOR sin acceso a la sucursal (de otro comercio)", { permisos: [], esAdministrador: true, accesoSucursal: false }],
    ])("%s: 403 y no consulta nada más", async (_nombre, extra) => {
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacion(extra) as any);

      const { status } = await pedir();

      expect(status).toBe(403);
      expect(planIncluyeAFIP).not.toHaveBeenCalled();
      expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
      expect(prisma.comprobante.findMany).not.toHaveBeenCalled();
    });
  });

  describe("conteos por estado visible", () => {
    it("devuelve los 8 estados visibles, en 0 cuando no hay ninguno", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([] as any);

      const { data } = await pedir();

      expect(data.porEstado).toEqual({
        Sí: 0,
        No: 0,
        Pendiente: 0,
        Procesando: 0,
        Rechazada: 0,
        "Por verificar": 0,
        Inconsistente: 0,
        "No aplica": 0,
      });
      expect(data).toMatchObject({ pendientes: 0, rechazadas: 0 });
    });

    it("cuenta cada subestado en su estado visible", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([
        comp({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "761", CbteNumero: 1 }),
        comp({ Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "762", CbteNumero: 2 }),
        comp(null),
        comp(feNoSolicitada),
        comp({ Estado: "PENDIENTE", EstadoTecnico: "ERROR_PREVALIDACION", CAE: null, CbteNumero: null }),
        comp(fePendiente),
        comp({ Estado: "PENDIENTE", EstadoTecnico: "SOLICITANDO", CAE: null, CbteNumero: 5 }),
        comp(feRechazada),
        comp({ Estado: "PENDIENTE", EstadoTecnico: "RESULTADO_INCIERTO", CAE: null, CbteNumero: 6 }),
        comp({ Estado: "PENDIENTE", EstadoTecnico: "INCONSISTENTE", CAE: null, CbteNumero: 7 }),
        comp({ Estado: "PENDIENTE", EstadoTecnico: "NO_FISCAL", CAE: null, CbteNumero: null }),
      ] as any);

      const { data } = await pedir();

      expect(data.porEstado).toEqual({
        Sí: 2,
        No: 3,
        Pendiente: 1,
        Procesando: 1,
        Rechazada: 1,
        "Por verificar": 1,
        Inconsistente: 1,
        "No aplica": 1,
      });
    });

    it("los rechazos sintéticos históricos NO cuentan como rechazadas: son 'No'", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([
        comp(feSintetica),
        comp(feSintetica),
        comp(feRechazada),
      ] as any);

      const { data } = await pedir();

      expect(data.rechazadas).toBe(1);
      expect(data.porEstado.Rechazada).toBe(1);
      expect(data.porEstado.No).toBe(2);
    });

    it("un histórico PENDIENTE con número es 'Por verificar', no 'pendiente' (nunca se asume que no se envió)", async () => {
      vi.mocked(prisma.comprobante.findMany).mockResolvedValue([
        comp({ Estado: "PENDIENTE", EstadoTecnico: "HISTORICO_SIN_EVIDENCIA", CAE: null, CbteNumero: 8 }),
      ] as any);

      const { data } = await pedir();

      expect(data.porEstado["Por verificar"]).toBe(1);
      expect(data.pendientes).toBe(0);
    });

    it("conserva los campos de siempre además de porEstado", async () => {
      const { data } = await pedir();

      expect(Object.keys(data).sort()).toEqual(
        ["dias", "diasParaVencer", "estado", "pendientes", "porEstado", "produccion", "rechazadas"].sort(),
      );
    });
  });
});
