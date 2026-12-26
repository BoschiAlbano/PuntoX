import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { createError } from "@/lib/errors/types";
import { buscarPorCodigo, buscarPorTexto } from "@/lib/articulosBase/busqueda";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/articulosBase/busqueda", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/articulosBase/busqueda")>()),
  buscarPorCodigo: vi.fn(),
  buscarPorTexto: vi.fn(),
}));

const pedir = (params: Record<string, string>) =>
  GET(new NextRequest(`http://localhost/api/articulos-base?${new URLSearchParams(params)}`));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 7 } as never);
  vi.mocked(buscarPorCodigo).mockResolvedValue({ data: [], articuloPropio: null });
  vi.mocked(buscarPorTexto).mockResolvedValue([]);
});

describe("GET /api/articulos-base", () => {
  it("pide permiso para crear artículos: 403 sin él", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    expect((await pedir({ q: "oreo" })).status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "productos:set" });
  });

  it("busca por código o por texto en el comercio de la sesión", async () => {
    expect(await (await pedir({ codigoBarra: " 779 ", tenantId: "9" })).json()).toEqual({ data: [], articuloPropio: null });
    expect(buscarPorCodigo).toHaveBeenCalledWith(1, "779");
    expect(await (await pedir({ q: "oreo gall" })).json()).toEqual({ data: [] });
    expect(buscarPorTexto).toHaveBeenCalledWith(1, "oreo gall");
    expect(assertDentroDelLimite).toHaveBeenCalledWith(LIMITES_API.articulosBaseUsuario, "7", expect.any(String));
  });

  it.each([
    ["nada", {}],
    ["las dos cosas", { q: "oreo", codigoBarra: "779" }],
    ["menos de 3 letras, sin contar espacios", { q: " o r" }],
    ["un texto larguísimo", { q: "a".repeat(101) }],
  ])("con %s responde 400 y no busca", async (_, params) => {
    const res = await pedir(params as Record<string, string>);
    expect(res.status).toBe(400);
    expect(buscarPorTexto).not.toHaveBeenCalled();
  });

  it("pasado el límite responde 429 y no busca", async () => {
    vi.mocked(assertDentroDelLimite).mockRejectedValue(createError.tooManyRequests("Demasiadas búsquedas", 30));
    expect((await pedir({ q: "oreo" })).status).toBe(429);
    expect(buscarPorTexto).not.toHaveBeenCalled();
  });
});
