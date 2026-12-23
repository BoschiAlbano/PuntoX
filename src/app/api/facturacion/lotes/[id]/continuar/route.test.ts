/**
 * Tests de POST /api/facturacion/lotes/[id]/continuar (SPEC-FISC-003 T09, D1 opción A).
 *
 * Llamada interna firmada con `Authorization: Bearer CRON_SECRET`: sin secreto válido, 401 y
 * no se programa nada. Con firma, responde 202 y el tramo corre con `after()`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import prisma from "@/DB/prisma";
import { programarTramoLote } from "@/lib/facturacion/lotes";

vi.mock("@/DB/prisma", () => ({
  default: { loteAutorizacionFiscal: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/facturacion/lotes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/facturacion/lotes")>()),
  programarTramoLote: vi.fn(),
}));

const db = prisma as any;
const ctx = (id = "900") => ({ params: Promise.resolve({ id }) });

const req = (headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost:3000/api/facturacion/lotes/900/continuar", {
    method: "POST",
    headers: { host: "localhost:3000", ...headers },
  });

describe("POST /api/facturacion/lotes/[id]/continuar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "s3cr3to");
    db.loteAutorizacionFiscal.findUnique.mockResolvedValue({ EstadoGeneral: "PROCESANDO" });
    vi.mocked(programarTramoLote).mockReturnValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("firma", () => {
    it("sin Authorization: 401 y no programa nada ni lee la base", async () => {
      const res = await POST(req(), ctx());

      expect(res.status).toBe(401);
      expect(programarTramoLote).not.toHaveBeenCalled();
      expect(db.loteAutorizacionFiscal.findUnique).not.toHaveBeenCalled();
    });

    it("con un secreto incorrecto: 401", async () => {
      const res = await POST(req({ authorization: "Bearer incorrecto" }), ctx());

      expect(res.status).toBe(401);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it("un token de sesión de usuario no sirve: 401", async () => {
      const res = await POST(req({ authorization: "Bearer eyJhbGciOi.fake.jwt" }), ctx());
      expect(res.status).toBe(401);
    });

    it("con CRON_SECRET configurado no alcanza con venir de localhost", async () => {
      const res = await POST(req({ host: "localhost:3000" }), ctx());
      expect(res.status).toBe(401);
    });

    it("sin CRON_SECRET desde un host público: 401", async () => {
      vi.stubEnv("CRON_SECRET", "");
      const res = await POST(req({ host: "app.puntox.com.ar" }), ctx());
      expect(res.status).toBe(401);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it("sin CRON_SECRET desde localhost (desarrollo): se acepta", async () => {
      vi.stubEnv("CRON_SECRET", "");
      vi.stubEnv("VERCEL", "");
      vi.stubEnv("NODE_ENV", "development");
      const res = await POST(req({ host: "localhost:3000" }), ctx());
      expect(res.status).toBe(202);
    });
  });

  describe("con firma válida", () => {
    const firmada = () => req({ authorization: "Bearer s3cr3to" });

    it("responde 202 y agenda el tramo del lote con after()", async () => {
      const res = await POST(firmada(), ctx());
      const data = await res.json();

      expect(res.status).toBe(202);
      expect(data).toEqual({ estadoGeneral: "PROCESANDO", programado: true });
      expect(programarTramoLote).toHaveBeenCalledTimes(1);
      expect(vi.mocked(programarTramoLote).mock.calls[0][0]).toBe(900n);
    });

    it("un lote cerrado no se continúa: 200 sin programar", async () => {
      db.loteAutorizacionFiscal.findUnique.mockResolvedValue({ EstadoGeneral: "FINALIZADO" });

      const res = await POST(firmada(), ctx());
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).toEqual({ estadoGeneral: "FINALIZADO", programado: false });
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it("un lote inexistente: 404", async () => {
      db.loteAutorizacionFiscal.findUnique.mockResolvedValue(null);

      const res = await POST(firmada(), ctx());

      expect(res.status).toBe(404);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });

    it.each(["abc", "0", "-3"])("un id inválido (%s): 400", async (id) => {
      const res = await POST(firmada(), ctx(id));
      expect(res.status).toBe(400);
      expect(programarTramoLote).not.toHaveBeenCalled();
    });
  });
});
