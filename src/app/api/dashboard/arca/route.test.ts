import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { handleError } from "@/lib/errors/handler";
import prisma from "@/DB/prisma";
import { contarPorEstado } from "@/lib/comprobantes/listado";
import { TIPOS_LISTADO } from "@/lib/validations/listadoComprobantes.schema";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/planes/features", () => ({ planIncluyeAFIP: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", () => ({
  resolverAutorizacionFiscal: vi.fn(),
}));
// La cuenta en sí se prueba en `src/lib/facturacion/estadoVisibleDb.test.ts`
vi.mock("@/lib/comprobantes/listado", async (original) => ({
  ...(await original<typeof import("@/lib/comprobantes/listado")>()),
  contarPorEstado: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    comprobante: { count: vi.fn() },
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

const CONTEOS = {
  Sí: 7,
  No: 2,
  Pendiente: 1,
  Procesando: 0,
  Rechazada: 1,
  "Por verificar": 3,
  Inconsistente: 0,
  "No aplica": 4,
};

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
    vi.mocked(contarPorEstado).mockResolvedValue(CONTEOS);
  });

  it("400 sin sucursal activa", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 8 } as any);
    expect((await pedir()).status).toBe(400);
  });

  it("activa: cuenta los de la sucursal sin límite de días y conserva pendientes y rechazadas", async () => {
    const { status, data } = await pedir();
    expect(status).toBe(200);
    expect(data).toMatchObject({
      estado: "activa",
      produccion: true,
      porEstado: CONTEOS,
      // compatibilidad: pendientes = "No" + "Pendiente"; rechazadas = "Rechazada"
      pendientes: 3,
      rechazadas: 1,
    });
    const [db, where, ctx] = vi.mocked(contarPorEstado).mock.calls[0];
    expect(db).toBe(prisma);
    // El mismo filtro del listado, sin fecha y solo de la sucursal activa
    expect(where).toEqual({
      TenantId: 1n,
      EstaEliminado: false,
      TipoComprobante: { in: TIPOS_LISTADO },
      AND: [{ SucursalId: { in: [4n] } }],
    });
    // La hora permite distinguir una solicitud abandonada ("Por verificar")
    expect(ctx).toEqual({ arcaActiva: true, ahora: expect.any(Date) });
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
    expect(contarPorEstado).not.toHaveBeenCalled();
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
    expect(contarPorEstado).not.toHaveBeenCalled();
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
    vi.mocked(contarPorEstado).mockResolvedValue(CONTEOS);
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
      expect(contarPorEstado).not.toHaveBeenCalled();
    });
  });

  it("la respuesta no trae la ventana de días", async () => {
    const { data } = await pedir();
    expect(Object.keys(data).sort()).toEqual(
      ["diasParaVencer", "estado", "pendientes", "porEstado", "produccion", "rechazadas"].sort(),
    );
  });
});
