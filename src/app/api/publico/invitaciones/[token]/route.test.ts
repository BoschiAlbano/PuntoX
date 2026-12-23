/**
 * Tests de GET /api/publico/invitaciones/[token] (SPEC-PROV-003, D5, R5, R9, PD7).
 * Se mockean el límite, Prisma y el lector del nombre público; handleError es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { aplicarLimites, respuestaLimiteExcedido, LIMITES_PUBLICO } from "@/lib/rateLimit";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { invitacionVinculo: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  aplicarLimites: vi.fn(),
}));
vi.mock("@/lib/vinculos/perfiles", () => ({ nombrePublicoProveedor: vi.fn() }));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

const pedir = (token = TOKEN, headers: Record<string, string> = {}) =>
  GET(new NextRequest(`http://localhost:3000/api/publico/invitaciones/${token}`, { headers }), {
    params: Promise.resolve({ token }),
  });

const invitacion = (extra: Record<string, unknown> = {}) => ({
  ProveedorTenantId: 7n,
  UsadaEn: null,
  Revocada: false,
  VenceEn: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
  ...extra,
});

describe("GET /api/publico/invitaciones/[token]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(aplicarLimites).mockResolvedValue(null);
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion() as never);
    vi.mocked(nombrePublicoProveedor).mockResolvedValue({
      nombre: "Distribuidora Norte",
      logo: "data:image/png;base64,AAAA",
    });
  });

  it("no usa sesión", async () => {
    await pedir();
    expect(getAuthContext).not.toHaveBeenCalled();
  });

  it("vigente: responde exactamente { proveedor: { nombre, logo }, vigente: true }", async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    const cuerpo = await res.json();
    expect(cuerpo).toEqual({
      proveedor: { nombre: "Distribuidora Norte", logo: "data:image/png;base64,AAAA" },
      vigente: true,
    });
    expect(Object.keys(cuerpo).sort()).toEqual(["proveedor", "vigente"]);
    expect(Object.keys(cuerpo.proveedor).sort()).toEqual(["logo", "nombre"]);
    expect(nombrePublicoProveedor).toHaveBeenCalledWith(prisma, 7n);
  });

  it("R9: ni el cliente invitado ni la tienda ni el proveedor (id) llegan a la respuesta ni se piden a la base", async () => {
    const res = await pedir();
    const { select } = vi.mocked(prisma.invitacionVinculo.findUnique).mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(Object.keys(select).sort()).toEqual(["ProveedorTenantId", "Revocada", "UsadaEn", "VenceEn"]);
    const texto = JSON.stringify(await res.json());
    expect(texto).not.toMatch(/PersonaCliente|personaCliente|Dni|cuit|tenantId|TenantId/);
  });

  it.each([
    ["usada", { UsadaEn: new Date() }],
    ["revocada", { Revocada: true }],
    ["vencida", { VenceEn: new Date(Date.now() - 1000) }],
  ])("%s: responde el proveedor y vigente: false", async (_c, extra) => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(invitacion(extra) as never);
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      proveedor: { nombre: "Distribuidora Norte", logo: "data:image/png;base64,AAAA" },
      vigente: false,
    });
  });

  it("token inexistente: 200 con { proveedor: null, vigente: false }", async () => {
    vi.mocked(prisma.invitacionVinculo.findUnique).mockResolvedValue(null);
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ proveedor: null, vigente: false });
    expect(nombrePublicoProveedor).not.toHaveBeenCalled();
  });

  it("un proveedor que ya no es válido se ve igual que un token inexistente", async () => {
    vi.mocked(nombrePublicoProveedor).mockResolvedValue(null);
    expect(await (await pedir()).json()).toEqual({ proveedor: null, vigente: false });
  });

  it("un token enorme responde lo mismo sin tocar la base", async () => {
    const res = await pedir("x".repeat(200));
    expect(await res.json()).toEqual({ proveedor: null, vigente: false });
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });

  it("aplica el límite por IP con la regla de invitación, primero de todo", async () => {
    await pedir(TOKEN, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
    expect(aplicarLimites).toHaveBeenCalledWith([
      { regla: LIMITES_PUBLICO.invitacion, valor: "203.0.113.9" },
    ]);
  });

  it("si se supera el límite responde 429 y no consulta la base", async () => {
    vi.mocked(aplicarLimites).mockResolvedValue(respuestaLimiteExcedido(30));
    const res = await pedir();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(prisma.invitacionVinculo.findUnique).not.toHaveBeenCalled();
  });

  it("no se indexa ni se guarda en caché", async () => {
    const res = await pedir();
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });
});
