/**
 * Tests de GET y PATCH /api/facturacion/lotes/[id] (SPEC-FISC-003 T09).
 *
 * GET: progreso y detalle, sólo del comercio y de sucursales accesibles; retoma un lote
 * frenado con `after()`. PATCH: cancela sólo ítems pendientes. La lógica vive en
 * `src/lib/facturacion/lotes.ts` (probada en su test); acá, el contrato HTTP.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { cancelarLote, leerLote, programarTramoLote } from "@/lib/facturacion/lotes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/facturacion/lotes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/lotes")>()),
  leerLote: vi.fn(),
  cancelarLote: vi.fn(),
  programarTramoLote: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: {} }));

const ctx = (id = "900") => ({ params: Promise.resolve({ id }) });

const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost:3000/api/facturacion/lotes/900", {
    method,
    headers: { host: "localhost:3000" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const progreso = {
  total: 3,
  elegibles: 2,
  excluidos: 1,
  procesados: 1,
  autorizados: 1,
  rechazados: 0,
  porVerificar: 0,
  omitidos: 1,
  cancelados: 0,
  pendientes: 1,
  porcentaje: 50,
};

const leido = (overrides: Record<string, unknown> = {}) => ({
  lote: {
    id: 900n,
    tipoAccion: "SOLICITUD_MASIVA",
    estadoGeneral: "PROCESANDO",
    usuarioIniciadorId: 7n,
    fechaCreacion: new Date("2026-12-13T11:00:00Z"),
    fechaFinalizacion: null,
  },
  progreso,
  items: [
    {
      comprobanteId: 1n,
      numero: 10,
      tipoComprobante: 2,
      sucursalId: 5n,
      orden: 1,
      estado: "AUTORIZADO",
      motivo: null,
      intentoId: 33n,
      fechaProcesado: new Date("2026-12-13T11:01:00Z"),
    },
    {
      comprobanteId: 2n,
      numero: 11,
      tipoComprobante: 2,
      sucursalId: 5n,
      orden: 2,
      estado: "PENDIENTE",
      motivo: null,
      intentoId: null,
      fechaProcesado: null,
    },
  ],
  frenado: false,
  ...overrides,
});

describe("GET /api/facturacion/lotes/[id]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 7,
      isAdministrador: false,
      isSuperAdmin: false,
    } as any);
    vi.mocked(leerLote).mockResolvedValue(leido() as any);
    vi.mocked(programarTramoLote).mockReturnValue(true);
  });

  it("pide comprobantes:get", async () => {
    await GET(req("GET"), ctx());
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:get" });
  });

  it("sin el permiso: 403", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await GET(req("GET"), ctx());

    expect(res.status).toBe(403);
    expect(leerLote).not.toHaveBeenCalled();
  });

  it("lee el lote con la sesión (comercio y usuario) y devuelve progreso y detalle por ítem", async () => {
    const res = await GET(req("GET"), ctx());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(leerLote).toHaveBeenCalledWith(
      { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false },
      900n,
    );
    expect(data.lote).toMatchObject({
      id: 900,
      tipoAccion: "SOLICITUD_MASIVA",
      estadoGeneral: "PROCESANDO",
      usuarioIniciadorId: 7,
      fechaCreacion: "2026-12-13T11:00:00.000Z",
      fechaFinalizacion: null,
    });
    expect(data.progreso).toEqual(progreso);
    expect(data.items).toEqual([
      {
        comprobanteId: 1,
        numero: 10,
        tipoComprobante: 2,
        sucursalId: 5,
        orden: 1,
        estado: "AUTORIZADO",
        motivo: null,
        intentoId: 33,
        fechaProcesado: "2026-12-13T11:01:00.000Z",
      },
      {
        comprobanteId: 2,
        numero: 11,
        tipoComprobante: 2,
        sucursalId: 5,
        orden: 2,
        estado: "PENDIENTE",
        motivo: null,
        intentoId: null,
        fechaProcesado: null,
      },
    ]);
    expect(data.retomado).toBe(false);
  });

  it("un lote de otro comercio o sin acceso a sus sucursales: 404", async () => {
    vi.mocked(leerLote).mockResolvedValue(null);

    const res = await GET(req("GET"), ctx());

    expect(res.status).toBe(404);
    expect(programarTramoLote).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-1", "1.5"])("un id inválido (%s): 400", async (id) => {
    const res = await GET(req("GET"), ctx(id));
    expect(res.status).toBe(400);
    expect(leerLote).not.toHaveBeenCalled();
  });

  it("un lote en marcha (lease vigente) no se retoma", async () => {
    await GET(req("GET"), ctx());
    expect(programarTramoLote).not.toHaveBeenCalled();
  });

  it("un lote frenado (lease vencido y pendientes) se retoma con un tramo agendado y la respuesta no espera", async () => {
    vi.mocked(leerLote).mockResolvedValue(leido({ frenado: true }) as any);

    const res = await GET(req("GET"), ctx());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(programarTramoLote).toHaveBeenCalledTimes(1);
    expect(vi.mocked(programarTramoLote).mock.calls[0][0]).toBe(900n);
    expect(data.retomado).toBe(true);
  });
});

describe("PATCH /api/facturacion/lotes/[id] (cancelar)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 7,
      isAdministrador: false,
      isSuperAdmin: false,
    } as any);
    vi.mocked(cancelarLote).mockResolvedValue({ cancelados: 1, encontrado: true });
    vi.mocked(leerLote).mockResolvedValue(
      leido({ lote: { ...leido().lote, estadoGeneral: "CANCELADO" } }) as any,
    );
  });

  it("pide comprobantes:set", async () => {
    await PATCH(req("PATCH", { accion: "cancelar" }), ctx());
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "comprobantes:set" });
  });

  it("sin el permiso: 403 y no cancela", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await PATCH(req("PATCH", { accion: "cancelar" }), ctx());

    expect(res.status).toBe(403);
    expect(cancelarLote).not.toHaveBeenCalled();
  });

  it("cancela con la sesión y devuelve cuántos ítems canceló y el lote actualizado", async () => {
    const res = await PATCH(req("PATCH", { accion: "cancelar" }), ctx());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(cancelarLote).toHaveBeenCalledWith(
      { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false },
      900n,
    );
    expect(data.canceladas).toBe(1);
    expect(data.lote.estadoGeneral).toBe("CANCELADO");
    expect(data.progreso).toBeDefined();
  });

  it.each([
    ["una acción desconocida", { accion: "reanudar" }],
    ["sin acción", {}],
    ["campos de más", { accion: "cancelar", tenantId: 2 }],
  ])("%s: 400", async (_nombre, body) => {
    const res = await PATCH(req("PATCH", body), ctx());
    expect(res.status).toBe(400);
    expect(cancelarLote).not.toHaveBeenCalled();
  });

  it("un lote que no es del comercio: 404", async () => {
    vi.mocked(cancelarLote).mockResolvedValue({ cancelados: 0, encontrado: false });

    const res = await PATCH(req("PATCH", { accion: "cancelar" }), ctx());

    expect(res.status).toBe(404);
  });

  it("un id inválido: 400 sin cancelar", async () => {
    const res = await PATCH(req("PATCH", { accion: "cancelar" }), ctx("abc"));
    expect(res.status).toBe(400);
    expect(cancelarLote).not.toHaveBeenCalled();
  });
});
