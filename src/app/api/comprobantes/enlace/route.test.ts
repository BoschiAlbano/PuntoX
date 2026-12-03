/**
 * Tests de la API del link de un comprobante (GET, POST, DELETE).
 * Mocks: getAuthContext y el servicio de enlaces; handleError es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";
import {
  anularEnlace,
  crearOReutilizarEnlace,
  obtenerEnlaceVigente,
} from "@/lib/comprobantes/enlaces";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/comprobantes/enlaces", () => ({
  obtenerEnlaceVigente: vi.fn(),
  crearOReutilizarEnlace: vi.fn(),
  anularEnlace: vi.fn(),
}));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const URL_BASE = "http://localhost:3000/api/comprobantes/enlace";

const auth = {
  tenantId: 7,
  usuarioId: 3,
  user: {} as any,
  sucursalId: 0,
  isSuperAdmin: false,
  permissions: ["ventas"],
};

const pedidoPost = (body: unknown) =>
  new NextRequest(URL_BASE, { method: "POST", body: JSON.stringify(body) });

describe("/api/comprobantes/enlace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
  });

  describe("permisos", () => {
    beforeEach(() => {
      vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    });

    it("GET exige ventas:get", async () => {
      const res = await GET(new NextRequest(`${URL_BASE}?comprobanteId=1`));
      expect(res.status).toBe(403);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
        permission: GET_PERMISSIONS.VENTAS,
      });
    });

    it("POST exige ventas:set", async () => {
      const res = await POST(pedidoPost({ comprobanteId: 1 }));
      expect(res.status).toBe(403);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
        permission: SET_PERMISSIONS.VENTAS,
      });
      expect(crearOReutilizarEnlace).not.toHaveBeenCalled();
    });

    it("DELETE exige ventas:set", async () => {
      const res = await DELETE(
        new NextRequest(`${URL_BASE}?comprobanteId=1`, { method: "DELETE" }),
      );
      expect(res.status).toBe(403);
      expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
        permission: SET_PERMISSIONS.VENTAS,
      });
      expect(anularEnlace).not.toHaveBeenCalled();
    });
  });

  describe("GET", () => {
    it("devuelve el link vigente con su ruta y sus métricas", async () => {
      const fecha = new Date("2026-12-01T10:00:00Z");
      vi.mocked(obtenerEnlaceVigente).mockResolvedValue({
        Id: BigInt(9),
        Token: TOKEN,
        FechaCreacion: fecha,
        Accesos: 4,
        UltimoAcceso: null,
      });
      const res = await GET(new NextRequest(`${URL_BASE}?comprobanteId=12`));
      const data = await res.json();
      expect(res.status).toBe(200);
      expect(data.enlace).toEqual({
        token: TOKEN,
        ruta: `/c/${TOKEN}`,
        fechaCreacion: fecha.toISOString(),
        accesos: 4,
        ultimoAcceso: null,
      });
      expect(obtenerEnlaceVigente).toHaveBeenCalledWith(BigInt(12), BigInt(7));
    });

    it("devuelve enlace null si no hay link vigente", async () => {
      vi.mocked(obtenerEnlaceVigente).mockResolvedValue(null);
      const res = await GET(new NextRequest(`${URL_BASE}?comprobanteId=12`));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ enlace: null });
    });

    it.each(["", "?comprobanteId=abc", "?comprobanteId=0", "?comprobanteId=-3", "?comprobanteId=1.5"])(
      "responde 400 con el id inválido %j",
      async (query) => {
        const res = await GET(new NextRequest(`${URL_BASE}${query}`));
        expect(res.status).toBe(400);
        expect(obtenerEnlaceVigente).not.toHaveBeenCalled();
      },
    );
  });

  describe("POST", () => {
    it("responde 201 con token y ruta cuando crea el link", async () => {
      vi.mocked(crearOReutilizarEnlace).mockResolvedValue({ token: TOKEN, creado: true });
      const res = await POST(pedidoPost({ comprobanteId: 12 }));
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ token: TOKEN, ruta: `/c/${TOKEN}` });
    });

    it("responde 200 cuando reutiliza el link vigente", async () => {
      vi.mocked(crearOReutilizarEnlace).mockResolvedValue({ token: TOKEN, creado: false });
      const res = await POST(pedidoPost({ comprobanteId: 12 }));
      expect(res.status).toBe(200);
      expect((await res.json()).token).toBe(TOKEN);
    });

    it("acepta el id como string numérico", async () => {
      vi.mocked(crearOReutilizarEnlace).mockResolvedValue({ token: TOKEN, creado: true });
      const res = await POST(pedidoPost({ comprobanteId: "12" }));
      expect(res.status).toBe(201);
      expect(crearOReutilizarEnlace).toHaveBeenCalledWith(BigInt(12), BigInt(7), BigInt(3));
    });

    it.each([{}, { comprobanteId: "abc" }, { comprobanteId: 0 }, { comprobanteId: -1 }, { comprobanteId: 2.5 }])(
      "responde 400 con el body inválido %j",
      async (body) => {
        const res = await POST(pedidoPost(body));
        expect(res.status).toBe(400);
        expect(crearOReutilizarEnlace).not.toHaveBeenCalled();
      },
    );

    it("responde 400 si el body no es JSON", async () => {
      const res = await POST(new NextRequest(URL_BASE, { method: "POST", body: "no-json" }));
      expect(res.status).toBe(400);
    });

    it("usa el comercio y el usuario de la sesión aunque el body traiga otros", async () => {
      vi.mocked(crearOReutilizarEnlace).mockResolvedValue({ token: TOKEN, creado: true });
      await POST(pedidoPost({ comprobanteId: 12, tenantId: 99, usuarioId: 88 }));
      expect(crearOReutilizarEnlace).toHaveBeenCalledWith(BigInt(12), BigInt(7), BigInt(3));
    });

    it("responde 404 si el comprobante es de otro comercio", async () => {
      vi.mocked(crearOReutilizarEnlace).mockRejectedValue(
        createError.notFound("Comprobante no encontrado"),
      );
      const res = await POST(pedidoPost({ comprobanteId: 12 }));
      expect(res.status).toBe(404);
    });

    it("responde 400 con el motivo si el comprobante no tiene CAE", async () => {
      vi.mocked(crearOReutilizarEnlace).mockRejectedValue(
        createError.validation("Este comprobante todavía no tiene CAE, no se puede compartir."),
      );
      const res = await POST(pedidoPost({ comprobanteId: 12 }));
      const data = await res.json();
      expect(res.status).toBe(400);
      expect(data.error.message).toContain("CAE");
    });
  });

  describe("DELETE", () => {
    it("anula el link con el comercio y el usuario de la sesión", async () => {
      vi.mocked(anularEnlace).mockResolvedValue(undefined);
      const res = await DELETE(
        new NextRequest(`${URL_BASE}?comprobanteId=12`, { method: "DELETE" }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(anularEnlace).toHaveBeenCalledWith(BigInt(12), BigInt(7), BigInt(3));
    });

    it("responde 400 con el id inválido", async () => {
      const res = await DELETE(
        new NextRequest(`${URL_BASE}?comprobanteId=abc`, { method: "DELETE" }),
      );
      expect(res.status).toBe(400);
      expect(anularEnlace).not.toHaveBeenCalled();
    });

    it("responde 404 si no hay un link vigente", async () => {
      vi.mocked(anularEnlace).mockRejectedValue(
        createError.notFound("El comprobante no tiene un link vigente"),
      );
      const res = await DELETE(
        new NextRequest(`${URL_BASE}?comprobanteId=12`, { method: "DELETE" }),
      );
      expect(res.status).toBe(404);
    });
  });
});
