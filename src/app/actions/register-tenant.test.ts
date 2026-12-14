import { describe, it, expect, vi, beforeEach } from "vitest";
import { registerTenant } from "./register-tenant";
import prisma from "@/DB/prisma";
import { getSupabaseServiceClient } from "@/lib/supabase/serviceClient";
import { invitarEmpleado } from "@/lib/empleados/invitacion";

vi.mock("@/lib/requireSuperAdmin", () => ({
  requireSuperAdminServer: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/updateUserPermissions", () => ({
  actualizarPermisosEnJWT: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/empleados/invitacion", () => ({ invitarEmpleado: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({ getSupabaseServiceClient: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    usuario: { findFirst: vi.fn() },
    planSaaS: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const createUser = vi.fn();
const updateUserById = vi.fn();
const deleteUser = vi.fn();

const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  const base = {
    tenantName: "Kiosco Ana",
    adminNombre: "Ana",
    adminApellido: "Paz",
    adminEmail: "ana@kiosco.com",
    adminUsername: "ana.paz",
    planId: "1",
  };
  for (const [k, v] of Object.entries({ ...base, ...campos })) fd.set(k, v);
  return fd;
};

describe("registerTenant", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseServiceClient).mockReturnValue({
      auth: { admin: { createUser, updateUserById, deleteUser } },
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
    // Plan sin tipo (sirve para los dos): el alta de siempre
    vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: null } as any);
    vi.mocked(prisma.$transaction).mockResolvedValue({ Id: 50n } as any);
    updateUserById.mockResolvedValue({ error: null });
    deleteUser.mockResolvedValue({ error: null });
    vi.mocked(invitarEmpleado).mockResolvedValue({ ok: true, user: { id: "auth-inv" } } as any);
    createUser.mockResolvedValue({ data: { user: { id: "auth-pwd" } }, error: null });
  });

  it("invita al dueño por email (sin contraseña) con su usuario y el comercio", async () => {
    const res = await registerTenant(form({ modoAcceso: "invitacion" }));
    expect(res.ok).toBe(true);
    expect(invitarEmpleado).toHaveBeenCalledWith({
      email: "ana@kiosco.com",
      username: "ana.paz",
      comercio: "Kiosco Ana",
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(res.message).toContain("ana@kiosco.com");
    expect(updateUserById).toHaveBeenCalledWith("auth-inv", { app_metadata: { tenantId: "50" } });
  });

  it("con contraseña: crea la cuenta confirmada como antes", async () => {
    const res = await registerTenant(form({ modoAcceso: "password", adminPassword: "secreta123" }));
    expect(res.ok).toBe(true);
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ana@kiosco.com", password: "secreta123", email_confirm: true }),
    );
    expect(invitarEmpleado).not.toHaveBeenCalled();
  });

  it("si se elige contraseña y no se envía, falla la validación", async () => {
    const res = await registerTenant(form({ modoAcceso: "password" }));
    expect(res.ok).toBe(false);
    expect(createUser).not.toHaveBeenCalled();
  });

  it("frena si el nombre de usuario ya existe (en cualquier comercio), antes de crear la cuenta", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
    const res = await registerTenant(form({ modoAcceso: "invitacion" }));
    expect(res).toEqual({
      ok: false,
      error: 'El nombre de usuario "ana.paz" ya está en uso. Elegí otro.',
    });
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Nombre: "ana.paz" } }),
    );
    expect(invitarEmpleado).not.toHaveBeenCalled();
  });

  it("si falla la base, borra la cuenta de Auth (la invitación deja de servir)", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValue(new Error("db caída"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await registerTenant(form({ modoAcceso: "invitacion" }));
    expect(res.ok).toBe(false);
    expect(deleteUser).toHaveBeenCalledWith("auth-inv");
    errorSpy.mockRestore();
  });

  it("sin tipo en el formulario da de alta una tienda (mensaje de siempre)", async () => {
    const res = await registerTenant(form({ modoAcceso: "invitacion" }));
    expect(res.ok).toBe(true);
    expect(res.message).toBe(
      "La tienda fue creada. Le enviamos a ana@kiosco.com un email para que elija su contraseña.",
    );
  });

  describe("tipo de comercio", () => {
    /** Ejecuta el callback de la transacción con un `tx` simulado. */
    const conTx = (plan: Record<string, unknown> | null) => {
      const tx = {
        planSaaS: { findUnique: vi.fn().mockResolvedValue(plan) },
        tenant: {
          create: vi.fn().mockResolvedValue({ Id: 50n }),
          update: vi.fn().mockResolvedValue({}),
        },
        sucursal: { create: vi.fn().mockResolvedValue({ Id: 7n }) },
        localidad: { findFirst: vi.fn().mockResolvedValue({ Id: 1n }) },
        persona: { create: vi.fn().mockResolvedValue({ Id: 9n }) },
        persona_Empleado: { create: vi.fn() },
        persona_Cliente: { create: vi.fn() },
        usuario: { create: vi.fn().mockResolvedValue({ Id: 3n }) },
        usuarioSucursal: { create: vi.fn() },
        condicionIva: { findFirst: vi.fn().mockResolvedValue({ Id: 1n }) },
        perfiles: {
          findFirst: vi.fn().mockResolvedValue({ Id: 4n, Tipo: "ADMINISTRADOR" }),
          create: vi.fn(),
          update: vi.fn(),
        },
        perfilUsuario: { create: vi.fn() },
        perfilProveedor: { create: vi.fn() },
        configuracion: { create: vi.fn() },
      };
      vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
      return tx;
    };

    it("proveedor: crea el tenant con Tipo PROVEEDOR y el perfil con Casa Central de depósito", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: "PROVEEDOR" } as any);
      const tx = conTx({ Nombre: "Plan Proveedor", TipoComercio: "PROVEEDOR" });
      const res = await registerTenant(form({ modoAcceso: "invitacion", tipo: "PROVEEDOR" }));
      expect(res.ok).toBe(true);
      expect(res.message).toContain("El proveedor fue creado");
      expect(tx.tenant.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ Tipo: "PROVEEDOR" }),
      });
      expect(tx.perfilProveedor.create).toHaveBeenCalledWith({
        data: { TenantId: 50n, DepositoPedidosId: 7n },
      });
    });

    it("tienda: se crea con Tipo TIENDA y sin perfil de proveedor", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: "TIENDA" } as any);
      const tx = conTx({ Nombre: "Plan Básico", TipoComercio: "TIENDA" });
      const res = await registerTenant(form({ modoAcceso: "invitacion" }));
      expect(res.ok).toBe(true);
      expect(tx.tenant.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ Tipo: "TIENDA" }),
      });
      expect(tx.perfilProveedor.create).not.toHaveBeenCalled();
    });

    it("un plan sin tipo sirve para un proveedor", async () => {
      const tx = conTx({ Nombre: "Plan Ilimitado", TipoComercio: null });
      const res = await registerTenant(form({ modoAcceso: "invitacion", tipo: "PROVEEDOR" }));
      expect(res.ok).toBe(true);
      expect(tx.perfilProveedor.create).toHaveBeenCalled();
    });

    it("plan de proveedores para una tienda: rechaza antes de crear la cuenta en Auth", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: "PROVEEDOR" } as any);
      const res = await registerTenant(form({ modoAcceso: "invitacion" }));
      expect(res).toEqual({ ok: false, error: "Ese plan es para proveedores" });
      expect(invitarEmpleado).not.toHaveBeenCalled();
      expect(createUser).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("plan de tiendas para un proveedor: rechaza con el mensaje correspondiente", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: "TIENDA" } as any);
      const res = await registerTenant(form({ modoAcceso: "invitacion", tipo: "PROVEEDOR" }));
      expect(res).toEqual({ ok: false, error: "Ese plan es para tiendas" });
      expect(invitarEmpleado).not.toHaveBeenCalled();
    });

    it("plan inexistente: error claro y sin crear la cuenta", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue(null);
      const res = await registerTenant(form({ modoAcceso: "invitacion" }));
      expect(res).toEqual({ ok: false, error: "El plan seleccionado no existe." });
      expect(invitarEmpleado).not.toHaveBeenCalled();
    });

    it("si el plan cambia de tipo entre el chequeo y la transacción, devuelve el mensaje y borra la cuenta de Auth", async () => {
      vi.mocked(prisma.planSaaS.findUnique).mockResolvedValue({ TipoComercio: null } as any);
      conTx({ Nombre: "Plan X", TipoComercio: "PROVEEDOR" });
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await registerTenant(form({ modoAcceso: "invitacion" }));
      expect(res).toEqual({ ok: false, error: "Ese plan es para proveedores" });
      expect(deleteUser).toHaveBeenCalledWith("auth-inv");
      errorSpy.mockRestore();
    });

    it("un tipo desconocido falla la validación", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await registerTenant(form({ modoAcceso: "invitacion", tipo: "OTRO" }));
      expect(res.ok).toBe(false);
      expect(invitarEmpleado).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });
  });
});
