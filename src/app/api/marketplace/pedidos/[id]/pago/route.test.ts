/**
 * Tests de POST /api/marketplace/pedidos/[id]/pago (SPEC-PROV-009, §5.2, D16, D21, R4, R11).
 * getAuthContext, Prisma y `registrarPagoPendiente` se mockean; Zod, la sesión y handleError son reales.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { SET_PERMISSIONS } from "@/lib/constants/permissions";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import { registrarPagoPendiente } from "@/lib/marketplace/recepcion/pendientes";
import { POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { usuario: { findFirst: vi.fn() } } }));
vi.mock("@/lib/marketplace/recepcion/pendientes", () => ({ registrarPagoPendiente: vi.fn() }));

const URL = "http://localhost/api/marketplace/pedidos/100/pago";
const TIENDA = 7;
const USUARIO = 3;
const SUCURSAL = 5;
const CTX = { tenantId: TIENDA, usuarioId: USUARIO, sucursalId: SUCURSAL, tipoComercio: "TIENDA" };
const params = (id = "100") => ({ params: Promise.resolve({ id }) });
const postReq = (body?: unknown) =>
  new NextRequest(URL, {
    method: "POST",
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
  vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
    EmpleadoId: 11n,
    Sucursales: [{ SucursalId: 5n }],
  } as never);
  vi.mocked(registrarPagoPendiente).mockResolvedValue({ comprobanteId: 900, monto: 100000, restante: 0 } as never);
});

describe("POST /api/marketplace/pedidos/[id]/pago", () => {
  it("403 sin marketplace:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.MARKETPLACE);
    const res = await POST(postReq(), params());
    expect(res.status).toBe(403);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it("403 sin compras:set", async () => {
    conPermisosFaltantes(SET_PERMISSIONS.COMPRAS);
    const res = await POST(postReq(), params());
    expect(res.status).toBe(403);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it("exige tipoComercio TIENDA", async () => {
    await POST(postReq(), params());
    for (const [opciones] of vi.mocked(getAuthContext).mock.calls) {
      expect(opciones).toMatchObject({ tipoComercio: "TIENDA" });
    }
  });

  it("sin body paga todo lo pendiente, con la tienda, el empleado y la sucursal activa de la sesión", async () => {
    const res = await POST(postReq(), params());

    expect(res.status).toBe(201);
    expect(registrarPagoPendiente).toHaveBeenCalledWith({
      tiendaTenantId: TIENDA,
      usuarioId: BigInt(USUARIO),
      empleadoId: 11n,
      sucursalId: BigInt(SUCURSAL),
      pedidoId: 100,
      monto: undefined,
      formasPago: undefined,
    });
    expect(await res.json()).toEqual({ comprobanteId: 900, monto: 100000, restante: 0 });
  });

  it("acepta un monto y formas de pago", async () => {
    const formasPago = [{ tipoPago: 5, monto: 50000 }];
    await POST(postReq({ monto: 50000, formasPago }), params());
    expect(registrarPagoPendiente).toHaveBeenCalledWith(
      expect.objectContaining({ monto: 50000, formasPago, pedidoId: 100 }),
    );
  });

  it("el tenant del body nunca se usa (se rechaza)", async () => {
    const res = await POST(postReq({ tenantId: 99 }), params());
    expect(res.status).toBe(400);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it.each([
    ["monto en cero", { monto: 0 }],
    ["monto negativo", { monto: -5 }],
    ["formas de pago vacías", { formasPago: [] }],
    ["medio de pago inválido", { formasPago: [{ tipoPago: 8, monto: 10 }] }],
    ["JSON roto", "{no es json"],
  ])("400 con %s", async (_nombre, body) => {
    const res = await POST(postReq(body), params());
    expect(res.status).toBe(400);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it("400 con un id de pedido inválido", async () => {
    const res = await POST(postReq(), params("xyz"));
    expect(res.status).toBe(400);
  });

  it("400 si el usuario no tiene empleado", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ EmpleadoId: null, Sucursales: [] } as never);
    const res = await POST(postReq(), params());
    expect(res.status).toBe(400);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it("sin sucursal activa ni por defecto, 400", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...CTX, sucursalId: 0 } as never);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ EmpleadoId: 11n, Sucursales: [] } as never);
    const res = await POST(postReq(), params());
    expect(res.status).toBe(400);
    expect(registrarPagoPendiente).not.toHaveBeenCalled();
  });

  it("propaga el 409 si el pago ya está registrado (R11)", async () => {
    vi.mocked(registrarPagoPendiente).mockRejectedValue(createError.conflict("Ese pago ya está registrado"));
    const res = await POST(postReq(), params());
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("Ese pago ya está registrado");
  });

  it("propaga el error de la caja (sin caja abierta no se registra)", async () => {
    vi.mocked(registrarPagoPendiente).mockRejectedValue(createError.conflict("Abrí la caja para continuar"));
    const res = await POST(postReq(), params());
    expect(res.status).toBe(409);
  });

  it("404 de un pedido de otra tienda (R4)", async () => {
    vi.mocked(registrarPagoPendiente).mockRejectedValue(createError.notFound("Pedido no encontrado"));
    const res = await POST(postReq(), params("999"));
    expect(res.status).toBe(404);
  });
});
