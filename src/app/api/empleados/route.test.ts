/**
 * Tests para la API de empleados (GET, POST, PATCH, DELETE).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PUT, PATCH, DELETE } from "./route";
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
    perfiles: { findFirst: vi.fn(), findUnique: vi.fn() },
    sucursal: { count: vi.fn() },
  },
}));
// Spies compartidos: permiten verificar si se borró (o no) la foto del bucket
const { storageRemove, createUserSpy } = vi.hoisted(() => ({
  storageRemove: vi.fn(),
  createUserSpy: vi.fn(),
}));
vi.mock("@/lib/supabase/serviceClient", () => ({
  getSupabaseServiceClient: vi.fn(() => ({
    auth: {
      admin: {
        deleteUser: vi.fn().mockResolvedValue({}),
        createUser: createUserSpy,
      },
    },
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
    // CAJA-001 T14: el bloqueo corre dentro de una transacción (lock del usuario)
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      usuario: {
        update: vi.fn().mockResolvedValue({ Id: 1, EstaBloqueado: true }),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) => fn(tx)) as any);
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

// ---------------------------------------------------------------------------
// CAJA-001 T14: los revocadores toman `auth-usuario` EXCLUSIVO al inicio de su tx
// ---------------------------------------------------------------------------

/** tx falso que registra el orden de locks, timeout y escrituras. */
function armarTx() {
  const orden: string[] = [];
  const claves: unknown[] = [];
  const registrar = (nombre: string) =>
    vi.fn(async (..._args: unknown[]) => {
      orden.push(nombre);
      return { count: 1 };
    });
  const tx: any = {
    $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("lock_timeout")) {
        orden.push("timeout");
      } else {
        orden.push(sql.includes("_shared") ? "lock-compartido" : "lock-exclusivo");
        claves.push(valores[0]);
      }
      return 1;
    }),
    persona: {
      create: vi.fn(async () => {
        orden.push("persona.create");
        return { Id: 30n, Nombre: "Ana", Apellido: "Pérez", Mail: "ana@x.com", Dni: null, Telefono: null, Direccion: "d" };
      }),
      update: vi.fn(async () => {
        orden.push("persona.update");
        return { Id: 30n, Nombre: "Ana", Apellido: "Pérez", Mail: "ana@x.com", Dni: null, Telefono: null, Direccion: "d", LocalidadId: 1n };
      }),
      delete: registrar("persona.delete"),
    },
    persona_Empleado: {
      create: vi.fn(async () => ({ Id: 30n, Legajo: 1234 })),
      update: registrar("empleado.update"),
      deleteMany: registrar("empleado.deleteMany"),
    },
    usuario: {
      create: vi.fn(async () => {
        orden.push("usuario.create");
        return { Id: 40n, AuthUserId: "auth-40" };
      }),
      update: vi.fn(async () => {
        orden.push("usuario.update");
        return { Id: 5n, EstaBloqueado: true };
      }),
      deleteMany: registrar("usuario.deleteMany"),
    },
    perfilUsuario: {
      create: registrar("perfilUsuario.create"),
      deleteMany: registrar("perfilUsuario.deleteMany"),
    },
    usuarioSucursal: {
      create: registrar("usuarioSucursal.create"),
      deleteMany: registrar("usuarioSucursal.deleteMany"),
    },
  };
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) => fn(tx)) as any);
  return { tx, orden, claves };
}

const sesion = (extra: Record<string, unknown> = {}) =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 1,
    usuarioId: 2,
    user: {} as any,
    sucursalId: 0,
    isSuperAdmin: false,
    isAdministrador: true,
    permissions: [],
    ...extra,
  } as any);

