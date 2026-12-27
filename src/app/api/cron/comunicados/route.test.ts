import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { correrTareaDiaria } from "@/lib/comunicados/tareaDiaria";
import { GET } from "./route";

vi.mock("@/lib/comunicados/tareaDiaria", () => ({ correrTareaDiaria: vi.fn() }));

const llamar = (headers: Record<string, string> = {}, host = "www.puntox.com.ar") =>
  GET(new NextRequest("https://www.puntox.com.ar/api/cron/comunicados", { headers: { host, ...headers } }));

describe("GET /api/cron/comunicados", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", "secreto");
    vi.mocked(correrTareaDiaria).mockResolvedValue({ errores: 0 } as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sin token o con uno incorrecto: 401 y no corre nada", async () => {
    expect((await llamar()).status).toBe(401);
    expect((await llamar({ authorization: "Bearer otro" })).status).toBe(401);
    expect(correrTareaDiaria).not.toHaveBeenCalled();
  });

  it("sin CRON_SECRET configurado, solo desde localhost", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await llamar()).status).toBe(401);
    expect((await llamar({}, "localhost:3000")).status).toBe(200);
  });

  it("con el token corre la tarea y devuelve los contadores", async () => {
    const res = await llamar({ authorization: "Bearer secreto" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ errores: 0 });
  });
});
