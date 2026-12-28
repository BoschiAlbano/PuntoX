import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { createError } from "@/lib/errors/types";
import {
  contarSinLeer,
  detalleNovedad,
  listarNovedades,
  registrarAccionNovedad,
} from "@/lib/marketplace/novedades";
import { GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/marketplace/novedades", () => ({
  contarSinLeer: vi.fn(),
  detalleNovedad: vi.fn(),
  listarNovedades: vi.fn(),
  registrarAccionNovedad: vi.fn(),
}));

const URL_BASE = "http://localhost/api/marketplace/novedades";
const get = (query = "") => GET(new NextRequest(`${URL_BASE}${query}`));
const patch = (body: unknown) =>
  PATCH(new NextRequest(URL_BASE, { method: "PATCH", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 100 } as never);
  vi.mocked(contarSinLeer).mockResolvedValue(3);
  vi.mocked(listarNovedades).mockResolvedValue({ data: [], total: 0, sinLeer: 3, filtros: { proveedores: [] } });
  vi.mocked(detalleNovedad).mockResolvedValue({ id: 5 } as never);
});

describe("GET /api/marketplace/novedades", () => {
  it("pide marketplace:get de una tienda y lista con los filtros", async () => {
    const res = await get("?proveedorId=7&tipo=AVISO&sinLeer=true&page=2&limit=10");
    expect(res.status).toBe(200);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "marketplace:get", tipoComercio: "TIENDA" }),
    );
    expect(listarNovedades).toHaveBeenCalledWith(
      {},
      { tiendaTenantId: 100, proveedorId: 7, tipo: "AVISO", sinLeer: true, page: 2, limit: 10 },
    );
    expect(Object.keys(await res.json()).sort()).toEqual(["data", "filtros", "pagination", "sinLeer"]);
  });

  it("soloContador responde solo la cantidad, sin listar", async () => {
    expect(await (await get("?soloContador=true")).json()).toEqual({ sinLeer: 3 });
    expect(contarSinLeer).toHaveBeenCalledWith({}, 100);
    expect(listarNovedades).not.toHaveBeenCalled();
  });

  it("?Id= devuelve el detalle y no registra la lectura", async () => {
    expect(await (await get("?Id=5")).json()).toEqual({ id: 5 });
    expect(detalleNovedad).toHaveBeenCalledWith(
      {},
      { tiendaTenantId: 100, comunicadoId: 5, page: 1, limit: expect.any(Number) },
    );
    expect(registrarAccionNovedad).not.toHaveBeenCalled();
  });

  it("?Id= con page y limit pagina la tabla del cambio de precio", async () => {
    await get("?Id=5&page=3&limit=10");
    expect(detalleNovedad).toHaveBeenCalledWith({}, { tiendaTenantId: 100, comunicadoId: 5, page: 3, limit: 10 });
  });

  it("404 y 400", async () => {
    vi.mocked(detalleNovedad).mockRejectedValue(createError.notFound("No encontramos esta novedad"));
    expect((await get("?Id=5")).status).toBe(404);
    expect((await get("?tipo=OTRO")).status).toBe(400);
  });

  it("403 sin permiso, sin consultar", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Sin permiso"));
    expect((await get()).status).toBe(403);
    expect(listarNovedades).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/marketplace/novedades", () => {
  it.each(["LEER", "CLIC"])("%s con marketplace:get y la tienda de la sesión", async (accion) => {
    const res = await patch({ comunicadoId: 5, accion });
    expect(res.status).toBe(200);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "marketplace:get", tipoComercio: "TIENDA" }),
    );
    expect(registrarAccionNovedad).toHaveBeenCalledWith({}, { tiendaTenantId: 100, comunicadoId: 5, accion });
  });

  it("400 con un body inválido o con otro comercio", async () => {
    expect((await patch({ comunicadoId: 5, accion: "BORRAR" })).status).toBe(400);
    expect((await patch({ comunicadoId: 5, accion: "LEER", tiendaTenantId: 9 })).status).toBe(400);
    expect(registrarAccionNovedad).not.toHaveBeenCalled();
  });

  it("404 si no la recibió", async () => {
    vi.mocked(registrarAccionNovedad).mockRejectedValue(createError.notFound("No encontramos esta novedad"));
    expect((await patch({ comunicadoId: 5, accion: "LEER" })).status).toBe(404);
  });
});
