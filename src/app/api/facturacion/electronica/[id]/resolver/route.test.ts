/**
 * Tests de POST /api/facturacion/electronica/[id]/resolver (SPEC-FISC-003 T08).
 * `facturacion_supervision:set` + acceso a la sucursal; motivo obligatorio y body estricto.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { resolverInconsistencia } from "@/lib/facturacion/recuperacion";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/facturacion/recuperacion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/recuperacion")>()),
  resolverInconsistencia: vi.fn(),
}));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findUnique: vi.fn() } },
}));

const db = prisma as any;
const req = (body: unknown) =>
  new NextRequest("http://localhost/api/facturacion/electronica/1/resolver", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const ctx = { params: Promise.resolve({ id: "1" }) };
const sesion = { tenantId: 1, usuarioId: 7, sucursalId: 9, isAdministrador: false, isSuperAdmin: false };
const bodyOk = { motivo: "  ARCA corrigió el dato; reverifico  ", accion: "REVERIFICAR_Y_CONSOLIDAR" };

describe("POST /api/facturacion/electronica/[id]/resolver", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ resolverInconsistencias: true } as any);
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, FacturaElectronica: null });
    vi.mocked(resolverInconsistencia).mockResolvedValue({
      success: false,
      accion: "REVERIFICAR_Y_CONSOLIDAR",
      resuelto: false,
      estadoVisible: "Inconsistente",
      comprobanteId: 1n,
      intentoId: 4n,
      mensaje: "Sigue inconsistente",
      estadoObservado: "DISTINTO_EN_ARCA",
      detalle: null,
      registroId: 11n,
    } as any);
  });

  it("pide facturacion_supervision:set (no comprobantes:set)", async () => {
    await POST(req(bodyOk), ctx);

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "facturacion_supervision:set",
    });
  });

  it("pasa el motivo recortado y la acción al servicio, y serializa los BigInt", async () => {
    const res = await POST(req(bodyOk), ctx);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(resolverInconsistencia).toHaveBeenCalledWith(1n, 1n, 7n, {
      motivo: "ARCA corrigió el dato; reverifico",
      accion: "REVERIFICAR_Y_CONSOLIDAR",
    });
    expect(data).toMatchObject({ resuelto: false, intentoId: 4, registroId: 11 });
  });

  it("acepta DERIVAR_A_SOPORTE", async () => {
    const res = await POST(req({ motivo: "Derivo a soporte técnico", accion: "DERIVAR_A_SOPORTE" }), ctx);

    expect(res.status).toBe(200);
  });

  it.each([
    ["motivo ausente", { accion: "DERIVAR_A_SOPORTE" }],
    ["motivo de menos de 10 caracteres (ya recortado)", { motivo: "  corto   ", accion: "DERIVAR_A_SOPORTE" }],
    ["motivo de más de 500 caracteres", { motivo: "x".repeat(501), accion: "DERIVAR_A_SOPORTE" }],
    ["acción ausente", { motivo: "Motivo suficiente" }],
    ["acción no permitida (CAE manual)", { motivo: "Motivo suficiente", accion: "INGRESAR_CAE_MANUAL" }],
    ["campo extra (cae)", { ...bodyOk, cae: "12345678901234" }],
    ["campo extra (importe)", { ...bodyOk, importe: 1 }],
  ])("body inválido (%s): 400 sin llamar al servicio", async (_n, body) => {
    const res = await POST(req(body), ctx);

    expect(res.status).toBe(400);
    expect(resolverInconsistencia).not.toHaveBeenCalled();
  });

  it("body que no es JSON: 400", async () => {
    const res = await POST(req("no es json"), ctx);

    expect(res.status).toBe(400);
    expect(resolverInconsistencia).not.toHaveBeenCalled();
  });

  it("sin la capacidad de resolver (o sin acceso a la sucursal): 403 antes de validar el body y sin llamar al servicio", async () => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ resolverInconsistencias: false } as any);

    const res = await POST(req(bodyOk), ctx);

    expect(res.status).toBe(403);
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 7,
      sucursalId: 5n,
    });
    expect(resolverInconsistencia).not.toHaveBeenCalled();
  });

  it("comprobante sin sucursal: usuario común 403; ADMINISTRADOR pasa", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, FacturaElectronica: null });

    expect((await POST(req(bodyOk), ctx)).status).toBe(403);
    expect(resolverInconsistencia).not.toHaveBeenCalled();

    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, isAdministrador: true } as any);
    expect((await POST(req(bodyOk), ctx)).status).toBe(200);
  });

  it("comprobante inexistente: 404 sin llamar al servicio", async () => {
    db.comprobante.findUnique.mockResolvedValue(null);

    const res = await POST(req(bodyOk), ctx);

    expect(res.status).toBe(404);
    expect(resolverInconsistencia).not.toHaveBeenCalled();
  });

  it("sin permiso en la sesión: 403 sin leer el comprobante", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(req(bodyOk), ctx);

    expect(res.status).toBe(403);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  it("un comprobante que no está inconsistente: el 409 del servicio sale como 409", async () => {
    vi.mocked(resolverInconsistencia).mockRejectedValue(
      createError.conflict("Sólo se resuelven comprobantes Inconsistentes", { motivo: "NO_ES_INCONSISTENTE" }),
    );

    const res = await POST(req(bodyOk), ctx);

    expect(res.status).toBe(409);
  });
});
