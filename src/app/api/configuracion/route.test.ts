/**
 * Tests para la API de configuración (GET y PUT).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
const tx = vi.hoisted(() => ({
  tenant: { update: vi.fn() },
  configuracion: { create: vi.fn(), update: vi.fn() },
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: {
      findFirst: vi.fn(),
    },
    tenant: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((err: unknown) => {
    const msg = err instanceof PermisoError ? err.message : "Error interno";
    const status = err instanceof PermisoError ? err.status : 500;
    return new Response(JSON.stringify({ error: msg }), { status });
  }),
}));

describe("GET /api/configuracion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      Cuit: "20123456789",
      Direccion: "Calle 123",
      LocalidadId: 1,
    } as any);
  });

  it("retorna 401 cuando no hay tenantId", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: null } as any);
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(401);
    expect(data.error).toBeDefined();
  });

  it("retorna 404 cuando no hay configuración", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("encontrada");
  });

  it("retorna 200 con configuración", async () => {
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.configuracion).toBeDefined();
    expect(data.configuracion.razonSocial).toBe("Empresa Test");
  });
});

describe("PUT /api/configuracion — perfil del negocio en una sola transacción", () => {
  const perfil = {
    razonSocial: "Empresa Test",
    cuit: "20123456789",
    direccion: "Calle 123",
    localidadId: 5,
  };
  const pedido = (body: object) =>
    PUT(
      new NextRequest("http://localhost:3000/api/configuracion", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
    } as any);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
    });
  });

  it("guarda el nombre y el dominio del comercio dentro de la transacción", async () => {
    const res = await pedido({
      ...perfil,
      tenant: { nombre: "  Mi Kiosco ", dominio: "" },
    });
    expect(res.status).toBe(200);
    expect(tx.tenant.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { Nombre: "Mi Kiosco", Dominio: null },
    });
    expect(tx.configuracion.update).toHaveBeenCalled();
  });

  it("sin localidad no guarda nada, tampoco el nombre del comercio", async () => {
    const res = await pedido({
      ...perfil,
      localidadId: null,
      tenant: { nombre: "Otro nombre", dominio: "" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("localidad");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("dominio de otro comercio → 409 sin guardar", async () => {
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue({ Id: BigInt(2) } as any);
    const res = await pedido({
      ...perfil,
      tenant: { nombre: "Mi Kiosco", dominio: "kiosco.com" },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ese dominio ya lo usa otro comercio");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("nombre del comercio vacío → 400", async () => {
    const res = await pedido({ ...perfil, tenant: { nombre: "  " } });
    expect(res.status).toBe(400);
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("sin datos del comercio solo guarda la configuración", async () => {
    const res = await pedido(perfil);
    expect(res.status).toBe(200);
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.configuracion.update).toHaveBeenCalled();
  });
});
