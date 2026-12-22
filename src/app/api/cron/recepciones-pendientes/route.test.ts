/**
 * Tests de GET /api/cron/recepciones-pendientes (SPEC-PROV-009, T10, D12, D16, R9, R11).
 * La lógica de los avisos se prueba en `avisos.test.ts`: acá van la autenticación y la
 * independencia de las dos partes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { avisarPendientesDeRegistro, recordarRecepcionesSinConfirmar } from "@/lib/marketplace/recepcion/avisos";

vi.mock("@/lib/marketplace/recepcion/avisos", () => ({
  recordarRecepcionesSinConfirmar: vi.fn(),
  avisarPendientesDeRegistro: vi.fn(),
}));

const llamar = (headers: Record<string, string> = {}, host = "www.puntox.com.ar") =>
  GET(
    new NextRequest("https://www.puntox.com.ar/api/cron/recepciones-pendientes", {
      headers: { host, ...headers },
    }),
  );
const conToken = { authorization: "Bearer secreto" };

describe("GET /api/cron/recepciones-pendientes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "secreto");
    vi.mocked(recordarRecepcionesSinConfirmar).mockResolvedValue({ pedidos: 2, avisos: 1, errores: 0 });
    vi.mocked(avisarPendientesDeRegistro).mockResolvedValue({ pedidos: 5, pagos: 1, notasCredito: 2, errores: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sin token o con uno incorrecto: 401 y no corre nada", async () => {
    expect((await llamar()).status).toBe(401);
    expect((await llamar({ authorization: "Bearer otro" })).status).toBe(401);
    expect(recordarRecepcionesSinConfirmar).not.toHaveBeenCalled();
    expect(avisarPendientesDeRegistro).not.toHaveBeenCalled();
  });

  it("sin CRON_SECRET configurado, solo desde localhost", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await llamar()).status).toBe(401);
    expect((await llamar({}, "localhost:3000")).status).toBe(200);
  });

  it("con el token corre las dos partes y devuelve los números", async () => {
    const res = await llamar(conToken);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      recordatorios: 1,
      pedidosRecordados: 2,
      pagosPorRegistrar: 1,
      notasCreditoPorRegistrar: 2,
      pedidosRevisados: 5,
      errores: 0,
    });
  });

  it("si falla el recordatorio, los pagos y NC por registrar corren igual", async () => {
    vi.mocked(recordarRecepcionesSinConfirmar).mockRejectedValue(new Error("caída"));
    const res = await llamar(conToken);
    expect(res.status).toBe(200);
    expect(avisarPendientesDeRegistro).toHaveBeenCalled();
    expect((await res.json()).errores).toBe(1);
  });

  it("suma los errores de cada parte", async () => {
    vi.mocked(recordarRecepcionesSinConfirmar).mockResolvedValue({ pedidos: 0, avisos: 0, errores: 2 });
    vi.mocked(avisarPendientesDeRegistro).mockResolvedValue({ pedidos: 0, pagos: 0, notasCredito: 0, errores: 1 });
    expect((await (await llamar(conToken)).json()).errores).toBe(3);
  });
});
