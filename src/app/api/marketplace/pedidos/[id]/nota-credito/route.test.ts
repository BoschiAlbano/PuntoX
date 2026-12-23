/**
 * Tests de POST /api/marketplace/pedidos/[id]/nota-credito (SPEC-PROV-009, §5.2, D16, D24, R4, R11).
 * getAuthContext, Prisma y `registrarNcPendiente` se mockean; Zod, la sesión y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { registrarNcPendiente } from "@/lib/marketplace/recepcion/pendientes";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { usuario: { findFirst: vi.fn() } } }));
vi.mock("@/lib/marketplace/recepcion/pendientes", () => ({ registrarNcPendiente: vi.fn() }));

const URL = "http://localhost/api/marketplace/pedidos/100/nota-credito";
const TIENDA = 7;
const USUARIO = 3;
const SUCURSAL = 5;
const CTX = { tenantId: TIENDA, usuarioId: USUARIO, sucursalId: SUCURSAL, tipoComercio: "TIENDA" };
const params = (id = "100") => ({ params: Promise.resolve({ id }) });
const postReq = (body: unknown) =>
  new NextRequest(URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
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
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    EmpleadoId: 11n,
    Sucursales: [{ SucursalId: 5n }],
  } as never);
  vi.mocked(registrarNcPendiente).mockResolvedValue({ comprobanteId: 901, total: 12000 } as never);
});

describe("POST /api/marketplace/pedidos/[id]/nota-credito", () => {
  it("403 sin marketplace:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.MARKETPLACE);
    const res = await POST(postReq({ ncId: 40 }), params());
    expect(res.status).toBe(403);
    expect(registrarNcPendiente).not.toHaveBeenCalled();
  });

  it("403 sin compras:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.COMPRAS);
    const res = await POST(postReq({ ncId: 40 }), params());
    expect(res.status).toBe(403);
    expect(registrarNcPendiente).not.toHaveBeenCalled();
  });

  it("exige tipoComercio TIENDA", async () => {
    await POST(postReq({ ncId: 40 }), params());
    for (const [opciones] of vi.mocked(getAuthContext).mock.calls) {
      expect(opciones).toMatchObject({ tipoComercio: "TIENDA" });
    }
  });

  it("registra la NC con la tienda, el empleado y la sucursal de la sesión (sin pedir caja)", async () => {
    const res = await POST(postReq({ ncId: 40 }), params());

    expect(res.status).toBe(201);
    expect(registrarNcPendiente).toHaveBeenCalledWith({
      tiendaTenantId: TIENDA,
      usuarioId: BigInt(USUARIO),
      empleadoId: 11n,
      sucursalId: BigInt(SUCURSAL),
      pedidoId: 100,
      ncId: 40,
    });
    expect(await res.json()).toEqual({ comprobanteId: 901, total: 12000 });
  });

  it("el tenant del body nunca se usa (se rechaza)", async () => {
    const res = await POST(postReq({ ncId: 40, tenantId: 99 }), params());
    expect(res.status).toBe(400);
    expect(registrarNcPendiente).not.toHaveBeenCalled();
  });

  it.each([
    ["sin ncId", {}],
    ["ncId en cero", { ncId: 0 }],
    ["ncId que no es número", { ncId: "abc" }],
    ["JSON roto", "{no es json"],
  ])("400 con %s", async (_nombre, body) => {
    const res = await POST(postReq(body), params());
    expect(res.status).toBe(400);
    expect(registrarNcPendiente).not.toHaveBeenCalled();
  });

  it("400 con un id de pedido inválido", async () => {
    const res = await POST(postReq({ ncId: 40 }), params("0"));
    expect(res.status).toBe(400);
  });

  it("400 si el usuario no tiene empleado", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ EmpleadoId: null, Sucursales: [] } as never);
    const res = await POST(postReq({ ncId: 40 }), params());
    expect(res.status).toBe(400);
    expect(registrarNcPendiente).not.toHaveBeenCalled();
  });

  it("propaga el 409 si la NC ya está registrada (R11)", async () => {
    vi.mocked(registrarNcPendiente).mockRejectedValue(createError.conflict("Esa nota de crédito ya está registrada"));
    const res = await POST(postReq({ ncId: 40 }), params());
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("Esa nota de crédito ya está registrada");
  });

  it("propaga el 400 de una NC sin artículo asociado", async () => {
    vi.mocked(registrarNcPendiente).mockRejectedValue(createError.validation("Asociá con un artículo tuyo antes"));
    const res = await POST(postReq({ ncId: 40 }), params());
    expect(res.status).toBe(400);
  });

  it("404 de un pedido de otra tienda o una NC que no es del pedido (R4)", async () => {
    vi.mocked(registrarNcPendiente).mockRejectedValue(createError.notFound("Nota de crédito no encontrada"));
    const res = await POST(postReq({ ncId: 777 }), params());
    expect(res.status).toBe(404);
  });
});
