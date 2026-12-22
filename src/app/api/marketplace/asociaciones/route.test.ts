/**
 * Tests de GET/PATCH/DELETE /api/marketplace/asociaciones (SPEC-PROV-009, §5.2, D13, R4, R5).
 * getAuthContext, Prisma y el dominio de asociaciones se mockean; Zod y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import {
  actualizarAsociacion,
  borrarAsociacion,
  listarAsociaciones,
} from "@/lib/marketplace/recepcion/asociaciones";
import { DELETE, GET, PATCH } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: {} }));
vi.mock("@/lib/marketplace/recepcion/asociaciones", () => ({
  listarAsociaciones: vi.fn(),
  actualizarAsociacion: vi.fn(),
  borrarAsociacion: vi.fn(),
}));

const URL = "http://localhost/api/marketplace/asociaciones";
const TIENDA = 7;
const CTX = { tenantId: TIENDA, usuarioId: 3, sucursalId: 5, tipoComercio: "TIENDA" };

const getReq = (qs = "") => new NextRequest(`${URL}${qs}`);
const enviar = (metodo: "PATCH" | "DELETE", body?: unknown, qs = "") =>
  new NextRequest(`${URL}${qs}`, {
    method: metodo,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

function conPermisosFaltantes(...faltan: string[]) {
  vi.mocked(getAuthContext).mockImplementation((async (opciones: { permission?: string }) => {
    if (opciones.permission && faltan.includes(opciones.permission)) {
      throw new PermisoError(`Permiso denegado: ${opciones.permission}`, 403);
    }
    return CTX;
  }) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  conPermisosFaltantes();
});

describe("GET /api/marketplace/asociaciones", () => {
  const lista = {
    data: [{ id: 1, factor: 12 }],
    pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
  };

  it("403 sin marketplace:get", async () => {
    conPermisosFaltantes(GET_PERMISSIONS.MARKETPLACE);
    const res = await GET(getReq());
    expect(res.status).toBe(403);
    expect(listarAsociaciones).not.toHaveBeenCalled();
  });

  it("pide marketplace:get con tipoComercio TIENDA", async () => {
    vi.mocked(listarAsociaciones).mockResolvedValue(lista as never);
    await GET(getReq());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("devuelve { data, pagination } con la tienda de la sesión y los valores por defecto", async () => {
    vi.mocked(listarAsociaciones).mockResolvedValue(lista as never);

    const res = await GET(getReq());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(lista);
    expect(listarAsociaciones).toHaveBeenCalledWith(prisma, {
      tenantId: TIENDA,
      q: undefined,
      page: 1,
      limit: 10,
      sortBy: undefined,
      sortOrder: undefined,
      proveedorTenantId: undefined,
    });
  });

  it("pasa la búsqueda, la paginación, el orden y el proveedor", async () => {
    vi.mocked(listarAsociaciones).mockResolvedValue(lista as never);
    await GET(getReq("?q=gaseosa&page=2&limit=25&sortBy=factor&sortOrder=desc&proveedorTenantId=9"));
    expect(listarAsociaciones).toHaveBeenCalledWith(prisma, {
      tenantId: TIENDA,
      q: "gaseosa",
      page: 2,
      limit: 25,
      sortBy: "factor",
      sortOrder: "desc",
      proveedorTenantId: 9,
    });
  });

  it("el tenantId de la query nunca se usa: el comercio es el de la sesión", async () => {
    vi.mocked(listarAsociaciones).mockResolvedValue(lista as never);
    await GET(getReq("?tenantId=99"));
    expect(listarAsociaciones).toHaveBeenCalledWith(prisma, expect.objectContaining({ tenantId: TIENDA }));
  });

  it.each([
    ["page cero", "?page=0"],
    ["limit enorme", "?limit=1000"],
    ["orden inválido", "?sortOrder=raro"],
    ["proveedor inválido", "?proveedorTenantId=abc"],
  ])("400 con %s", async (_nombre, qs) => {
    const res = await GET(getReq(qs));
    expect(res.status).toBe(400);
    expect(listarAsociaciones).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/marketplace/asociaciones", () => {
  it("403 sin marketplace:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.MARKETPLACE);
    const res = await PATCH(enviar("PATCH", { Id: 1, factor: 6 }));
    expect(res.status).toBe(403);
    expect(actualizarAsociacion).not.toHaveBeenCalled();
  });

  it("pide marketplace:set con tipoComercio TIENDA", async () => {
    vi.mocked(actualizarAsociacion).mockResolvedValue({ id: 1 } as never);
    await PATCH(enviar("PATCH", { Id: 1, factor: 6 }));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("cambia el factor y el artículo con la tienda de la sesión", async () => {
    const actualizada = { id: 1, articuloId: 50, factor: 6 };
    vi.mocked(actualizarAsociacion).mockResolvedValue(actualizada as never);

    const res = await PATCH(enviar("PATCH", { Id: 1, articuloId: 50, factor: 6 }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(actualizada);
    expect(actualizarAsociacion).toHaveBeenCalledWith({ tenantId: TIENDA, id: 1, articuloId: 50, factor: 6 });
  });

  it("el tenant del body nunca se usa (se rechaza)", async () => {
    const res = await PATCH(enviar("PATCH", { Id: 1, factor: 6, tenantId: 99 }));
    expect(res.status).toBe(400);
    expect(actualizarAsociacion).not.toHaveBeenCalled();
  });

  it.each([
    ["sin Id", { factor: 6 }],
    ["sin nada para cambiar", { Id: 1 }],
    ["factor en cero", { Id: 1, factor: 0 }],
    ["factor negativo", { Id: 1, factor: -2 }],
    ["artículo inválido", { Id: 1, articuloId: "x" }],
    ["JSON roto", "{no es json"],
  ])("400 con %s", async (_nombre, body) => {
    const res = await PATCH(enviar("PATCH", body));
    expect(res.status).toBe(400);
    expect(actualizarAsociacion).not.toHaveBeenCalled();
  });

  it("propaga el 400 de un artículo inactivo, de otra tienda o combo (R5)", async () => {
    vi.mocked(actualizarAsociacion).mockRejectedValue(createError.validation("El artículo no existe o está inactivo"));
    const res = await PATCH(enviar("PATCH", { Id: 1, articuloId: 50 }));
    expect(res.status).toBe(400);
  });

  it("404 de una asociación de otra tienda", async () => {
    vi.mocked(actualizarAsociacion).mockRejectedValue(createError.notFound("Asociación no encontrada"));
    const res = await PATCH(enviar("PATCH", { Id: 999, factor: 2 }));
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/marketplace/asociaciones", () => {
  it("403 sin marketplace:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.MARKETPLACE);
    const res = await DELETE(enviar("DELETE", undefined, "?Id=1"));
    expect(res.status).toBe(403);
    expect(borrarAsociacion).not.toHaveBeenCalled();
  });

  it("pide marketplace:set con tipoComercio TIENDA", async () => {
    vi.mocked(borrarAsociacion).mockResolvedValue({ id: 1 });
    await DELETE(enviar("DELETE", undefined, "?Id=1"));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.MARKETPLACE, tipoComercio: "TIENDA" }),
    );
  });

  it("borra con la tienda de la sesión", async () => {
    vi.mocked(borrarAsociacion).mockResolvedValue({ id: 1 });

    const res = await DELETE(enviar("DELETE", undefined, "?Id=1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, Id: 1 });
    expect(borrarAsociacion).toHaveBeenCalledWith({ tenantId: TIENDA, id: 1 });
  });

  it.each([
    ["sin Id", ""],
    ["Id inválido", "?Id=abc"],
    ["Id en cero", "?Id=0"],
  ])("400 con %s", async (_nombre, qs) => {
    const res = await DELETE(enviar("DELETE", undefined, qs));
    expect(res.status).toBe(400);
    expect(borrarAsociacion).not.toHaveBeenCalled();
  });

  it("404 de una asociación de otra tienda o inexistente", async () => {
    vi.mocked(borrarAsociacion).mockRejectedValue(createError.notFound("Asociación no encontrada"));
    const res = await DELETE(enviar("DELETE", undefined, "?Id=999"));
    expect(res.status).toBe(404);
  });
});
