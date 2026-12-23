/**
 * Tests de GET /api/marketplace/proveedores/buscar (SPEC-PROV-003, D6, D14, PD7).
 * getAuthContext, Prisma y los lectores de perfiles se mockean; el límite, las
 * validaciones y handleError son los reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { assertDentroDelLimite, LIMITES_API } from "@/lib/rateLimit";
import { createError } from "@/lib/errors/types";
import { buscarProveedorPorCuit, perfilPublicoProveedor } from "@/lib/vinculos/perfiles";
import { sugerirProveedoresLocales } from "@/lib/vinculos/proveedorLocal";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: { vinculoComercial: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  assertDentroDelLimite: vi.fn(),
}));
vi.mock("@/lib/vinculos/perfiles", () => ({
  buscarProveedorPorCuit: vi.fn(),
  perfilPublicoProveedor: vi.fn(),
}));
vi.mock("@/lib/vinculos/proveedorLocal", () => ({ sugerirProveedoresLocales: vi.fn() }));

const CUIT = "30-71234567-1";
const TIENDA = 3;
const PROVEEDOR = 7;

const perfil = {
  tenantId: PROVEEDOR,
  razonSocial: "Distribuidora Norte SRL",
  nombreFantasia: "Norte",
  logo: null,
  localidad: "Rosario",
  descripcion: "Mayorista",
};

const buscar = (cuit?: string) =>
  GET(
    new NextRequest(
      `http://localhost:3000/api/marketplace/proveedores/buscar${cuit === undefined ? "" : `?cuit=${encodeURIComponent(cuit)}`}`,
    ),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TIENDA,
    usuarioId: 11,
    tipoComercio: "TIENDA",
  } as never);
  vi.mocked(assertDentroDelLimite).mockResolvedValue(undefined);
  vi.mocked(buscarProveedorPorCuit).mockResolvedValue(PROVEEDOR);
  vi.mocked(perfilPublicoProveedor).mockResolvedValue(perfil);
  vi.mocked(sugerirProveedoresLocales).mockResolvedValue([]);
  vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue(null);
});

describe("acceso", () => {
  it("pide marketplace:get y el tipo TIENDA", async () => {
    await buscar(CUIT);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "marketplace:get", tipoComercio: "TIENDA" }),
    );
  });

  it("un proveedor recibe el 403 de getAuthContext", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para tiendas"),
    );
    const res = await buscar(CUIT);
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe("Esta función es solo para tiendas");
    expect(buscarProveedorPorCuit).not.toHaveBeenCalled();
  });
});

describe("búsqueda", () => {
  it("devuelve el perfil público, sin vínculo y con los proveedores locales sugeridos", async () => {
    const sugeridos = [
      { id: 40, razonSocial: "Norte", cuit: "30712345671", mail: "a@b.com", proveedorTenantId: null },
    ];
    vi.mocked(sugerirProveedoresLocales).mockResolvedValue(sugeridos);
    const res = await buscar(CUIT);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      proveedor: perfil,
      vinculo: null,
      proveedoresLocalesSugeridos: sugeridos,
    });
    expect(buscarProveedorPorCuit).toHaveBeenCalledWith(prisma, CUIT);
    expect(sugerirProveedoresLocales).toHaveBeenCalledWith(prisma, TIENDA, CUIT, PROVEEDOR);
  });

  it("incluye el vínculo propio (id, estado y motivo) buscado por el par de la sesión", async () => {
    vi.mocked(prisma.vinculoComercial.findUnique).mockResolvedValue({
      Id: 55n,
      Estado: "SUSPENDIDO",
      MotivoEstado: "Deuda vencida",
    } as never);
    const cuerpo = await (await buscar(CUIT)).json();
    expect(cuerpo.vinculo).toEqual({ id: 55, estado: "SUSPENDIDO", motivoEstado: "Deuda vencida" });
    expect(prisma.vinculoComercial.findUnique).toHaveBeenCalledWith({
      where: {
        ProveedorTenantId_TiendaTenantId: {
          ProveedorTenantId: BigInt(PROVEEDOR),
          TiendaTenantId: BigInt(TIENDA),
        },
      },
      select: { Id: true, Estado: true, MotivoEstado: true },
    });
  });

  it("si no hay un proveedor con ese CUIT (otra tienda, CUIT inválido) responde { proveedor: null }", async () => {
    vi.mocked(buscarProveedorPorCuit).mockResolvedValue(null);
    const res = await buscar("20-11111111-2");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ proveedor: null });
    expect(perfilPublicoProveedor).not.toHaveBeenCalled();
  });

  it("si el proveedor encontrado es la propia tienda responde { proveedor: null }", async () => {
    vi.mocked(buscarProveedorPorCuit).mockResolvedValue(TIENDA);
    expect(await (await buscar(CUIT)).json()).toEqual({ proveedor: null });
    expect(perfilPublicoProveedor).not.toHaveBeenCalled();
  });

  it("si el comercio ya no tiene perfil público responde { proveedor: null }", async () => {
    vi.mocked(perfilPublicoProveedor).mockResolvedValue(null);
    expect(await (await buscar(CUIT)).json()).toEqual({ proveedor: null });
  });

  it("sin el parámetro cuit responde 400", async () => {
    const res = await buscar();
    expect(res.status).toBe(400);
    expect(buscarProveedorPorCuit).not.toHaveBeenCalled();
  });
});

describe("límite de búsqueda (PD7)", () => {
  it("consume busquedaCuit por usuario", async () => {
    await buscar(CUIT);
    expect(assertDentroDelLimite).toHaveBeenCalledWith(
      LIMITES_API.busquedaCuit,
      "11",
      expect.any(String),
    );
  });

  it("al superarlo responde 429 con Retry-After y no busca", async () => {
    vi.mocked(assertDentroDelLimite).mockRejectedValue(
      createError.tooManyRequests("Demasiadas búsquedas de proveedores", 42),
    );
    const res = await buscar(CUIT);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(buscarProveedorPorCuit).not.toHaveBeenCalled();
  });
});
