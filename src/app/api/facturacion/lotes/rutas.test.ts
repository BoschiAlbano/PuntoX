/** Rutas de lotes de SPEC-FISC-004: listado, pre-resumen, verificación y cancelación. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import * as lotes from "@/lib/facturacion/lotes";
import { alcanceComprobantes } from "@/lib/comprobantes/listado";
import { isFacturacionElectronicaHabilitada } from "@/lib/services/facturacion.service";
import { GET } from "./route";
import { POST as PREVIA } from "./previa/route";
import { POST as VERIFICAR } from "./verificar/route";
import { PATCH } from "./[id]/route";

const db = vi.hoisted(() => ({ comprobante: { findMany: vi.fn() } }));
vi.mock("@/DB/prisma", () => ({ default: db }));
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (o) => ({
  ...(await o<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/services/facturacion.service", () => ({ isFacturacionElectronicaHabilitada: vi.fn(), autorizarComprobante: vi.fn() }));
vi.mock("@/lib/comprobantes/listado", async (o) => ({
  ...(await o<typeof import("@/lib/comprobantes/listado")>()),
  alcanceComprobantes: vi.fn(),
}));
vi.mock("@/lib/facturacion/lotes", () => ({
  seleccionarParaLote: vi.fn(), crearLoteVerificacion: vi.fn(), listarLotes: vi.fn(),
  programarTramoLote: vi.fn(), origenInterno: vi.fn(() => null), leerLote: vi.fn(), cancelarLote: vi.fn(),
}));

const sesion = { tenantId: 1, usuarioId: 7, isAdministrador: false, isSuperAdmin: false };
const post = (body: unknown) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const soloConsulta = () =>
  vi.mocked(getAuthContext).mockImplementation(async (o: any) => {
    if (o.permission !== "comprobantes:get") throw new PermisoError("Permiso denegado", 403);
    return sesion as any;
  });
const seleccion = {
  ids: [1n, 2n, 3n], elegibles: [{ Id: 1n }], noEncontrados: [],
  excluidos: [{ comprobanteId: 2n, motivo: "vieja", fueraDePlazo: true }, { comprobanteId: 3n, motivo: "ya" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue(sesion as any);
  vi.mocked(alcanceComprobantes).mockResolvedValue({ tenantId: 1n, sucursales: [5n], incluyeSinSucursal: false });
  vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
  vi.mocked(lotes.seleccionarParaLote).mockResolvedValue(seleccion as any);
});

describe("POST previa", () => {
  it("resume elegibles, excluidos y fuera de plazo sin crear nada", async () => {
    const res = await PREVIA(post({ accion: "autorizar", comprobantesIds: [1, 2, 3], fecha: "2026-12-20" }));
    expect(await res.json()).toEqual({
      accion: "autorizar", comprobantesIds: [1, 2, 3], total: 3, elegibles: 1, fueraDePlazo: 1, noEncontrados: 0,
      excluidos: [{ comprobanteId: 2, motivo: "vieja" }, { comprobanteId: 3, motivo: "ya" }],
    });
    expect(vi.mocked(lotes.seleccionarParaLote).mock.calls[0][0]).toMatchObject({ tenantId: 1n, usuarioId: 7n, accion: "autorizar", fecha: "2026-12-20" });
    expect(lotes.programarTramoLote).not.toHaveBeenCalled();
  });

  it("con solo comprobantes:get puede verificar y no autorizar", async () => {
    soloConsulta();
    expect((await PREVIA(post({ accion: "verificar", comprobantesIds: [1] }))).status).toBe(200);
    expect((await PREVIA(post({ accion: "autorizar", comprobantesIds: [1] }))).status).toBe(403);
    expect(lotes.seleccionarParaLote).toHaveBeenCalledTimes(1);
  });

  it("con filtros toma los del listado, dentro del alcance", async () => {
    db.comprobante.findMany.mockResolvedValue([{ Id: 8n }, { Id: 9n }]);
    await PREVIA(post({ accion: "verificar", filtros: { estado: "por-verificar" } }));
    expect(db.comprobante.findMany.mock.calls[0][0].where).toMatchObject({ TenantId: 1n, EstaEliminado: false });
    expect(vi.mocked(lotes.seleccionarParaLote).mock.calls[0][0].comprobantesIds).toEqual([8n, 9n]);
  });

  it("con más de 500 pide achicar el filtro", async () => {
    db.comprobante.findMany.mockResolvedValue(Array.from({ length: 501 }, (_, i) => ({ Id: BigInt(i + 1) })));
    const res = await PREVIA(post({ accion: "verificar", filtros: {} }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/más de 500/);
    expect(lotes.seleccionarParaLote).not.toHaveBeenCalled();
  });

  it.each([{}, { accion: "borrar", comprobantesIds: [1] }, { accion: "verificar" }, { accion: "verificar", comprobantesIds: [1], filtros: {} }])(
    "400 con %j", async (body) => expect((await PREVIA(post(body))).status).toBe(400),
  );
});

describe("POST verificar", () => {
  it.each([[2, 1], [0, 0]])("con %i elegibles agenda %i tramos", async (elegibles, tramos) => {
    vi.mocked(lotes.crearLoteVerificacion).mockResolvedValue({
      loteId: 900n, estadoGeneral: "PENDIENTE", tipoAccion: "VERIFICACION_MASIVA", totalSeleccionados: 2, elegibles, excluidos: [], noEncontrados: [],
    });
    const res = await VERIFICAR(post({ comprobantesIds: [1, 2] }));
    expect(res.status).toBe(202);
    expect((await res.json()).loteId).toBe(900);
    expect(lotes.programarTramoLote).toHaveBeenCalledTimes(tramos);
  });
});

describe("GET lotes", () => {
  it("pagina con el alcance del usuario", async () => {
    vi.mocked(lotes.listarLotes).mockResolvedValue({ data: [], total: 21 });
    const res = await GET(new NextRequest("http://localhost/api/facturacion/lotes?page=2"));
    expect((await res.json()).pagination).toEqual({ total: 21, page: 2, limit: 10, totalPages: 3 });
    expect(vi.mocked(lotes.listarLotes).mock.calls[0][1]).toMatchObject({ TenantId: 1n, AND: [{ SucursalId: { in: [5n] } }] });
  });
});

describe("PATCH cancelar con solo comprobantes:get", () => {
  const cancelar = () => PATCH(
    new NextRequest("http://localhost/x", { method: "PATCH", body: JSON.stringify({ accion: "cancelar" }) }),
    { params: Promise.resolve({ id: "900" }) },
  );
  const leido = (tipoAccion: string) =>
    vi.mocked(lotes.leerLote).mockResolvedValue({
      lote: { id: 900n, tipoAccion, estadoGeneral: "PENDIENTE", usuarioIniciadorId: 7n, usuario: "ana", fechaCreacion: new Date(), fechaFinalizacion: null },
      progreso: {}, items: [], frenado: false,
    } as any);

  it("una verificación, sí", async () => {
    soloConsulta(); leido("VERIFICACION_MASIVA");
    vi.mocked(lotes.cancelarLote).mockResolvedValue({ cancelados: 1, encontrado: true });
    expect((await cancelar()).status).toBe(200);
  });
  it("uno de autorización, 403", async () => {
    soloConsulta(); leido("SOLICITUD_MASIVA");
    expect((await cancelar()).status).toBe(403);
    expect(lotes.cancelarLote).not.toHaveBeenCalled();
  });
});
