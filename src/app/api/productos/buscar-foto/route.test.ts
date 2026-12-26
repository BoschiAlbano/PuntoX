import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { GET } from "./route";
import { GET as GET_TEXTO } from "../buscar-foto-texto/route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn(async () => ({ usuarioId: 7 })) }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({ default: { articuloBase: { findMany: vi.fn() } } }));
vi.mock("@/lib/supabase/serviceClient", () => ({ getSupabaseServiceClient: vi.fn() }));

const UPC = "036000291452";
const VISIBLE = { ImageUrl: { not: null }, Estado: { not: "OCULTO" } };
const red = vi.fn();
const req = (ruta: string) => new NextRequest(`http://localhost/api/productos/${ruta}`);

beforeEach(() => {
  red.mockReset();
  vi.mocked(prisma.articuloBase.findMany).mockReset().mockResolvedValue([]);
  vi.stubGlobal("fetch", red);
});
afterEach(() => vi.unstubAllGlobals());

describe("fotos de la base común (SPEC-ART-001 T4)", () => {
  it("por código prueba todas las formas, sin ocultas ni sin foto", async () => {
    vi.mocked(prisma.articuloBase.findMany).mockResolvedValue([
      { CodigoBarra: UPC, Descripcion: "Pañuelos", ImageUrl: "https://x/a.webp" },
    ] as never);
    red.mockResolvedValue(new Response("foto"));
    const data = await (await GET(req(`buscar-foto?codigoBarra=0${UPC}`))).json();
    expect(data).toMatchObject({ found: true, fuente: "PUNTO_X", productName: "Pañuelos" });
    expect(vi.mocked(prisma.articuloBase.findMany).mock.calls[0][0]!.where).toEqual({
      CodigoBarra: { in: [`0${UPC}`, UPC, `00${UPC}`] },
      ...VISIBLE,
    });
    expect(red).toHaveBeenCalledTimes(1);
  });

  it("si no está, sigue en Open Food Facts con el código tal cual", async () => {
    red.mockResolvedValue(Response.json({ status: 0 }));
    expect(await (await GET(req(`buscar-foto?codigoBarra=${UPC}`))).json()).toEqual({ found: false });
    expect(red.mock.calls[0][0]).toContain(`openfoodfacts.org/api/v2/product/${UPC}.json`);
  });

  it("por texto, tampoco trae ocultas ni sin foto, y completa con Open Food Facts", async () => {
    red.mockResolvedValue(Response.json({ hits: [{ code: "1", image_url: "https://off/1.jpg" }] }));
    const { results } = await (await GET_TEXTO(req("buscar-foto-texto?q=oreo"))).json();
    expect(results).toHaveLength(1);
    expect(vi.mocked(prisma.articuloBase.findMany).mock.calls[0][0]!.where).toMatchObject(VISIBLE);
  });
});
