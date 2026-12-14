/**
 * Tests para getAuthUser (wrapper deprecado) y invalidateUserCache.
 * getAuthContext requiere muchos mocks (cookies, Supabase, requestContext).
 * Probamos el wrapper getAuthUser que maneja errores y las funciones de invalidación.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getAuthUser,
  getAuthContext,
  invalidateUserCache,
  invalidateBranchCache,
  type AuthContext,
} from "./getAuthUser";
import { getRequestAuthContext } from "./requestContext";
import { getSupabaseServerClient } from "@/lib/supabase/serverClient";
import prisma from "@/DB/prisma";

vi.mock("./requestContext", () => ({
  getRequestAuthContext: vi.fn().mockReturnValue(null),
  setRequestAuthContext: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: vi.fn().mockReturnValue(null),
  }),
}));
vi.mock("@/lib/supabase/serverClient", () => ({
  getSupabaseServerClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
    },
  }),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    tenant: { findUnique: vi.fn() },
    usuarioSucursal: { count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

describe("getAuthUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna error 401 cuando no hay usuario autenticado", async () => {
    const result = await getAuthUser(false);
    expect(result.user).toBeNull();
    expect(result.tenantId).toBeNull();
    expect(result.error).not.toBeNull();
    expect(result.error?.status).toBe(401);
  });
});

describe("invalidateUserCache", () => {
  it("no lanza error al invalidar (limpia caches internos)", () => {
    expect(() => invalidateUserCache("auth-1")).not.toThrow();
    expect(() => invalidateUserCache("auth-1", 1)).not.toThrow();
  });
});

describe("invalidateBranchCache", () => {
  it("no lanza error al invalidar", () => {
    expect(() => invalidateBranchCache(1)).not.toThrow();
  });
});

describe("getAuthContext: tipoComercio", () => {
  // Cada test usa un tenant distinto: las cachés internas duran 30 s.
  let siguienteTenant = 100;

  /** Arma sesión (Supabase) y base (usuario + tenant) para un tenant nuevo. */
  function preparar(opts: {
    tipo?: string | null;
    perfil?: "ADMINISTRADOR" | "SUPERADMIN" | "EMPLEADO";
  }) {
    const tenantId = siguienteTenant++;
    const user = {
      id: `auth-${tenantId}`,
      app_metadata: { tenant_id: tenantId, permissions: [] },
    };
    vi.mocked(getSupabaseServerClient).mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }) },
    } as never);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: BigInt(7),
      EstaBloqueado: false,
      PerfilUsuario: [{ Perfiles: { Tipo: opts.perfil ?? "ADMINISTRADOR" } }],
    } as never);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      EstaActivo: true,
      FechaVencimiento: null,
      Tipo: opts.tipo === undefined ? "TIENDA" : opts.tipo,
    } as never);
    return tenantId;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequestAuthContext).mockReturnValue(undefined);
  });

  it("sin la opción devuelve el tipo en el contexto y no rechaza (TIENDA)", async () => {
    preparar({ tipo: "TIENDA" });
    const ctx = await getAuthContext();
    expect(ctx.tipoComercio).toBe("TIENDA");
  });

  it("sin la opción un proveedor tampoco se rechaza y el contexto trae PROVEEDOR", async () => {
    preparar({ tipo: "PROVEEDOR" });
    const ctx = await getAuthContext();
    expect(ctx.tipoComercio).toBe("PROVEEDOR");
  });

  it("pide PROVEEDOR y el comercio es proveedor: pasa", async () => {
    preparar({ tipo: "PROVEEDOR" });
    const ctx = await getAuthContext({ tipoComercio: "PROVEEDOR" });
    expect(ctx.tipoComercio).toBe("PROVEEDOR");
  });

  it("pide TIENDA y el comercio es tienda: pasa", async () => {
    preparar({ tipo: "TIENDA" });
    const ctx = await getAuthContext({ tipoComercio: "TIENDA" });
    expect(ctx.tipoComercio).toBe("TIENDA");
  });

  it("pide PROVEEDOR y el comercio es tienda: 403 'solo para proveedores'", async () => {
    preparar({ tipo: "TIENDA" });
    await expect(getAuthContext({ tipoComercio: "PROVEEDOR" })).rejects.toMatchObject({
      statusCode: 403,
      message: "Esta función es solo para proveedores",
    });
  });

  it("pide TIENDA y el comercio es proveedor: 403 'solo para tiendas'", async () => {
    preparar({ tipo: "PROVEEDOR" });
    await expect(getAuthContext({ tipoComercio: "TIENDA" })).rejects.toMatchObject({
      statusCode: 403,
      message: "Esta función es solo para tiendas",
    });
  });

  it("el superadmin de una tienda pidiendo PROVEEDOR recibe 403 (no hereda el bypass)", async () => {
    preparar({ tipo: "TIENDA", perfil: "SUPERADMIN" });
    await expect(getAuthContext({ tipoComercio: "PROVEEDOR" })).rejects.toMatchObject({
      statusCode: 403,
      message: "Esta función es solo para proveedores",
    });
  });

  it("el superadmin de un proveedor pidiendo PROVEEDOR pasa", async () => {
    preparar({ tipo: "PROVEEDOR", perfil: "SUPERADMIN" });
    const ctx = await getAuthContext({ tipoComercio: "PROVEEDOR" });
    expect(ctx.isSuperAdmin).toBe(true);
    expect(ctx.tipoComercio).toBe("PROVEEDOR");
  });

  it("un tipo nulo o desconocido en la base cuenta como TIENDA", async () => {
    preparar({ tipo: null });
    expect((await getAuthContext()).tipoComercio).toBe("TIENDA");
    preparar({ tipo: "OTRO" });
    expect((await getAuthContext()).tipoComercio).toBe("TIENDA");
  });

  it("el tipo sale de la misma consulta cacheada: una sola lectura del tenant en dos llamadas", async () => {
    preparar({ tipo: "PROVEEDOR" });
    await getAuthContext({ tipoComercio: "PROVEEDOR" });
    await getAuthContext({ tipoComercio: "PROVEEDOR" });
    expect(prisma.tenant.findUnique).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.tenant.findUnique).mock.calls[0][0]).toMatchObject({
      select: { Tipo: true },
    });
  });

  it("el contexto cacheado de la request respeta tipoComercio", async () => {
    const cacheado = {
      isSuperAdmin: false,
      isAdministrador: true,
      permissions: [],
      tipoComercio: "TIENDA",
    } as unknown as AuthContext;
    vi.mocked(getRequestAuthContext).mockReturnValue(cacheado);

    await expect(getAuthContext({ tipoComercio: "PROVEEDOR" })).rejects.toMatchObject({
      statusCode: 403,
      message: "Esta función es solo para proveedores",
    });
    await expect(getAuthContext({ tipoComercio: "TIENDA" })).resolves.toBe(cacheado);
    // Sin la opción, igual que antes
    await expect(getAuthContext()).resolves.toBe(cacheado);
    expect(prisma.tenant.findUnique).not.toHaveBeenCalled();
  });

  it("el contexto cacheado de un superadmin tampoco saltea el tipo", async () => {
    vi.mocked(getRequestAuthContext).mockReturnValue({
      isSuperAdmin: true,
      isAdministrador: false,
      permissions: [],
      tipoComercio: "TIENDA",
    } as unknown as AuthContext);
    await expect(getAuthContext({ tipoComercio: "PROVEEDOR" })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("la suscripción bloqueada se rechaza igual que antes, con o sin tipo", async () => {
    preparar({ tipo: "TIENDA" });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      EstaActivo: false,
      FechaVencimiento: null,
      Tipo: "TIENDA",
    } as never);
    await expect(getAuthContext({ tipoComercio: "TIENDA" })).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringContaining("desactivado"),
    });
    // permitirSuscripcionBloqueada sigue dejando pasar
    preparar({ tipo: "TIENDA" });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      EstaActivo: false,
      FechaVencimiento: null,
      Tipo: "TIENDA",
    } as never);
    const ctx = await getAuthContext({ permitirSuscripcionBloqueada: true });
    expect(ctx.tipoComercio).toBe("TIENDA");
  });
});
