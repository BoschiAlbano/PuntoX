/**
 * Tests para la API de empleados (GET, POST, PATCH, DELETE).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { AppErrorClass } from "@/lib/errors/types";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    persona: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    $transaction: vi.fn(),
    localidad: { findFirst: vi.fn() },
    persona_Empleado: { create: vi.fn() },
    usuario: { findFirst: vi.fn(), update: vi.fn(), count: vi.fn() },
    tenant: { findUnique: vi.fn() },
  },
}));
// Spies compartidos: permiten verificar si se borró (o no) la foto del bucket
const { storageRemove } = vi.hoisted(() => ({ storageRemove: vi.fn() }));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({
    auth: { admin: { deleteUser: vi.fn().mockResolvedValue({}) } },
    storage: { from: vi.fn(() => ({ remove: storageRemove })) },
  })),
}));
vi.mock("@/lib/errors/handler", () => ({
  handleError: vi.fn((error: unknown) => {
    if (error instanceof AppErrorClass) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.statusCode,
      });
    }
    const msg = error instanceof PermisoError ? error.message : "Error interno";
    const status = error instanceof PermisoError ? error.status : 500;
    return new Response(JSON.stringify({ error: msg }), { status });
  }),
}));
vi.mock("@/lib/pagination", () => ({
  parsePaginationParams: vi.fn(() => ({ page: 1, limit: 20, skip: 0 })),
  createPaginationResponse: vi.fn((data: unknown[], total: number) => ({
    data,
    pagination: {
      page: 1,
      limit: 20,
      total,
      totalPages: total ? 1 : 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  })),
}));

describe("GET /api/empleados", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso EMPLEADOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/empleados");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con data y pagination cuando tiene permiso", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.persona.count).mockResolvedValue(1);
    vi.mocked(prisma.persona.findMany).mockResolvedValue([
      {
        Id: 1,
        Nombre: "Juan",
        Apellido: "Pérez",
        Mail: "juan@test.com",
        Dni: "12345678",
        Direccion: "Calle 123",
        Telefono: "1234567890",
        LocalidadId: 1,
        Localidad: {
          Descripcion: "Buenos Aires",
          EstaEliminado: false,
          Departamento: null,
        },
        Persona_Empleado: {
          Legajo: 1,
          Usuario: [
            {
              Id: 1,
              Nombre: "juan.perez",
              EstaBloqueado: false,
              PerfilUsuario: [{ Perfiles: { Id: 1, Descripcion: "Empleado", Tipo: "EMPLEADO" } }],
              Sucursales: [],
            },
          ],
        },
      },
    ] as any);
    const req = new NextRequest("http://localhost:3000/api/empleados");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);
  });
});

describe("POST /api/empleados", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "POST",
      body: JSON.stringify({
        nombre: "Juan",
        apellido: "Pérez",
        direccion: "Calle 123",
        localidadId: 1,
        nombreUsuario: "juan.perez",
        password: "password123",
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error cuando el body es inválido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "POST",
      body: JSON.stringify({
        nombre: "",
        apellido: "Pérez",
        direccion: "Calle 123",
        localidadId: 1,
        nombreUsuario: "juan.perez",
        password: "password123",
      }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 si se invita por email sin un email real", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    const res = await POST(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "POST",
        body: JSON.stringify({ nombre: "Juan", apellido: "Pérez", direccion: "Calle 123", localidadId: 1, nombreUsuario: "juan.perez", modoAcceso: "invitacion" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("retorna 400 si se invita con un email interno (@puntox.com)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    const res = await POST(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "POST",
        body: JSON.stringify({ nombre: "Juan", apellido: "Pérez", direccion: "Calle 123", localidadId: 1, nombreUsuario: "juan.perez", modoAcceso: "invitacion", mail: "juan2026@puntox.com" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("retorna 400 si se elige contraseña pero no se envía", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    const res = await POST(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "POST",
        body: JSON.stringify({ nombre: "Juan", apellido: "Pérez", direccion: "Calle 123", localidadId: 1, nombreUsuario: "juan.perez", modoAcceso: "password" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("retorna 403 cuando se alcanzó el límite de usuarios del plan", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"maxUsuarios":3}' },
    } as any);
    vi.mocked(prisma.usuario.count).mockResolvedValue(3);
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "POST",
      body: JSON.stringify({
        nombre: "Juan",
        apellido: "Pérez",
        direccion: "Calle 123",
        localidadId: 1,
        nombreUsuario: "juan.perez",
        password: "password123",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("verifica el nombre de usuario disponible de forma GLOBAL, sin filtrar por tenant", async () => {
    // El login (/api/auth/login) resuelve el username sin filtrar por
    // tenant, así que dos tenants con el mismo username romperían el login.
    // Esta prueba fija el bug: la consulta de unicidad no debe llevar
    // TenantId en su `where`, sin importar el tenant que está creando el
    // empleado.
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    vi.mocked(prisma.usuario.count).mockResolvedValue(0);
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({
      Id: 1n,
      Departamento: { Id: 1n, ProvinciaId: 1n },
    } as any);
    // Simula: "juan.perez" ya existe (en OTRO tenant) -> se reintenta con
    // sufijo "1", que sí está libre.
    vi.mocked(prisma.usuario.findFirst)
      .mockResolvedValueOnce({ Id: 99 } as any)
      .mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "POST",
      body: JSON.stringify({
        nombre: "Juan",
        apellido: "Pérez",
        direccion: "Calle 123",
        localidadId: 1,
        nombreUsuario: "juan.perez",
        password: "password123",
      }),
    });

    await POST(req).catch(() => {});

    const calls = vi.mocked(prisma.usuario.findFirst).mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const [args] of calls) {
      expect((args as any).where).not.toHaveProperty("TenantId");
    }
    expect((calls[0][0] as any).where.Nombre).toBe("juan.perez");
    expect((calls[1][0] as any).where.Nombre).toBe("juan.perez1");
  });
});

describe("PATCH /api/empleados", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "PATCH",
      body: JSON.stringify({ usuarioId: 1, bloquear: true }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 400 con error cuando falta usuarioId o bloquear en body", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "PATCH",
      body: JSON.stringify({ bloquear: true }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con estado Suspendido al bloquear usuario cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 1,
      EstaBloqueado: false,
    } as any);
    vi.mocked(prisma.usuario.update).mockResolvedValue({
      Id: 1,
      EstaBloqueado: true,
    } as any);
    const req = new NextRequest("http://localhost:3000/api/empleados", {
      method: "PATCH",
      body: JSON.stringify({ usuarioId: 1, bloquear: true }),
    });
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.estado).toBe("Suspendido");
  });
  it("otro administrador no puede bloquear al dueño del comercio", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      isAdministrador: true,
      permissions: [],
    } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 5,
      EstaBloqueado: false,
      PerfilUsuario: [{ Perfiles: { Tipo: "ADMINISTRADOR" } }],
    } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 5n } as any);
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "PATCH",
        body: JSON.stringify({ usuarioId: 5, bloquear: true }),
      }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("No podés bloquear ni desbloquear al dueño del comercio.");
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/empleados", () => {
  beforeEach(() => vi.clearAllMocks());

  it("audita la eliminación sin referenciar al empleado ni al usuario ya borrados", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 2,
      isAdministrador: true,
      isSuperAdmin: false,
      permissions: [],
    } as any);
    vi.mocked(prisma.persona.findFirst)
      // Empleado con su usuario
      .mockResolvedValueOnce({
        Persona_Empleado: {
          Id: 30n,
          Usuario: [
            { Id: 40n, AuthUserId: "auth-40", PerfilUsuario: [{ Perfiles: { Tipo: "EMPLEADO" } }] },
          ],
        },
      } as any)
      // Datos para la auditoría
      .mockResolvedValueOnce({
        Nombre: "Ana",
        Apellido: "Pérez",
        Mail: "ana@ejemplo.com",
        Persona_Empleado: { Foto: null },
      } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 5n } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Persona_Empleado: { Id: 99n },
    } as any);
    vi.mocked(prisma.$transaction).mockResolvedValue(undefined as any);

    const res = await DELETE(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "DELETE",
        body: JSON.stringify({ personaId: 30 }),
      }),
    );

    expect(res.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: "ELIMINAR_USUARIO",
        // Ya no existen: referenciarlos rompía la clave foránea
        empleadoId: null,
        usuarioAfectadoId: null,
        detalle: "Empleado eliminado: Ana Pérez (ana@ejemplo.com)",
        valorAnterior: expect.objectContaining({ empleadoId: "30", usuarioId: "40" }),
      }),
    );
  });

  describe("foto del empleado en el borrado definitivo (A29, R6)", () => {
    const FOTO = "https://xyz.supabase.co/storage/v1/object/public/empleados/tenant-1/ana.webp";

    /** Prepara un empleado con foto, listo para borrarse. */
    const prepararEmpleadoConFoto = (foto: string | null = FOTO) => {
      vi.mocked(getAuthContext).mockResolvedValue({
        tenantId: 1,
        usuarioId: 2,
        isAdministrador: true,
        isSuperAdmin: false,
        permissions: [],
      } as any);
      vi.mocked(prisma.persona.findFirst)
        .mockResolvedValueOnce({
          Persona_Empleado: {
            Id: 30n,
            Usuario: [
              { Id: 40n, AuthUserId: "auth-40", PerfilUsuario: [{ Perfiles: { Tipo: "EMPLEADO" } }] },
            ],
          },
        } as any)
        .mockResolvedValueOnce({
          Nombre: "Ana",
          Apellido: "Pérez",
          Mail: "ana@ejemplo.com",
          Persona_Empleado: { Foto: foto },
        } as any);
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 5n } as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
        Persona_Empleado: { Id: 99n },
      } as any);
    };

    const pedirBorrado = () =>
      DELETE(
        new NextRequest("http://localhost:3000/api/empleados", {
          method: "DELETE",
          body: JSON.stringify({ personaId: 30 }),
        }),
      );

    beforeEach(() => {
      vi.mocked(registrarAuditoria).mockClear();
      storageRemove.mockReset();
      storageRemove.mockResolvedValue({});
      vi.mocked(prisma.$transaction).mockReset();
      vi.mocked(prisma.persona.findFirst).mockReset();
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("con el borrado en la base exitoso, borra la foto del bucket", async () => {
      prepararEmpleadoConFoto();
      vi.mocked(prisma.$transaction).mockResolvedValue(undefined as any);

      const res = await pedirBorrado();

      expect(res.status).toBe(200);
      expect(storageRemove).toHaveBeenCalledTimes(1);
      expect(storageRemove).toHaveBeenCalledWith(["tenant-1/ana.webp"]);
    });

    it("con 409 (el borrado físico falla por FK), la foto NO se borra", async () => {
      prepararEmpleadoConFoto();
      vi.mocked(prisma.$transaction).mockRejectedValue(
        new Error("Foreign key constraint failed"),
      );

      const res = await pedirBorrado();

      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/No se puede eliminar/);
      expect(storageRemove).not.toHaveBeenCalled();
      // Tampoco se audita un borrado que no ocurrió
      expect(registrarAuditoria).not.toHaveBeenCalled();
    });

    it("la foto se borra DESPUÉS de que la transacción de la base terminó (orden)", async () => {
      prepararEmpleadoConFoto();
      const orden: string[] = [];
      vi.mocked(prisma.$transaction).mockImplementation((async () => {
        orden.push("base");
      }) as any);
      storageRemove.mockImplementation(async () => {
        orden.push("storage");
        return {};
      });

      const res = await pedirBorrado();

      expect(res.status).toBe(200);
      expect(orden).toEqual(["base", "storage"]);
    });

    it("si el borrado de la foto falla, igual responde 200 (la base ya confirmó)", async () => {
      prepararEmpleadoConFoto();
      vi.mocked(prisma.$transaction).mockResolvedValue(undefined as any);
      storageRemove.mockRejectedValue(new Error("storage caído"));
      vi.spyOn(console, "warn").mockImplementation(() => {});

      const res = await pedirBorrado();

      expect(res.status).toBe(200);
      expect(storageRemove).toHaveBeenCalledTimes(1);
    });

    it("sin foto no toca el storage", async () => {
      prepararEmpleadoConFoto(null);
      vi.mocked(prisma.$transaction).mockResolvedValue(undefined as any);

      const res = await pedirBorrado();

      expect(res.status).toBe(200);
      expect(storageRemove).not.toHaveBeenCalled();
    });
  });
});
