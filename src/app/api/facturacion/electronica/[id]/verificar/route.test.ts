/**
 * Tests de POST /api/facturacion/electronica/[id]/verificar (SPEC-FISC-003 T08).
 * Solo lectura: `comprobantes:get` + acceso a la sucursal DEL comprobante.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { resolverAutorizacionFiscal } from "@/lib/facturacion/autorizacionFiscal";
import { verificarEnArca } from "@/lib/facturacion/recuperacion";
import { createError } from "@/lib/errors/types";
import prisma from "@/DB/prisma";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/facturacion/recuperacion", () => ({ verificarEnArca: vi.fn() }));
vi.mock("@/lib/facturacion/autorizacionFiscal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/autorizacionFiscal")>()),
  resolverAutorizacionFiscal: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findUnique: vi.fn() } },
}));

const db = prisma as any;
const req = () =>
  new NextRequest("http://localhost/api/facturacion/electronica/1/verificar", { method: "POST" });
const ctx = { params: Promise.resolve({ id: "1" }) };
const sesion = { tenantId: 1, usuarioId: 7, sucursalId: 9, isAdministrador: false, isSuperAdmin: false };

describe("POST /api/facturacion/electronica/[id]/verificar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion } as any);
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ verificarArca: true } as any);
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: 5n, FacturaElectronica: null });
  });

  it("pide comprobantes:get", async () => {
    vi.mocked(verificarEnArca).mockResolvedValue({ estadoObservado: "NO_FIGURA" } as any);

    await POST(req(), ctx);

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
  });

  it("devuelve el resultado de verificarEnArca con los BigInt serializados", async () => {
    vi.mocked(verificarEnArca).mockResolvedValue({
      estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
      comprobanteId: 1n,
      intentoId: 4n,
      cbteNumero: 12,
      estadoVisible: "Por verificar",
      mensaje: "ok",
      detalle: null,
      ultimoAutorizado: null,
    } as any);

    const res = await POST(req(), ctx);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toMatchObject({
      estadoObservado: "AUTORIZADO_EN_ARCA_COINCIDE",
      comprobanteId: 1,
      intentoId: 4,
      estadoVisible: "Por verificar",
    });
    expect(verificarEnArca).toHaveBeenCalledWith(1n, 1n, 7n);
  });

  it("valida la capacidad con la sucursal DEL comprobante", async () => {
    vi.mocked(verificarEnArca).mockResolvedValue({} as any);

    await POST(req(), ctx);

    expect(resolverAutorizacionFiscal).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 7,
      sucursalId: 5n,
    });
  });

  it("sin acceso a la sucursal del comprobante: 403 y NO consulta ARCA", async () => {
    vi.mocked(resolverAutorizacionFiscal).mockResolvedValue({ verificarArca: false } as any);

    const res = await POST(req(), ctx);

    expect(res.status).toBe(403);
    expect(verificarEnArca).not.toHaveBeenCalled();
  });

  it("comprobante sin sucursal: solo ADMINISTRADOR o SUPERADMIN", async () => {
    db.comprobante.findUnique.mockResolvedValue({ Id: 1n, SucursalId: null, FacturaElectronica: null });
    vi.mocked(verificarEnArca).mockResolvedValue({} as any);

    const comun = await POST(req(), ctx);
    expect(comun.status).toBe(403);
    expect(verificarEnArca).not.toHaveBeenCalled();

    vi.mocked(getAuthContext).mockResolvedValue({ ...sesion, isAdministrador: true } as any);
    const admin = await POST(req(), ctx);
    expect(admin.status).toBe(200);
  });

  it("comprobante de otro comercio o inexistente: 404 sin consultar ARCA", async () => {
    db.comprobante.findUnique.mockResolvedValue(null);

    const res = await POST(req(), ctx);

    expect(res.status).toBe(404);
    expect(db.comprobante.findUnique.mock.calls[0][0].where).toEqual({ Id: 1n, TenantId: 1n });
    expect(verificarEnArca).not.toHaveBeenCalled();
  });

  it("sin permiso en la sesión: 403 sin leer el comprobante", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(req(), ctx);

    expect(res.status).toBe(403);
    expect(db.comprobante.findUnique).not.toHaveBeenCalled();
  });

  it("los errores del servicio salen por handleError (409 sin identidad congelada)", async () => {
    vi.mocked(verificarEnArca).mockRejectedValue(createError.conflict("Sin identidad congelada"));

    const res = await POST(req(), ctx);

    expect(res.status).toBe(409);
  });
});
