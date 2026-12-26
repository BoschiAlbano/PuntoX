/**
 * Tests para la API de tenants admin (GET, PATCH, DELETE).
 * Requiere SuperAdmin.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    tenant: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
      delete: vi.fn(),
    },
    planSaaS: {
      findUnique: vi.fn(),
    },
    perfiles: {
      findMany: vi.fn(),
    },
    usuario: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({
    auth: { admin: { deleteUser: vi.fn() } },
  })),
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((error: unknown) => {
    const msg = error instanceof PermisoError ? error.message : "Error interno";
    const status = error instanceof PermisoError ? error.status : 500;
    return new Response(JSON.stringify({ error: msg }), { status });
  }),
}));

describe("GET /api/admin/tenants", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 cuando no es superadmin", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: [],
    });
    const req = new NextRequest("http://localhost:3000/api/admin/tenants");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBe("No autorizado");
  });

  it("retorna 200 con lista de tenants cuando es superadmin", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    vi.mocked(prisma.tenant.count).mockResolvedValue(1);
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Nombre: "Tenant 1",
        Dominio: "tenant1",
        EstaActivo: true,
        OnboardingCompleto: true,
        PlanId: BigInt(1),
        Plan: { Nombre: "Base" },
        Configuraciones: [{ Email: "test@test.com", RazonSocial: "Test" }],
        Usuarios: [],
        _count: { Usuarios: 0 },
      },
    ] as any);
    vi.mocked(prisma.perfiles.findMany).mockResolvedValue([]);
    const req = new NextRequest("http://localhost:3000/api/admin/tenants");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.tenants).toBeDefined();
    expect(Array.isArray(data.tenants)).toBe(true);
    expect(data.totals).toBeDefined();
  });
});

describe("PATCH /api/admin/tenants", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 cuando no es superadmin", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: [],
    });
    const req = new NextRequest("http://localhost:3000/api/admin/tenants", {
      method: "PATCH",
      body: JSON.stringify({ tenantId: 1, action: "activate" }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBe("No autorizado");
  });

  it("retorna 400 cuando falta tenantId o action", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    const req = new NextRequest("http://localhost:3000/api/admin/tenants", {
      method: "PATCH",
      body: JSON.stringify({ tenantId: 1 }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("requeridos");
  });

  it("retorna 200 con success y tenant cuando se actualiza correctamente", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      FechaVencimiento: null,
      PlanId: BigInt(1),
      Plan: { Nombre: "Base" },
    } as any);
    vi.mocked(prisma.tenant.update).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Tenant 1",
      EstaActivo: true,
      OnboardingCompleto: true,
    } as any);
    const req = new NextRequest("http://localhost:3000/api/admin/tenants", {
      method: "PATCH",
      body: JSON.stringify({ tenantId: 1, action: "activate" }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.tenant).toBeDefined();
  });
});

describe("GET /api/admin/tenants - tipo de comercio", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.count).mockResolvedValue(1);
    vi.mocked(prisma.perfiles.findMany).mockResolvedValue([]);
  });

  const fila = (Tipo: string) => ({
    Id: 1n,
    Nombre: "T",
    Dominio: null,
    EstaActivo: true,
    OnboardingCompleto: true,
    Tipo,
    PlanId: 1n,
    FechaVencimiento: null,
    Plan: { Nombre: "Base" },
    Configuraciones: [],
    Usuarios: [],
    _count: { Usuarios: 0 },
  });

  it("devuelve el tipo de cada comercio y lo pide en el select", async () => {
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([fila("PROVEEDOR")] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/admin/tenants"));
    const data = await res.json();
    expect(data.tenants[0].tipo).toBe("PROVEEDOR");
    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.select).toMatchObject({ Tipo: true });
  });

  it("?tipo=PROVEEDOR filtra en el where, tanto el listado como el total", async () => {
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([fila("PROVEEDOR")] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/admin/tenants?tipo=PROVEEDOR"));
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.tenant.count).mock.calls[0][0]).toEqual({ where: { Tipo: "PROVEEDOR" } });
    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where).toEqual({ Tipo: "PROVEEDOR" });
  });

  it("sin ?tipo= no filtra por tipo", async () => {
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([] as any);
    await GET(new NextRequest("http://localhost:3000/api/admin/tenants"));
    expect(vi.mocked(prisma.tenant.count).mock.calls[0][0]).toEqual({ where: {} });
  });

  it("un tipo inválido responde 400 sin consultar", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/admin/tenants?tipo=OTRO"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Tipo de comercio inválido");
    expect(prisma.tenant.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/tenants - verificación", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.count).mockResolvedValue(1);
    vi.mocked(prisma.perfiles.findMany).mockResolvedValue([]);
  });

  const fila = (PerfilProveedor: unknown) => ({
    Id: 1n,
    Nombre: "T",
    Dominio: null,
    EstaActivo: true,
    OnboardingCompleto: true,
    Tipo: "PROVEEDOR",
    PlanId: 1n,
    FechaVencimiento: null,
    Plan: { Nombre: "Base" },
    Configuraciones: [],
    Usuarios: [],
    PerfilProveedor,
    _count: { Usuarios: 0 },
  });

  it("?verificacion=pendientes filtra en el where del listado y del total, antes de paginar", async () => {
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([fila({ EstadoVerificacion: "PENDIENTE" })] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/admin/tenants?verificacion=pendientes"));
    expect(res.status).toBe(200);
    const where = { PerfilProveedor: { is: { EstadoVerificacion: "PENDIENTE" } } };
    expect(vi.mocked(prisma.tenant.count).mock.calls[0][0]).toEqual({ where });
    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.where).toEqual(where);
  });

  it("un valor inválido de verificacion responde 400 sin consultar", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/admin/tenants?verificacion=otra"));
    expect(res.status).toBe(400);
    expect(prisma.tenant.findMany).not.toHaveBeenCalled();
  });

  it("marca verificado solo al VERIFICADO; una tienda queda sin estado", async () => {
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([
      fila({ EstadoVerificacion: "VERIFICADO" }),
      fila({ EstadoVerificacion: "PENDIENTE" }),
      fila(null),
    ] as any);
    const data = await (await GET(new NextRequest("http://localhost:3000/api/admin/tenants"))).json();
    expect(data.tenants.map((t: any) => t.verificado)).toEqual([true, false, false]);
    expect(data.tenants.map((t: any) => t.estadoVerificacion)).toEqual(["VERIFICADO", "PENDIENTE", null]);
    expect(vi.mocked(prisma.tenant.findMany).mock.calls[0][0]?.select).toMatchObject({
      PerfilProveedor: { select: { EstadoVerificacion: true } },
    });
  });
});

describe("PATCH /api/admin/tenants - changePlan por tipo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.update).mockResolvedValue({ Id: 1n, Nombre: "T", EstaActivo: true } as any);
  });

  const cambiar = (tipoTenant: string, tipoPlan: string | null, extra: object = {}) => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      FechaVencimiento: null,
      PlanId: 1n,
      Tipo: tipoTenant,
      Plan: { Nombre: "Base" },
    } as any);
    vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({
      Id: 5n,
      Nombre: "Plan X",
      TipoComercio: tipoPlan,
    } as any);
    return PATCH(
      new NextRequest("http://localhost:3000/api/admin/tenants", {
        method: "PATCH",
        body: JSON.stringify({ tenantId: 1, action: "changePlan", planId: 5, ...extra }),
      }),
    );
  };

  it("rechaza el Plan Proveedor para una tienda y el plan no cambia", async () => {
    const res = await cambiar("TIENDA", "PROVEEDOR");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Ese plan es para proveedores");
    expect(prisma.tenant.update).not.toHaveBeenCalled();
  });

  it("rechaza un plan de tiendas para un proveedor", async () => {
    const res = await cambiar("PROVEEDOR", "TIENDA");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Ese plan es para tiendas");
    expect(prisma.tenant.update).not.toHaveBeenCalled();
  });

  it("un plan sin tipo sirve para un proveedor", async () => {
    const res = await cambiar("PROVEEDOR", null);
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.tenant.update).mock.calls[0][0].data).toMatchObject({ PlanId: 5n });
  });

  it("un plan del mismo tipo se guarda", async () => {
    const res = await cambiar("PROVEEDOR", "PROVEEDOR");
    expect(res.status).toBe(200);
  });

  it("R1: aunque el body traiga un tipo, nunca se modifica el Tipo", async () => {
    await cambiar("TIENDA", null, { tipo: "PROVEEDOR", Tipo: "PROVEEDOR" });
    const data = vi.mocked(prisma.tenant.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("Tipo");
    expect(data).not.toHaveProperty("tipo");
  });

  it.each(["activate", "deactivate", "completeOnboarding", "renovar"])(
    "R1: la acción %s tampoco toca el Tipo aunque el body lo traiga",
    async (action) => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        FechaVencimiento: null,
        PlanId: 1n,
        Tipo: "TIENDA",
        Plan: { Nombre: "Base" },
      } as any);
      await PATCH(
        new NextRequest("http://localhost:3000/api/admin/tenants", {
          method: "PATCH",
          body: JSON.stringify({ tenantId: 1, action, tipo: "PROVEEDOR", Tipo: "PROVEEDOR" }),
        }),
      );
      const data = vi.mocked(prisma.tenant.update).mock.calls[0][0].data as Record<string, unknown>;
      expect(data).not.toHaveProperty("Tipo");
      expect(data).not.toHaveProperty("tipo");
    },
  );
});

describe("PATCH /api/admin/tenants - renovar", () => {
  const DIA = 24 * 60 * 60 * 1000;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, isSuperAdmin: true } as any);
    vi.mocked(prisma.tenant.update).mockResolvedValue({ Id: 1n, Nombre: "T", EstaActivo: true } as any);
  });

  const renovar = async (vencimiento: Date | null) => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      FechaVencimiento: vencimiento,
      PlanId: 2n,
      Plan: { Nombre: "Plan Básico" },
    } as any);
    await PATCH(
      new NextRequest("http://localhost:3000/api/admin/tenants", {
        method: "PATCH",
        body: JSON.stringify({ tenantId: 1, action: "renovar" }),
      }),
    );
    return vi.mocked(prisma.tenant.update).mock.calls[0][0].data as {
      FechaVencimiento: Date;
      EstaActivo: boolean;
    };
  };

  it("en la semana de gracia suma 30 días desde el vencimiento (no desde hoy)", async () => {
    const vencio = new Date(Date.now() - 4 * DIA);
    const data = await renovar(vencio);
    expect(data.FechaVencimiento.getTime()).toBe(vencio.getTime() + 30 * DIA);
    expect(data.EstaActivo).toBe(true);
  });

  it("ya bloqueado (pasada la gracia) suma 30 días desde hoy", async () => {
    const antes = Date.now();
    const data = await renovar(new Date(Date.now() - 40 * DIA));
    expect(data.FechaVencimiento.getTime()).toBeGreaterThanOrEqual(antes + 30 * DIA - 1000);
  });
});

describe("DELETE /api/admin/tenants", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 cuando no es superadmin", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: [],
    });
    const req = new NextRequest(
      "http://localhost:3000/api/admin/tenants?id=1",
      {
        method: "DELETE",
      },
    );
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBe("No autorizado");
  });

  it("retorna 400 cuando falta id", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    const req = new NextRequest("http://localhost:3000/api/admin/tenants", {
      method: "DELETE",
    });
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("requerido");
  });

  it("retorna 404 cuando el tenant no existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue(null);
    const req = new NextRequest(
      "http://localhost:3000/api/admin/tenants?id=999",
      {
        method: "DELETE",
      },
    );
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toBe("Tenant no encontrado");
  });

  it("retorna 200 con success y message cuando se elimina correctamente", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: true,
      permissions: [],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Tenant 1",
    } as any);
    vi.mocked(prisma.usuario.findMany).mockResolvedValue([]);
    vi.mocked(prisma.$transaction).mockResolvedValue(undefined);
    const req = new NextRequest(
      "http://localhost:3000/api/admin/tenants?id=1",
      {
        method: "DELETE",
      },
    );
    const res = await DELETE(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.message).toBeDefined();
  });
});
