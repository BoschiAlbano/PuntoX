/**
 * Tests de POST /api/facturacion/electronica/bulk-reprocesar (SPEC-FISC-003 T09, D1 opción A).
 *
 * La ruta crea un lote y responde enseguida (202); el procesamiento corre por tramos con
 * `after()`. La lógica del lote (elegibilidad, sucursal por ítem, orden, mediodía ART, sin
 * sintéticos ni borrados, lease) se prueba en `src/lib/facturacion/lotes.test.ts`; acá se
 * cubre el contrato HTTP: permiso `comprobantes:set`, validación del body, gating de plan,
 * respuesta inmediata y que el tramo se agende sin esperar a ARCA.
 *
 * Reemplaza a la caracterización de T01 ("cambia en FISC-003 (T09)"): ya no hay borrado de
 * FE, `RECHAZADO` sintético `DocTipo 99`, fecha a las 00:00 UTC ni respuesta recién al
 * terminar todos los ítems.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { planIncluyeAFIP } from "@/lib/planes/features";
import {
  isFacturacionElectronicaHabilitada,
  autorizarComprobante,
} from "@/lib/services/facturacion.service";
import { crearLote, programarTramoLote } from "@/lib/facturacion/lotes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/planes/features", () => ({ planIncluyeAFIP: vi.fn() }));
vi.mock("@/lib/services/facturacion.service", () => ({
  isFacturacionElectronicaHabilitada: vi.fn(),
  autorizarComprobante: vi.fn(),
}));
vi.mock("@/lib/facturacion/lotes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/lotes")>()),
  crearLote: vi.fn(),
  programarTramoLote: vi.fn(),
}));
// La ruta no debe tocar la base: todo pasa por el módulo de lotes
vi.mock("@/DB/prisma", () => ({ default: {} }));

function crearReq(body: unknown, raw = false) {
  return new NextRequest(
    "http://localhost:3000/api/facturacion/electronica/bulk-reprocesar",
    {
      method: "POST",
      body: raw ? (body as string) : JSON.stringify(body),
      headers: { host: "localhost:3000" },
    },
  );
}

const loteCreado = (overrides: Record<string, unknown> = {}) => ({
  loteId: 900n,
  estadoGeneral: "PENDIENTE",
  tipoAccion: "SOLICITUD_MASIVA",
  totalSeleccionados: 3,
  elegibles: 2,
  excluidos: [{ comprobanteId: 3n, motivo: "Ya está autorizado en ARCA" }],
  noEncontrados: [],
  ...overrides,
});

describe("POST /api/facturacion/electronica/bulk-reprocesar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 7, sucursalId: 0 } as any);
    vi.mocked(planIncluyeAFIP).mockResolvedValue(true);
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(true);
    vi.mocked(crearLote).mockResolvedValue(loteCreado() as any);
  });

  it("pide comprobantes:set (no ventas:set)", async () => {
    await POST(crearReq({ comprobantesIds: [1] }));

    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "comprobantes:set",
    });
  });

  it("sin el permiso responde 403 y no crea nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(crearReq({ comprobantesIds: [1] }));

    expect(res.status).toBe(403);
    expect(crearLote).not.toHaveBeenCalled();
    expect(programarTramoLote).not.toHaveBeenCalled();
  });

  it("retorna 403 cuando el plan no incluye Facturación Electrónica", async () => {
    vi.mocked(planIncluyeAFIP).mockResolvedValue(false);

    const res = await POST(crearReq({ comprobantesIds: [1, 2] }));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error).toContain("no incluye Facturación Electrónica");
    expect(isFacturacionElectronicaHabilitada).not.toHaveBeenCalled();
    expect(crearLote).not.toHaveBeenCalled();
  });

  it("retorna 400 si la facturación electrónica no está habilitada o faltan certificados", async () => {
    vi.mocked(isFacturacionElectronicaHabilitada).mockResolvedValue(false);

    const res = await POST(crearReq({ comprobantesIds: [1] }));

    expect(res.status).toBe(400);
    expect(crearLote).not.toHaveBeenCalled();
  });

  describe("validación del body", () => {
    it.each([
      ["sin comprobantesIds", {}],
      ["lista vacía", { comprobantesIds: [] }],
      ["ids que no son enteros positivos", { comprobantesIds: [1, "abc"] }],
      ["un id en cero", { comprobantesIds: [0] }],
      ["una fecha mal formada", { comprobantesIds: [1], fecha: "01/12/2026" }],
      ["un tipo que no es factura", { comprobantesIds: [1], tipoComprobante: 10 }],
      ["más ids que el tope por lote", { comprobantesIds: Array.from({ length: 501 }, (_, i) => i + 1) }],
    ])("%s: 400 sin crear el lote", async (_nombre, body) => {
      const res = await POST(crearReq(body));

      expect(res.status).toBe(400);
      expect(crearLote).not.toHaveBeenCalled();
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it("un body que no es JSON: 400", async () => {
      const res = await POST(crearReq("no es json", true));
      expect(res.status).toBe(400);
      expect(crearLote).not.toHaveBeenCalled();
    });

    it("una fecha imposible que pasa el formato (2026-02-31) la rechaza el alta con 400", async () => {
      const { createError } = await import("@/lib/errors/types");
      vi.mocked(crearLote).mockRejectedValue(createError.validation("Fecha inválida: 2026-02-31"));

      const res = await POST(crearReq({ comprobantesIds: [1], fecha: "2026-02-31" }));

      expect(res.status).toBe(400);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });
  });

  describe("alta del lote y respuesta inmediata", () => {
    it("responde 202 con el id del lote y el resumen, sin esperar a ARCA", async () => {
      const res = await POST(crearReq({ comprobantesIds: [1, 2, 3] }));
      const data = await res.json();

      expect(res.status).toBe(202);
      expect(data).toMatchObject({
        loteId: 900,
        estadoGeneral: "PENDIENTE",
        tipoAccion: "SOLICITUD_MASIVA",
        resumen: { total: 3, elegibles: 2, excluidos: 1, noEncontrados: 0 },
        excluidos: [{ comprobanteId: 3, motivo: "Ya está autorizado en ARCA" }],
        noEncontrados: [],
      });
      // la ruta nunca autoriza: eso lo hace el tramo
      expect(autorizarComprobante).not.toHaveBeenCalled();
    });

    it("pasa al alta el comercio y el usuario de la SESIÓN, los ids como BigInt y la fecha y el tipo", async () => {
      await POST(
        crearReq({ comprobantesIds: [1, "2"], fecha: "2026-12-01", tipoComprobante: 2 }),
      );

      expect(crearLote).toHaveBeenCalledWith({
        tenantId: 1n,
        usuarioId: 7n,
        comprobantesIds: [1n, 2n],
        fecha: "2026-12-01",
        tipoComprobante: 2,
      });
    });

    it("el comercio sale de la sesión: un tenantId en el body se ignora", async () => {
      await POST(crearReq({ comprobantesIds: [1], tenantId: 999 }));

      expect(vi.mocked(crearLote).mock.calls[0][0].tenantId).toBe(1n);
    });

    it("sin fecha ni tipo (la UI manda cadenas vacías o nada) los pasa como null", async () => {
      await POST(crearReq({ comprobantesIds: [1], fecha: "", tipoComprobante: "" }));

      expect(vi.mocked(crearLote).mock.calls[0][0]).toMatchObject({
        fecha: null,
        tipoComprobante: null,
      });
    });

    it("con elegibles agenda el primer tramo con after() (vía programarTramoLote) con el id del lote", async () => {
      await POST(crearReq({ comprobantesIds: [1, 2, 3] }));

      expect(programarTramoLote).toHaveBeenCalledTimes(1);
      expect(vi.mocked(programarTramoLote).mock.calls[0][0]).toBe(900n);
    });

    it("sin elegibles no agenda nada: el lote nace FINALIZADO y se informa claro", async () => {
      vi.mocked(crearLote).mockResolvedValue(
        loteCreado({ estadoGeneral: "FINALIZADO", elegibles: 0 }) as any,
      );

      const res = await POST(crearReq({ comprobantesIds: [3] }));
      const data = await res.json();

      expect(res.status).toBe(202);
      expect(data.estadoGeneral).toBe("FINALIZADO");
      expect(data.message).toMatch(/ningún comprobante es elegible/i);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it("informa los ids que no existen en el comercio", async () => {
      vi.mocked(crearLote).mockResolvedValue(loteCreado({ noEncontrados: [99n] }) as any);

      const data = await (await POST(crearReq({ comprobantesIds: [1, 99] }))).json();

      expect(data.noEncontrados).toEqual([99]);
      expect(data.resumen.noEncontrados).toBe(1);
    });

    it("sin sesión de comercio responde 401", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 0 } as any);

      const res = await POST(crearReq({ comprobantesIds: [1] }));

      expect(res.status).toBe(401);
      expect(crearLote).not.toHaveBeenCalled();
    });
  });

  it("un error del alta lo resuelve handleError (500/409) y no agenda el tramo", async () => {
    vi.mocked(crearLote).mockRejectedValue(new Error("base caída"));

    const res = await POST(crearReq({ comprobantesIds: [1] }));

    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(programarTramoLote).not.toHaveBeenCalled();
  });
});
