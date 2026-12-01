/**
 * Tests para la API de sucursal por ID (GET, PATCH).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { assertDentroDeLimite } from "@/lib/planes/features";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    sucursal: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    caja: { count: vi.fn() },
  },
}));
vi.mock("@/lib/planes/features", () => ({ assertDentroDeLimite: vi.fn() }));
describe("GET /api/sucursales/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 403 si no tiene permiso EMPLEADOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales/1");
    const res = await GET(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 404 cuando la sucursal no existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/sucursales/999");
    const res = await GET(req, { params: Promise.resolve({ id: "999" }) });
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("Sucursal");
  });

  it("retorna 200 con sucursal cuando existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Sucursal Central",
      Direccion: "Calle 1",
      Telefono: "123",
      EsPrincipal: true,
      EstaActiva: true,
      FechaCreacion: new Date(),
      UsuariosSucursales: [],
      _count: { Cajas: 2, Comprobantes: 100 },
    } as any);
    const req = new NextRequest("http://localhost:3000/api/sucursales/1");
    const res = await GET(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.sucursal).toBeDefined();
    expect(data.sucursal.nombre).toBe("Sucursal Central");
    expect(data.sucursal.Id).toBe(1);
  });
});

describe("PATCH /api/sucursales/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales/1", {
      method: "PATCH",
      body: JSON.stringify({ nombre: "Nueva Sucursal" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "1" }) });
    expect(res.status).toBe(403);
  });

  it("retorna 200 con sucursal actualizada cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.sucursal.findFirst)
      .mockResolvedValueOnce({
        Id: BigInt(1),
        Nombre: "Vieja",
        EsPrincipal: false,
      } as any)
      .mockResolvedValueOnce(null); // nombreDuplicado check
    vi.mocked(prisma.sucursal.update).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Sucursal Editada",
      Direccion: "Nueva Calle",
      EsPrincipal: false,
      EstaActiva: true,
      FechaCreacion: new Date(),
    } as any);
    const req = new NextRequest("http://localhost:3000/api/sucursales/1", {
      method: "PATCH",
      body: JSON.stringify({ nombre: "Sucursal Editada", direccion: "Nueva Calle" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.sucursal.nombre).toBe("Sucursal Editada");
  });
});

describe("PATCH /api/sucursales/[id] — activar y desactivar", () => {
  const auth = {
    tenantId: 1,
    usuarioId: 1,
    user: {} as any,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["sucursales"],
  };
  const actualizada = {
    Id: 2n,
    Nombre: "Norte",
    Direccion: null,
    EsPrincipal: false,
    EstaActiva: false,
    FechaCreacion: new Date(),
  };
  const pedido = (body: object) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "2" }) },
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.sucursal.update).mockResolvedValue(actualizada as any);
  });

  it("no deja desactivar la sucursal principal", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Central", EsPrincipal: true, EstaActiva: true,
    } as any);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("principal");
    expect(prisma.sucursal.update).not.toHaveBeenCalled();
  });

  it("no deja desactivar una sucursal con la caja abierta", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true,
    } as any);
    vi.mocked(prisma.caja.count).mockResolvedValue(1);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("caja abierta");
  });

  it("desactiva una sucursal secundaria sin caja abierta", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true,
    } as any);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(200);
    expect(assertDentroDeLimite).not.toHaveBeenCalled();
  });

  it("reactivar respeta el límite de sucursales del plan", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: false,
    } as any);
    await pedido({ estaActiva: true });
    expect(assertDentroDeLimite).toHaveBeenCalledWith(1, "sucursales");
  });
});
