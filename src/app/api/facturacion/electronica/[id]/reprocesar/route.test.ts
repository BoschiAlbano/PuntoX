/**
 * Tests de POST /api/facturacion/electronica/[id]/reprocesar (SPEC-FISC-003 T08).
 *
 * Cubre: permiso `comprobantes:set`, acceso a la sucursal DEL comprobante (403 sin llamar
 * al servicio), el gating de plan, la sucursal del reproceso (SPEC-COR-001 A5 / D8), el flujo
 * nuevo (`tipoAccion`/`procesoOrigen`), la idempotencia y el bloque fiscal uniforme.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { planIncluyeAFIP } from "@/lib/planes/features";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { ultimasFechasDeSerie } from "@/lib/facturacion/avisoFechaArca.db";
import prisma from "@/DB/prisma";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/planes/features", () => ({
  planIncluyeAFIP: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/lib/facturacion/avisoFechaArca.db", () => ({ ultimasFechasDeSerie: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    comprobante: { findUnique: vi.fn() },
  },
}));

const db = prisma as any;

function crearReq() {
  return new NextRequest(
    "http://localhost:3000/api/facturacion/electronica/1/reprocesar",
    { method: "POST" },
  );
}

const ctx = { params: Promise.resolve({ id: "1" }) };

const sesion = {
  tenantId: 1,
  usuarioId: 7,
  sucursalId: 0,
  isAdministrador: false,
  isSuperAdmin: false,
};

const autorizacionOk = {
  gestionarComprobantes: true,
  consultarComprobantes: true,
  verificarArca: true,
  resolverInconsistencias: false,
};

describe("POST /api/facturacion/electronica/[id]/reprocesar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue(autorizacionOk as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(ultimasFechasDeSerie).mockResolvedValue(new Map());
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  });

  it("pide comprobantes:set (no ventas:set)", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
    vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

    await POST(crearReq(), ctx);

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "comprobantes:set",
    });
  });

  it("id inválido: 400 sin tocar nada", async () => {
    const res = await POST(crearReq(), { params: Promise.resolve({ id: "abc" }) });

    expect(res.status).toBe(400);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("comprobante inexistente o de otro comercio: 404 (se busca por Id y comercio)", async () => {
    db.comprobante.findUnique.mockResolvedValue(null);

    const res = await POST(crearReq(), ctx);

    expect(res.status).toBe(404);
    expect(db.comprobante.findUnique.mock.calls[0][0].where).toEqual({ Id: 1n, TenantId: 1n });
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("retorna 403 cuando el plan no incluye Facturación Electrónica", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);

    const res = await POST(crearReq(), ctx);
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error).toContain("no incluye Facturación Electrónica");
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  it("sin la facturación habilitada o sin certificados: 400", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await POST(crearReq(), ctx);

    expect(res.status).toBe(400);
    expect(autorizarComprobante).not.toHaveBeenCalled();
  });

  describe("permisos y sucursal del comprobante (escenario de pérdida de permisos)", () => {
    it("releé la autorización con la sucursal DEL comprobante (no la del header)", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, sucursalId: 9 } as any);
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

      await POST(crearReq(), ctx);

      expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
        tenantId: 1,
        usuarioId: 7,
        sucursalId: 5n,
      });
    });

    it("sin comprobantes:set vigente o sin acceso a la sucursal: 403 y el servicio NO se llama", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({
        ...autorizacionOk,
        gestionarComprobantes: false,
      } as any);

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(403);
      expect(autorizarComprobante).not.toHaveBeenCalled();
      expect(planIncluyeAFIP).not.toHaveBeenCalled();
    });

    it("comprobante sin sucursal: un usuario común recibe 403 sin llamar al servicio", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, sucursalId: 9 } as any);
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(403);
      expect(resolverAutorizacionFiscal).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it.each([
      ["ADMINISTRADOR", { isAdministrador: true }],
      ["SUPERADMIN", { isSuperAdmin: true }],
    ])("comprobante sin sucursal: %s lo reprocesa con la sucursal del header", async (_n, rol) => {
      vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, ...rol, sucursalId: 9 } as any);
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(200);
      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 9n, expect.anything());
    });

    it("sin permiso en la sesión (getAuthContext rechaza): 403 y no lee nada", async () => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(403);
      expect(db.comprobante.findUnique).not.toHaveBeenCalled();
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });
  });

  describe("A5 / D8: sucursal del reproceso", () => {
    it("usa la sucursal del comprobante aunque venga otra en el header", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, sucursalId: 9 } as any);
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(200);
      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 5n, expect.anything());
    });

    it.each([0, undefined])(
      "sin sucursal en el comprobante y header %s: 400 sin llamar a autorizarComprobante",
      async (header) => {
        vi.mocked(getAuthContext).mockResolvedValue({
          ...sesion,
          isAdministrador: true,
          sucursalId: header,
        } as any);
        db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });

        const res = await POST(crearReq(), ctx);
        const data = await res.json();

        expect(res.status).toBe(400);
        expect(data.error).toBe("No se pudo determinar la sucursal");
        expect(autorizarComprobante).not.toHaveBeenCalled();
      },
    );
  });

  describe("flujo fiscal nuevo", () => {
    it("sin factura electrónica previa: SOLICITUD_INICIAL con origen REPROCESO y el usuario", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

      await POST(crearReq(), ctx);

      expect(autorizarComprobante).toHaveBeenCalledWith(1n, 1n, 5n, {
        tipoAccion: "SOLICITUD_INICIAL",
        procesoOrigen: "REPROCESO",
        usuarioId: 7n,
      });
    });

    it("con factura electrónica previa: REPROCESO", async () => {
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n,
        SucursalId: 5n,
        FacturaElectronica: { Id: 10n, Estado: "PENDIENTE", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO" },
      });
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1" } as any);

      await POST(crearReq(), ctx);

      expect(vi.mocked(autorizarComprobante).mock.calls[0][3]).toMatchObject({
        tipoAccion: "REPROCESO",
        procesoOrigen: "REPROCESO",
      });
    });

    it("ya autorizado: respuesta idempotente 200 (no 400) con estado Sí y sin pedir otro número", async () => {
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n,
        SucursalId: 5n,
        FacturaElectronica: { Id: 10n, Estado: "AUTORIZADO", EstadoTecnico: "AUTORIZADO", CAE: "7" },
      });
      // El servicio es el que decide (idempotente): devuelve el CAE ya guardado
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "7",
        cbteNumero: 12,
        estadoVisible: "Sí",
        intentoId: 3n,
      } as any);

      const res = await POST(crearReq(), ctx);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.fiscal).toMatchObject({ estadoVisible: "Sí", cae: "7", cbteNumero: 12, intentoId: 3 });
      expect(data.arcaStatus).toBe("AUTORIZADO");
      expect(data.cae).toBe("7");
    });

    it("autorizado ahora: 200 con message, result y bloque fiscal", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: true,
        cae: "1",
        estadoVisible: "Sí",
        facturaElectronicaId: 40n,
      } as any);

      const res = await POST(crearReq(), ctx);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.message).toBe("Comprobante autorizado correctamente");
      expect(data.result).toMatchObject({ success: true, cae: "1", facturaElectronicaId: 40 });
      expect(data.fiscal.estadoVisible).toBe("Sí");
    });

    it("rechazo confirmado de ARCA: 400 'Rechazado por AFIP' con detalles y bloque fiscal", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        estadoVisible: "Rechazada",
        errores: "10016: CUIT inválido",
        observaciones: "Obs",
      } as any);

      const res = await POST(crearReq(), ctx);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toBe("Rechazado por AFIP");
      expect(data.details).toBe("10016: CUIT inválido");
      expect(data.fiscal.estadoVisible).toBe("Rechazada");
      expect(data.arcaStatus).toBe("RECHAZADO");
    });

    it("corte de red: NO se informa como rechazo; queda Por verificar (409) con arcaStatus PENDIENTE", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        estadoVisible: "Por verificar",
        errores: "Error de conexión con ARCA/AFIP: ETIMEDOUT.",
        facturaElectronicaId: 40n,
        intentoId: 9n,
      } as any);

      const res = await POST(crearReq(), ctx);
      const data = await res.json();

      expect(res.status).toBe(409);
      expect(data.error).not.toBe("Rechazado por AFIP");
      expect(data.fiscal).toMatchObject({ estadoVisible: "Por verificar", intentoId: 9 });
      expect(data.arcaStatus).toBe("PENDIENTE");
    });

    it.each(["Procesando", "Inconsistente", "Pendiente"] as const)(
      "bloqueado por una solicitud en estado %s: 409 con bloque fiscal",
      async (estado) => {
        db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
        vi.mocked(autorizarComprobante).mockResolvedValue({
          success: false,
          estadoVisible: estado,
          errores: "bloqueado",
        } as any);

        const res = await POST(crearReq(), ctx);
        const data = await res.json();

        expect(res.status).toBe(409);
        expect(data.fiscal.estadoVisible).toBe(estado);
      },
    );

    it("falla local de prevalidación (No): 400 con el motivo", async () => {
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockResolvedValue({
        success: false,
        estadoVisible: "No",
        errores: "Falta el CUIT del emisor",
        motivo: "ERROR_PREVALIDACION",
      } as any);

      const res = await POST(crearReq(), ctx);
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.fiscal).toMatchObject({ estadoVisible: "No", motivo: "ERROR_PREVALIDACION" });
    });

    it("un error 409 del servicio (serie ocupada) sale como 409", async () => {
      const { createError } = await import("@/lib/errors/types");
      db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, TipoComprobante: 2, Fecha: new Date(), FacturaElectronica: null });
      vi.mocked(autorizarComprobante).mockRejectedValue(createError.conflict("Serie ocupada"));

      const res = await POST(crearReq(), ctx);

      expect(res.status).toBe(409);
    });
  });

  describe("fecha que ARCA ya no acepta (SPEC-FISC-005 PD10)", () => {
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);
    const con = (extra: Record<string, unknown>) =>
      db.comprobante.findUnique.mockResolvedValue({
        Id: 1n, SucursalId: 5n, TipoComprobante: 6, Fecha: new Date(), FacturaElectronica: null, ...extra,
      });
    beforeEach(() =>
      vi.mocked(autorizarComprobante).mockResolvedValue({ success: true, cae: "1", estadoVisible: "Sí" } as any),
    );

    it.each([[5, 200], [6, 400]])("a %i días responde %i", async (dias, status) => {
      con({ Fecha: hace(dias) });
      expect((await POST(crearReq(), ctx)).status).toBe(status);
      expect(autorizarComprobante).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    });

    it("anterior a la última autorizada de su serie: avisa y no la envía", async () => {
      con({ Fecha: hace(1) });
      vi.mocked(ultimasFechasDeSerie).mockResolvedValue(
        new Map([["1", new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)]]),
      );
      const res = await POST(crearReq(), ctx);
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).toMatch(/fecha nueva/);
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("una rechazada se reprocesa como siempre", async () => {
      con({ Fecha: hace(9), FacturaElectronica: { Id: 1n, Estado: "RECHAZADO", EstadoTecnico: "RECHAZO_ARCA_CONFIRMADO", CAE: null, CbteNumero: 3 } });
      await POST(crearReq(), ctx);
      expect(autorizarComprobante).toHaveBeenCalled();
      expect(ultimasFechasDeSerie).not.toHaveBeenCalled();
    });
  });
});