describe("PATCH /api/empleados - lock auth-usuario (CAJA-001 T14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({
      Id: 5n,
      EstaBloqueado: false,
      PerfilUsuario: [{ Perfiles: { Tipo: "EMPLEADO" } }],
    } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 99n } as any);
  });

  const pedir = (cuerpo: Record<string, unknown>) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "PATCH",
        body: JSON.stringify(cuerpo),
      }),
    );

  it("bloquear: timeout → lock EXCLUSIVO del usuario → update, en ese orden", async () => {
    sesion();
    const { orden, claves } = armarTx();

    const res = await pedir({ usuarioId: 5, bloquear: true });

    expect(res.status).toBe(200);
    expect(orden).toEqual(["timeout", "lock-exclusivo", "usuario.update"]);
    expect(claves).toEqual(["auth-usuario:1:5"]);
    expect(prisma.usuario.update).not.toHaveBeenCalled(); // fuera de la tx no se escribe
  });

  it("desbloquear también toma el lock y resetea los intentos fallidos", async () => {
    sesion();
    const { orden, claves, tx } = armarTx();

    const res = await pedir({ usuarioId: 5, bloquear: false });

    expect(res.status).toBe(200);
    expect(orden).toEqual(["timeout", "lock-exclusivo", "usuario.update"]);
    expect(claves).toEqual(["auth-usuario:1:5"]);
    expect(tx.usuario.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { EstaBloqueado: false, IntentosFallidos: 0, FechaUltimoIntento: null },
      }),
    );
  });

  it("el comercio de la clave sale de la sesión, no del body", async () => {
    sesion({ tenantId: 7 });
    const { claves } = armarTx();

    await pedir({ usuarioId: 5, bloquear: true, tenantId: 999 });

    expect(claves).toEqual(["auth-usuario:7:5"]);
    expect(vi.mocked(prisma.usuario.findFirst).mock.calls[0][0]).toMatchObject({
      where: { TenantId: 7n },
    });
  });

  it("un usuario de otro comercio es 404 y no abre transacción ni toma lock", async () => {
    sesion();
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
    const { tx } = armarTx();

    const res = await pedir({ usuarioId: 5, bloquear: true });

    expect(res.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("si el lock vence el bloqueo no se audita", async () => {
    sesion();
    const { tx } = armarTx();
    tx.$executeRaw.mockRejectedValueOnce(new Error("timeout"));

    const res = await pedir({ usuarioId: 5, bloquear: true });

    expect(res.status).toBe(500);
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });
});

describe("PUT /api/empleados - lock auth-usuario (CAJA-001 T14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(prisma.persona.findFirst).mockReset();
    vi.mocked(prisma.persona.findFirst).mockResolvedValue({
      Id: 30n,
      Nombre: "Ana",
      Apellido: "Pérez",
      Dni: null,
      Direccion: "d",
      Telefono: null,
      LocalidadId: 1n,
      Persona_Empleado: {
        Id: 30n,
        Usuario: [{ Id: 40n, AuthUserId: null, PerfilUsuario: [] }],
      },
    } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 99n } as any);
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue({ Id: 7n } as any);
    vi.mocked(prisma.perfiles.findUnique).mockResolvedValue({ Tipo: "EMPLEADO" } as any);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(2);
  });

  const pedir = (cuerpo: Record<string, unknown>) =>
    PUT(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "PUT",
        body: JSON.stringify({ personaId: 30, ...cuerpo }),
      }),
    );

  it("cambio de rol: timeout → lock EXCLUSIVO → recién después se tocan los datos", async () => {
    sesion();
    const { orden, claves } = armarTx();

    const res = await pedir({ rolId: 7 });

    expect(res.status).toBe(200);
    expect(orden.slice(0, 3)).toEqual(["timeout", "lock-exclusivo", "persona.update"]);
    expect(orden.indexOf("lock-exclusivo")).toBeLessThan(orden.indexOf("perfilUsuario.deleteMany"));
    expect(claves).toEqual(["auth-usuario:1:40"]);
  });

  it("cambio de sucursales (sin rol): también toma el lock antes de borrar accesos", async () => {
    sesion();
    const { orden, claves } = armarTx();

    const res = await pedir({ sucursalId: [3, 4] });

    expect(res.status).toBe(200);
    expect(orden[0]).toBe("timeout");
    expect(orden[1]).toBe("lock-exclusivo");
    expect(orden.indexOf("lock-exclusivo")).toBeLessThan(orden.indexOf("usuarioSucursal.deleteMany"));
    expect(claves).toEqual(["auth-usuario:1:40"]);
    // El rol no se tocó
    expect(orden).not.toContain("perfilUsuario.deleteMany");
  });

  it("quitar todo acceso (sucursalId null) es un cambio de acceso: toma el lock", async () => {
    sesion();
    const { orden } = armarTx();

    const res = await pedir({ sucursalId: null });

    expect(res.status).toBe(200);
    expect(orden.slice(0, 2)).toEqual(["timeout", "lock-exclusivo"]);
  });

  it("sin cambio de rol ni de acceso (solo datos personales) no toma lock", async () => {
    sesion();
    const { tx } = armarTx();

    const res = await pedir({ nombre: "Ana María" });

    expect(res.status).toBe(200);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.persona.update).toHaveBeenCalled();
  });

  it("la clave usa el comercio de la sesión", async () => {
    sesion({ tenantId: 9 });
    const { claves } = armarTx();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue({ Id: 7n } as any);

    await pedir({ rolId: 7 });

    expect(claves).toEqual(["auth-usuario:9:40"]);
  });
});

