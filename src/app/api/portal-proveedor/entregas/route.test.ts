/**
 * Tests de "Para entregar" y "Para retirar" (SPEC-PROV-008, D1, D18, §5.2).
 * Se mockean `getAuthContext`, Prisma y `listarParaEntregar`; `handleError` es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { listarParaEntregar } from "@/lib/entregas/carga";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { marca: "prisma" } }));
vi.mock("@/lib/entregas/carga", () => ({ listarParaEntregar: vi.fn() }));

const BASE = "http://localhost:3000/api/portal-proveedor/entregas";
const TENANT = 7;

const PAGINA_VACIA = {
  data: [],
  pagination: { page: 1, limit: 20, total: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
};

function req(query = "") {
  return new NextRequest(`${BASE}${query}`);
}

/** Argumentos del primer llamado a `listarParaEntregar`. */
function argsDeLaLista() {
  return vi.mocked(listarParaEntregar).mock.calls[0][1];
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: 1,
    user: {} as never,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["entregas:get"],
  } as never);
  vi.mocked(listarParaEntregar).mockResolvedValue(PAGINA_VACIA);
});

describe("GET /api/portal-proveedor/entregas", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(listarParaEntregar).not.toHaveBeenCalled();
  });

  it("403 si el comercio no es proveedor", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      createError.forbidden("Esta función es solo para proveedores"),
    );
    const res = await GET(req());
    expect(res.status).toBe(403);
  });

  it("pide entregas:get y tipo de comercio PROVEEDOR", async () => {
    await GET(req());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.ENTREGAS, tipoComercio: "PROVEEDOR" }),
    );
    expect(GET_PERMISSIONS.ENTREGAS).toBe("entregas:get");
  });

  it("lista con los valores por defecto y el comercio de la sesión", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(PAGINA_VACIA);
    expect(argsDeLaLista()).toEqual({
      tenantId: BigInt(TENANT),
      filtros: {
        fecha: undefined,
        zonaId: undefined,
        localidadId: undefined,
        clienteId: undefined,
        formaEntrega: undefined,
      },
      page: 1,
      limit: 20,
    });
  });

  it("pasa los filtros a la lista", async () => {
    await GET(
      req("?fecha=2026-12-16&zonaId=3&localidadId=11&clienteId=9&formaEntrega=RETIRO&page=2&limit=50"),
    );
    expect(argsDeLaLista()).toMatchObject({
      filtros: {
        fecha: "2026-12-16",
        zonaId: 3,
        localidadId: 11,
        clienteId: 9,
        formaEntrega: "RETIRO",
      },
      page: 2,
      limit: 50,
    });
  });

  it("un filtro vacío no cuenta como filtro", async () => {
    await GET(req("?zonaId=&fecha=&q="));
    expect(argsDeLaLista().filtros).toMatchObject({ zonaId: undefined, fecha: undefined });
  });

  it("ignora un tenantId que llegue en la query: el comercio es el de la sesión", async () => {
    await GET(req("?tenantId=99"));
    expect(argsDeLaLista().tenantId).toBe(BigInt(TENANT));
  });

  it("400 con una fecha inválida, una forma de entrega inválida o un id inválido", async () => {
    for (const query of ["?fecha=16/12/2026", "?fecha=2026-02-31", "?formaEntrega=OTRA", "?zonaId=abc", "?limit=1000"]) {
      const res = await GET(req(query));
      expect(res.status, query).toBe(400);
    }
    expect(listarParaEntregar).not.toHaveBeenCalled();
  });

  it("devuelve el error del dominio con su status", async () => {
    vi.mocked(listarParaEntregar).mockRejectedValue(createError.internal("falló"));
    const res = await GET(req());
    expect(res.status).toBe(500);
  });
});
