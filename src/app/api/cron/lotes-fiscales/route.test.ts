/**
 * Tests de GET /api/cron/lotes-fiscales (SPEC-FISC-003 T09, red de seguridad de D1).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { dispararContinuacion, lotesFrenados } from "@/lib/facturacion/lotes";

vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/facturacion/lotes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/lotes")>()),
  lotesFrenados: vi.fn(),
  dispararContinuacion: vi.fn(),
}));

const req = (headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost:3000/api/cron/lotes-fiscales", {
    headers: { host: "localhost:3000", ...headers },
  });

describe("GET /api/cron/lotes-fiscales", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    vi.stubEnv("VERCEL_URL", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.mocked(lotesFrenados).mockResolvedValue([1n, 2n]);
    vi.mocked(dispararContinuacion).mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sin la firma del cron: 401 y no busca lotes", async () => {
    const res = await GET(req());

    expect(res.status).toBe(401);
    expect(lotesFrenados).not.toHaveBeenCalled();
    expect(dispararContinuacion).not.toHaveBeenCalled();
  });

  it("con un secreto incorrecto: 401", async () => {
    const res = await GET(req({ authorization: "Bearer otro" }));
    expect(res.status).toBe(401);
  });

  it("con la firma retoma cada lote frenado llamando a su continuación", async () => {
    const res = await GET(req({ authorization: "Bearer s3cr3to" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toEqual({ frenados: 2, retomados: 2 });
    expect(dispararContinuacion).toHaveBeenCalledTimes(2);
    expect(dispararContinuacion).toHaveBeenNthCalledWith(1, 1n, "http://localhost:3000");
    expect(dispararContinuacion).toHaveBeenNthCalledWith(2, 2n, "http://localhost:3000");
  });

  it("cuenta sólo las continuaciones que respondieron bien", async () => {
    vi.mocked(dispararContinuacion).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const data = await (await GET(req({ authorization: "Bearer s3cr3to" }))).json();

    expect(data).toEqual({ frenados: 2, retomados: 1 });
  });

  it("sin lotes frenados no dispara nada", async () => {
    vi.mocked(lotesFrenados).mockResolvedValue([]);

    const data = await (await GET(req({ authorization: "Bearer s3cr3to" }))).json();

    expect(data).toEqual({ frenados: 0, retomados: 0 });
    expect(dispararContinuacion).not.toHaveBeenCalled();
  });

  it("sin origen interno confiable no manda el secreto a ningún lado", async () => {
    const res = await GET(
      new NextRequest("http://app.externo/api/cron/lotes-fiscales", {
        headers: { host: "app.externo", authorization: "Bearer s3cr3to" },
      }),
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toEqual({ frenados: 2, retomados: 0 });
    expect(dispararContinuacion).not.toHaveBeenCalled();
  });
});