describe("DELETE /api/empleados - lock auth-usuario (CAJA-001 T14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockReset();
    vi.mocked(prisma.persona.findFirst).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("baja: timeout → locks exclusivos de cada usuario en orden ascendente → borrados", async () => {
    sesion();
    vi.mocked(prisma.persona.findFirst)
      .mockResolvedValueOnce({
        Persona_Empleado: {
          Id: 30n,
          Usuario: [
            { Id: 41n, AuthUserId: null, PerfilUsuario: [] },
            { Id: 40n, AuthUserId: null, PerfilUsuario: [] },
          ],
        },
      } as any)
      .mockResolvedValueOnce({
        Nombre: "Ana",
        Apellido: "Pérez",
        Mail: "ana@x.com",
        Persona_Empleado: { Foto: null },
      } as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ UsuarioDuenoId: 5n } as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Persona_Empleado: { Id: 99n } } as any);
    const { orden, claves } = armarTx();

    const res = await DELETE(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "DELETE",
        body: JSON.stringify({ personaId: 30 }),
      }),
    );

    expect(res.status).toBe(200);
    expect(orden.slice(0, 3)).toEqual(["timeout", "lock-exclusivo", "lock-exclusivo"]);
    expect(claves).toEqual(["auth-usuario:1:40", "auth-usuario:1:41"]);
    expect(orden.indexOf("perfilUsuario.deleteMany")).toBeGreaterThan(2);
    expect(orden).toContain("usuario.deleteMany");
  });
});

describe("POST /api/empleados - lock auth-usuario (CAJA-001 T14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    sesion({ isAdministrador: true });
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ Plan: { Caracteristicas: null } } as any);
    vi.mocked(prisma.usuario.count).mockResolvedValue(0);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({
      Id: 1n,
      Departamento: { Id: 1n, ProvinciaId: 1n },
    } as any);
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue({ Tipo: "EMPLEADO" } as any);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
    createUserSpy.mockResolvedValue({ data: { user: { id: "auth-40" } }, error: null });
  });

  const alta = (extra: Record<string, unknown> = {}) =>
    POST(
      new NextRequest("http://localhost:3000/api/empleados", {
        method: "POST",
        body: JSON.stringify({
          nombre: "Ana",
          apellido: "Pérez",
          direccion: "Calle 1",
          localidadId: 1,
          nombreUsuario: "ana",
          password: "password123",
          ...extra,
        }),
      }),
    );

  it("con rol: timeout al inicio y lock exclusivo del usuario nuevo antes de asignar el rol", async () => {
    const { orden, claves } = armarTx();

    await alta({ rolId: 7 });

    expect(orden[0]).toBe("timeout");
    expect(orden.indexOf("lock-exclusivo")).toBeGreaterThan(orden.indexOf("usuario.create"));
    expect(orden.indexOf("lock-exclusivo")).toBeLessThan(orden.indexOf("perfilUsuario.create"));
    expect(claves).toEqual(["auth-usuario:1:40"]);
  });

  it("sin rol ni sucursales no toma lock", async () => {
    const { tx } = armarTx();

    await alta();

    const sql = tx.$executeRaw.mock.calls.map(([s]: [TemplateStringsArray]) => s.join("?"));
    expect(sql.some((q: string) => q.includes("pg_advisory"))).toBe(false);
  });
});
