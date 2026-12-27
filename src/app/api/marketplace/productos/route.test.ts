import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { createError } from "@/lib/errors/types";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { leerZonaDeLaTienda } from "@/lib/marketplace/zonaTienda";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { GET } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { __db: true } }));
vi.mock("@/lib/marketplace/catalogo", () => ({ armarCatalogoGeneral: vi.fn() }));
vi.mock("@/lib/marketplace/zonaTienda", () => ({ leerZonaDeLaTienda: vi.fn() }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));

const req = (query = "") => new NextRequest(`http://localhost/api/marketplace/productos${query}`);
const RESULTADO = {
  data: [],
  pagination: { total: 0, page: 1, limit: 24, totalPages: 0 },
  filtros: { proveedores: [], categorias: [] },
  zonaDisponible: true,
};

describe("GET /api/marketplace/productos (catálogo general, SPEC-PROV-011)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7, usuarioId: 70, sucursalId: 3 } as never);
    vi.mocked(assertDentroDelLimite).mockResolvedValue(undefined);
    vi.mocked(leerZonaDeLaTienda).mockResolvedValue({ localidadId: 100 } as never);
    vi.mocked(armarCatalogoGeneral).mockResolvedValue(RESULTADO as never);
  });

  it("pide marketplace:get y tipo TIENDA", async () => {
    await GET(req());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("un proveedor recibe 403 y no se lee nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(createError.forbidden("Solo para tiendas"));
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(armarCatalogoGeneral).not.toHaveBeenCalled();
  });

  it("usa 24 por defecto y toma tienda y zona de la sesión", async () => {
    const res = await GET(req("?tiendaTenantId=999"));
    expect(res.status).toBe(200);
    expect(leerZonaDeLaTienda).toHaveBeenCalledWith(expect.anything(), { tenantId: 7, sucursalId: 3 });
    expect(armarCatalogoGeneral).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tiendaTenantId: 7, localidadId: 100, page: 1, limit: 24 }),
    );
  });

  it("sin localidad pasa localidadId null", async () => {
    vi.mocked(leerZonaDeLaTienda).mockResolvedValue(null);
    await GET(req());
    expect(armarCatalogoGeneral).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ localidadId: null }));
  });

  it("pasa los filtros de D12 ya tipados", async () => {
    await GET(
      req("?q=%20leche%20&categoriaId=4&proveedorId=9&marca=La%20Serenisima&soloMisProveedores=true&entreganEnMiZona=false&enPromocion=true&orden=nuevos&page=2&limit=50"),
    );
    expect(armarCatalogoGeneral).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        page: 2,
        limit: 50,
        filtros: {
          q: "leche",
          categoriaId: 4,
          proveedorId: 9,
          marca: "La Serenisima",
          soloMisProveedores: true,
          entreganEnMiZona: false,
          enPromocion: true,
          orden: "nuevos",
        },
      }),
    );
  });

  it.each(["?q=a", "?limit=101", "?limit=0", "?page=0", "?orden=raro", "?soloMisProveedores=si", "?categoriaId=x"])(
    "rechaza %s con 400, sin gastar límite ni leer",
    async (query) => {
      const res = await GET(req(query));
      expect(res.status).toBe(400);
      expect(assertDentroDelLimite).not.toHaveBeenCalled();
      expect(armarCatalogoGeneral).not.toHaveBeenCalled();
    },
  );

  it("comparte la clave de límite con el directorio y responde 429 sin leer", async () => {
    await GET(req());
    expect(assertDentroDelLimite).toHaveBeenCalledWith(
      LIMITES_API.exploracionMarketplace,
      "70",
      expect.any(String),
    );
    vi.mocked(assertDentroDelLimite).mockRejectedValue(createError.tooManyRequests("Demasiadas consultas", 30));
    vi.mocked(armarCatalogoGeneral).mockClear();
    vi.mocked(leerZonaDeLaTienda).mockClear();
    const res = await GET(req());
    expect(res.status).toBe(429);
    expect(leerZonaDeLaTienda).not.toHaveBeenCalled();
    expect(armarCatalogoGeneral).not.toHaveBeenCalled();
  });

  it("devuelve lo que arma el catálogo general", async () => {
    const res = await GET(req());
    expect(await res.json()).toEqual(RESULTADO);
  });
});
