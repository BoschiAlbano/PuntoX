/**
 * Tests de POST /api/facturacion/electronica/[id]/recuperar (SPEC-FISC-003 T08).
 * `comprobantes:set` + acceso a la sucursal DEL comprobante; un 403 no adquiere el lease.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { recuperarAutorizacion } from "@/lib/facturacion/recuperacion";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/facturacion/recuperacion", () => ({ recuperarAutorizacion: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findUnique: vi.fn() } },
}));

const db = prisma as any;
const req = () =>
  new NextRequest("http://localhost/api/facturacion/electronica/1/recuperar", { method: "POST" });
const ctx = { params: Promise.resolve({ id: "1" }) };
const sesion = { tenantId: 1, usuarioId: 7, sucursalId: 9, isAdministrador: false, isSuperAdmin: false };

describe("POST /api/facturacion/electronica/[id]/recuperar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ gestionarComprobantes: true } as any);
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, FacturaElectronica: null });
  });

  it("pide comprobantes:set", async () => {
    vi.mocked(recuperarAutorizacion).mockResolvedValue({} as any);

    await POST(req(), ctx);

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:set" });
  });

  it("devuelve el resultado de recuperarAutorizacion con los BigInt serializados", async () => {
    vi.mocked(recuperarAutorizacion).mockResolvedValue({
      success: true,
      accion: "CONSOLIDADO",
      estadoVisible: "Sí",
      comprobanteId: 1n,
      intentoId: 4n,
      cae: "123",
      cbteNumero: 12,
      mensaje: "Consolidado",
      detalle: null,
      registroId: 8n,
    } as any);

    const res = await POST(req(), ctx);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toMatchObject({ accion: "CONSOLIDADO", estadoVisible: "Sí", intentoId: 4, registroId: 8, cae: "123" });
    expect(recuperarAutorizacion).toHaveBeenCalledWith(1n, 1n, 7n);
  });

  it("sin acceso a la sucursal del comprobante o sin comprobantes:set vigente: 403 y NO se adquiere el lease", async () => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ gestionarComprobantes: false } as any);

    const res = await POST(req(), ctx);

    expect(res.status).toBe(403);
    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 7,
      sucursalId: 5n,
    });
    expect(recuperarAutorizacion).not.toHaveBeenCalled();
  });

  it("comprobante sin sucursal: usuario común 403 (servicio sin llamar); ADMINISTRADOR pasa", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, FacturaElectronica: null });
    vi.mocked(recuperarAutorizacion).mockResolvedValue({} as any);

    expect((await POST(req(), ctx)).status).toBe(403);
    expect(recuperarAutorizacion).not.toHaveBeenCalled();

    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, isSuperAdmin: true } as any);
    expect((await POST(req(), ctx)).status).toBe(200);
  });

  it("comprobante inexistente: 404 sin llamar al servicio", async () => {
    db.comprobante.findUnique.mockResolvedValue(null);

    const res = await POST(req(), ctx);

    expect(res.status).toBe(404);
    expect(recuperarAutorizacion).not.toHaveBeenCalled();
  });

  it("sin permiso en la sesión: 403 sin leer el comprobante", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(req(), ctx);

    expect(res.status).toBe(403);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  it("serie ocupada por otro proceso (lease): 409", async () => {
    vi.mocked(recuperarAutorizacion).mockRejectedValue(
      createError.conflict("Otro proceso está usando la serie", { motivo: "SERIE_OCUPADA" }),
    );

    const res = await POST(req(), ctx);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.details).toMatchObject({ motivo: "SERIE_OCUPADA" });
  });
});
