/**
 * Tests para la API de roles (GET, POST, PATCH).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { registrarAuditoria } from "@/lib/auditoria/registrarAuditoria";
import { actualizarPermisosUsuariosDelRol } from "@/lib/auth/updateUserPermissions";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/lib/auditoria/registrarAuditoria", () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));
// Evita cargar el cliente de Supabase: el PATCH refresca los JWT en segundo plano.
vi.mock("@/lib/auth/updateUserPermissions", () => ({
  actualizarPermisosUsuariosDelRol: vi.fn().mockResolvedValue(undefined),
}));
// Suma un módulo ficticio solo para proveedores al catálogo real de permisos.
vi.mock("@/lib/constants/permissions", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/constants/permissions")>();
  const definiciones = {
    ...real.PERMISSION_DEFINITIONS,
    FICTICIO: {
      module: "ficticio",
      label: "Módulo ficticio",
      page: "ficticio:page",
      get: "ficticio:get",
      set: "ficticio:set",
      tipos: ["PROVEEDOR"],
    },
  };
  return {
    ...real,
    PERMISSION_DEFINITIONS: definiciones,
    ALL_PERMISSIONS: [...real.ALL_PERMISSIONS, "ficticio:page", "ficticio:get", "ficticio:set"],
    moduloDeClave: (clave: string, d: never = definiciones as never) =>
      real.moduloDeClave(clave, d),
  };
});
vi.mock("@/DB/prisma", () => ({
  default: {
    tenant: { findUnique: vi.fn() },
    perfilProveedor: { findUnique: vi.fn() },
    perfiles: {
      findMany: vi.fn(),
      count: vi.fn(), // GET paginado
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    permiso: { upsert: vi.fn() },
    perfilPermiso: { createMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
describe("GET /api/roles", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso EMPLEADOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/roles");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con roles cuando tiene permiso", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.perfiles.count).mockResolvedValue(1);
    vi.mocked(prisma.perfiles.findMany).mockResolvedValue([
      {
        Id: 1,
        Descripcion: "Vendedor",
        Tipo: "EMPLEADO",
        PerfilUsuario: [],
        PerfilPermiso: [{ Permiso: { Clave: "ventas", Descripcion: "Ventas", EstaEliminado: false } }],
      },
    ] as any);
    const req = new NextRequest("http://localhost:3000/api/roles");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.roles).toBeDefined();
    expect(Array.isArray(data.roles)).toBe(true);
    expect(data.roles[0].nombre).toBe("Vendedor");
  });
});

describe("POST /api/roles", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/roles", {
      method: "POST",
      body: JSON.stringify({ nombre: "Rol Test", tipo: "EMPLEADO" }),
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
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/roles", {
      method: "POST",
      body: JSON.stringify({ nombre: "", tipo: "EMPLEADO" }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("Datos invalidos");
  });

  it("retorna 201 con rol creado cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 1,
      usuarioId: 1,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      permissions: ["empleados"],
    });
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue(null);
    const rolCreado = {
      Id: 1,
      Descripcion: "Rol Test",
      Tipo: "EMPLEADO",
    };
    const permisos = [{ Id: 1n, Clave: "ventas", Descripcion: "Ventas" }];
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => {
      const tx = {
        perfiles: { create: vi.fn().mockResolvedValue(rolCreado) },
        permiso: { upsert: vi.fn().mockResolvedValue(permisos[0]) },
        perfilPermiso: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      };
      return fn(tx);
    });
    const req = new NextRequest("http://localhost:3000/api/roles", {
      method: "POST",
      body: JSON.stringify({ nombre: "Rol Test", tipo: "EMPLEADO" }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.rol).toBeDefined();
    expect(data.rol.nombre).toBe("Rol Test");
    // La respuesta usa "Id" (estándar GenericCrud); useRoles acepta id o Id
    expect(data.rol.Id).toBe(1);
  });
});

describe("PATCH /api/roles - tipo SUPERADMIN", () => {
  beforeEach(() => vi.clearAllMocks());

  const editar = (body: unknown) =>
    PATCH(new NextRequest("http://localhost:3000/api/roles", { method: "PATCH", body: JSON.stringify(body) }));

  const comoAdministrador = () =>
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2,
      usuarioId: 5,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      isAdministrador: true,
      permissions: [],
    } as any);

  it("un administrador de comercio no puede convertir un rol común en SUPERADMIN", async () => {
    comoAdministrador();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Cajero",
      Tipo: "EMPLEADO",
      PerfilPermiso: [],
    } as any);
    const res = await editar({ Id: 7, nombre: "Cajero", tipo: "SUPERADMIN", permisos: [] });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("tampoco puede editar un rol que ya es SUPERADMIN", async () => {
    comoAdministrador();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 8n,
      Descripcion: "Plataforma",
      Tipo: "SUPERADMIN",
      PerfilPermiso: [],
    } as any);
    const res = await editar({ Id: 8, nombre: "Plataforma", tipo: "EMPLEADO", permisos: [] });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T04: PATCH/DELETE toman `auth-rol:{tenant}:{rol}` EXCLUSIVO al inicio
// de su transacción, y el catálogo acepta el módulo `caja_supervision`.
// ---------------------------------------------------------------------------

const autenticarAdmin = () =>
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: 2,
    usuarioId: 5,
    user: {} as any,
    sucursalId: 0,
    isSuperAdmin: false,
    isAdministrador: true,
    permissions: [],
  } as any);

describe("PATCH /api/roles - lock de autorización del rol", () => {
  beforeEach(() => vi.clearAllMocks());

  function armarPatch() {
    const orden: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async () => {
        orden.push("lock");
        return 1;
      }),
      perfiles: {
        update: vi.fn(async () => {
          orden.push("update");
          return {};
        }),
        findFirst: vi.fn(async () => ({
          Id: 7n,
          Descripcion: "Cajero",
          Tipo: "EMPLEADO",
          PerfilUsuario: [],
          PerfilPermiso: [],
        })),
      },
      perfilPermiso: {
        deleteMany: vi.fn(async () => {
          orden.push("deleteMany");
          return { count: 0 };
        }),
        createMany: vi.fn(async () => {
          orden.push("createMany");
          return { count: 1 };
        }),
      },
      permiso: {
        upsert: vi.fn(async ({ where }: any) => ({ Id: 1n, Clave: where.Clave })),
      },
    };
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Cajero",
      Tipo: "EMPLEADO",
      PerfilPermiso: [],
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    return { tx, orden };
  }

  const editar = (permisos: string[]) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/roles", {
        method: "PATCH",
        body: JSON.stringify({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos }),
      }),
    );

  it("toma el lock exclusivo auth-rol ANTES de tocar el rol o sus permisos", async () => {
    autenticarAdmin();
    const { tx, orden } = armarPatch();

    const res = await editar(["caja:get"]);

    expect(res.status).toBe(200);
    expect(orden[0]).toBe("lock");
    expect(orden.indexOf("lock")).toBeLessThan(orden.indexOf("update"));
    expect(orden.indexOf("lock")).toBeLessThan(orden.indexOf("deleteMany"));

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual(["auth-rol:2:7"]);
    const sql = strings.join("?");
    expect(sql).toContain("pg_advisory_xact_lock(");
    expect(sql).not.toContain("_shared");
  });

  it("acepta los permisos nuevos de caja_supervision y descarta claves fuera del catálogo", async () => {
    autenticarAdmin();
    const { tx } = armarPatch();

    const res = await editar([
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
      "inventada:set",
    ]);

    expect(res.status).toBe(200);
    const claves = tx.permiso.upsert.mock.calls.map(([a]: any[]) => a.where.Clave);
    expect(claves).toEqual([
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
    ]);
  });
});

describe("DELETE /api/roles - lock de autorización del rol", () => {
  beforeEach(() => vi.clearAllMocks());

  const borrar = (id = 7) =>
    DELETE(new NextRequest(`http://localhost:3000/api/roles?Id=${id}`, { method: "DELETE" }));

  function armarDelete(asignados: number) {
    const orden: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async () => {
        orden.push("lock");
        return 1;
      }),
      perfilUsuario: {
        count: vi.fn(async () => {
          orden.push("count");
          return asignados;
        }),
      },
      perfilPermiso: {
        deleteMany: vi.fn(async () => {
          orden.push("deleteMany");
          return { count: 0 };
        }),
      },
      perfiles: {
        delete: vi.fn(async () => {
          orden.push("delete");
          return {};
        }),
      },
    };
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Cajero",
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    return { tx, orden };
  }

  it("bloquea auth-rol exclusivo y recién después cuenta usuarios y borra", async () => {
    autenticarAdmin();
    const { tx, orden } = armarDelete(0);

    const res = await borrar();

    expect(res.status).toBe(200);
    expect(orden).toEqual(["lock", "count", "deleteMany", "delete"]);
    const [strings, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(valores).toEqual(["auth-rol:2:7"]);
    expect(strings.join("?")).not.toContain("_shared");
  });

  it("el control de usuarios asignados corre dentro de la transacción y no borra nada", async () => {
    autenticarAdmin();
    const { tx, orden } = armarDelete(2);

    const res = await borrar();
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toContain("2 usuario(s) asignado(s)");
    expect(orden).toEqual(["lock", "count"]);
    expect(tx.perfilPermiso.deleteMany).not.toHaveBeenCalled();
    expect(tx.perfiles.delete).not.toHaveBeenCalled();
  });

  it("404 si el rol no existe en el tenant y no abre transacción", async () => {
    autenticarAdmin();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce(null);
    const res = await borrar();
    expect(res.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("no permite borrar un rol del sistema y no abre transacción", async () => {
    autenticarAdmin();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Administrador",
    } as any);
    const res = await borrar();
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Revisión desde la aceptación de T04 (plan "Permisos efectivos" y "Locks"):
// el cambio de permisos/baja de un rol es una revocación y debe serializarse con
// las escrituras de caja; el comercio sale de la sesión, y un rol común no recibe
// supervisión por defecto.
// ---------------------------------------------------------------------------

describe("PATCH /api/roles - revocación de permisos y orden del lock", () => {
  beforeEach(() => vi.clearAllMocks());

  function armar(rolExistente: object = { Id: 7n, Descripcion: "Cajero", Tipo: "EMPLEADO", PerfilPermiso: [] }) {
    const orden: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async () => {
        orden.push("lock");
        return 1;
      }),
      perfiles: {
        update: vi.fn(async () => {
          orden.push("update");
          return {};
        }),
        findFirst: vi.fn(async () => {
          orden.push("releer");
          return { Id: 7n, Descripcion: "Cajero", Tipo: "EMPLEADO", PerfilUsuario: [], PerfilPermiso: [] };
        }),
      },
      perfilPermiso: {
        deleteMany: vi.fn(async () => {
          orden.push("deleteMany");
          return { count: 3 };
        }),
        createMany: vi.fn(async () => {
          orden.push("createMany");
          return { count: 1 };
        }),
      },
      permiso: {
        upsert: vi.fn(async ({ where }: any) => ({ Id: 1n, Clave: where.Clave })),
      },
    };
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce(rolExistente as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    return { tx, orden };
  }

  const patch = (body: object, url = "http://localhost:3000/api/roles") =>
    PATCH(new NextRequest(url, { method: "PATCH", body: JSON.stringify(body) }));

  it("secuencia completa: lock → update → deleteMany → createMany → relectura", async () => {
    autenticarAdmin();
    const { orden } = armar();
    const res = await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: ["caja:set"] });
    expect(res.status).toBe(200);
    expect(orden).toEqual(["lock", "update", "deleteMany", "createMany", "releer"]);
  });

  it("quitar todos los permisos (revocación total) también toma el lock antes de borrarlos", async () => {
    autenticarAdmin();
    const { tx, orden } = armar();
    const res = await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: [] });
    expect(res.status).toBe(200);
    expect(orden).toEqual(["lock", "update", "deleteMany", "releer"]);
    expect(tx.perfilPermiso.createMany).not.toHaveBeenCalled();
  });

  it("un rol del sistema (Administrador) que solo cambia permisos también toma el lock", async () => {
    autenticarAdmin();
    const { tx, orden } = armar({ Id: 7n, Descripcion: "Administrador", Tipo: "ADMINISTRADOR", PerfilPermiso: [] });
    const res = await patch({ Id: 7, nombre: "Administrador", tipo: "ADMINISTRADOR", permisos: ["caja:get"] });
    expect(res.status).toBe(200);
    expect(orden[0]).toBe("lock");
    expect(tx.perfiles.update).not.toHaveBeenCalled(); // el rol del sistema no se renombra
  });

  it("la clave del lock usa el comercio de la sesión, no uno que venga en el body", async () => {
    autenticarAdmin(); // tenantId 2
    const { tx } = armar();
    await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: [], tenantId: 99, TenantId: 99 });
    const [, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(valores).toEqual(["auth-rol:2:7"]);
    expect(tx.perfilPermiso.deleteMany).toHaveBeenCalledWith({ where: { PerfilId: 7n, TenantId: 2n } });
  });

  it("el rol se busca dentro del comercio de la sesión: uno ajeno es 404 y no toma ningún lock", async () => {
    autenticarAdmin();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce(null);
    const res = await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: ["caja:set"] });
    expect(res.status).toBe(404);
    const where = (vi.mocked(prisma.perfiles.findFirst).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({ Id: 7n, TenantId: 2n, EstaEliminado: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("el Id puede venir en el query (?Id=) y el lock apunta a ese rol", async () => {
    autenticarAdmin();
    const { tx } = armar();
    const res = await patch(
      { nombre: "Cajero", tipo: "EMPLEADO", permisos: [] },
      "http://localhost:3000/api/roles?Id=7",
    );
    expect(res.status).toBe(200);
    const [, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(valores).toEqual(["auth-rol:2:7"]);
  });

  it("Id inválido: 400 sin abrir transacción", async () => {
    autenticarAdmin();
    for (const Id of [0, -3, 1.5, "abc"]) {
      const res = await patch({ Id, nombre: "Cajero", tipo: "EMPLEADO", permisos: [] });
      expect(res.status).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("un empleado (no administrador) no puede tocar un rol ADMINISTRADOR: 403 sin lock ni cambios", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2,
      usuarioId: 6,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      isAdministrador: false,
      permissions: ["empleados:set"],
    } as any);
    const { tx } = armar({ Id: 7n, Descripcion: "Gerente", Tipo: "ADMINISTRADOR", PerfilPermiso: [] });
    const res = await patch({ Id: 7, nombre: "Gerente", tipo: "ADMINISTRADOR", permisos: [] });
    expect(res.status).toBe(403);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("si la transacción falla después del lock no se audita ni se refrescan los JWT", async () => {
    autenticarAdmin();
    const { tx } = armar();
    tx.perfilPermiso.deleteMany.mockRejectedValueOnce(new Error("deadlock detected"));
    const res = await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: ["caja:set"] });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(registrarAuditoria).not.toHaveBeenCalled();
    expect(actualizarPermisosUsuariosDelRol).not.toHaveBeenCalled();
  });

  it("tras confirmar audita con permisos anteriores y nuevos, y refresca el JWT del rol (el JWT no es autoridad)", async () => {
    autenticarAdmin();
    armar({
      Id: 7n,
      Descripcion: "Cajero",
      Tipo: "EMPLEADO",
      PerfilPermiso: [{ Permiso: { Clave: "caja:set", EstaEliminado: false } }],
    });
    const res = await patch({ Id: 7, nombre: "Cajero", tipo: "EMPLEADO", permisos: [] });
    expect(res.status).toBe(200);
    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: "EDITAR_ROL",
        tenantId: 2n,
        valorAnterior: expect.objectContaining({ permisos: ["caja:set"] }),
        valorNuevo: expect.objectContaining({ permisos: [] }),
      }),
    );
    expect(actualizarPermisosUsuariosDelRol).toHaveBeenCalledWith(7n, 2n);
  });
});

describe("DELETE /api/roles - comercio y validaciones", () => {
  beforeEach(() => vi.clearAllMocks());

  const borrar = (query: string) =>
    DELETE(new NextRequest(`http://localhost:3000/api/roles${query}`, { method: "DELETE" }));

  it("sin Id: 400 y no abre transacción", async () => {
    autenticarAdmin();
    const res = await borrar("");
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("Id inválido: 400 y no abre transacción", async () => {
    autenticarAdmin();
    for (const q of ["?Id=0", "?Id=-2", "?Id=abc", "?Id=1.5"]) {
      const res = await borrar(q);
      expect(res.status).toBe(400);
    }
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("busca el rol en el comercio de la sesión y el lock lleva ese comercio", async () => {
    autenticarAdmin(); // tenantId 2
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({ Id: 9n, Descripcion: "Mozo" } as any);
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      perfilUsuario: { count: vi.fn(async () => 0) },
      perfilPermiso: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      perfiles: { delete: vi.fn(async () => ({})) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    const res = await borrar("?id=9"); // también acepta ?id= legado
    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.perfiles.findFirst).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({ Id: 9n, TenantId: 2n, EstaEliminado: false });
    const [, ...valores] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(valores).toEqual(["auth-rol:2:9"]);
    expect(tx.perfilUsuario.count).toHaveBeenCalledWith({ where: { Perfil_Id: 9n, TenantId: 2n } });
  });

  it("con usuarios asignados no se audita ninguna baja", async () => {
    autenticarAdmin();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({ Id: 9n, Descripcion: "Mozo" } as any);
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      perfilUsuario: { count: vi.fn(async () => 1) },
      perfilPermiso: { deleteMany: vi.fn() },
      perfiles: { delete: vi.fn() },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    const res = await borrar("?Id=9");
    expect(res.status).toBe(400);
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("si el borrado falla tras el lock responde error y no audita", async () => {
    autenticarAdmin();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({ Id: 9n, Descripcion: "Mozo" } as any);
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      perfilUsuario: { count: vi.fn(async () => 0) },
      perfilPermiso: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      perfiles: { delete: vi.fn(async () => { throw new Error("fk"); }) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    const res = await borrar("?Id=9");
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("un permiso denegado (PermisoError) responde 403 sin tocar la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await borrar("?Id=9");
    expect(res.status).toBe(403);
    expect(prisma.perfiles.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("POST /api/roles - supervisión de caja", () => {
  beforeEach(() => vi.clearAllMocks());

  function armarPost() {
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      perfiles: { create: vi.fn(async () => ({ Id: 11n, Descripcion: "Supervisor", Tipo: "EMPLEADO" })) },
      permiso: { upsert: vi.fn(async ({ where }: any) => ({ Id: 1n, Clave: where.Clave })) },
      perfilPermiso: { createMany: vi.fn(async () => ({ count: 1 })) },
    };
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    return tx;
  }

  const crear = (body: object) =>
    POST(new NextRequest("http://localhost:3000/api/roles", { method: "POST", body: JSON.stringify(body) }));

  it("un rol común creado sin permisos no recibe caja_supervision por defecto", async () => {
    autenticarAdmin();
    const tx = armarPost();
    const res = await crear({ nombre: "Supervisor", tipo: "EMPLEADO" });
    expect(res.status).toBe(201);
    expect(tx.permiso.upsert).not.toHaveBeenCalled();
    expect(tx.perfilPermiso.createMany).not.toHaveBeenCalled();
    expect((await res.json()).rol.permisos).toEqual([]);
  });

  it("se pueden asignar explícitamente los tres niveles de caja_supervision a un rol nuevo", async () => {
    autenticarAdmin();
    const tx = armarPost();
    const res = await crear({
      nombre: "Supervisor",
      tipo: "EMPLEADO",
      permisos: ["caja_supervision:page", "caja_supervision:get", "caja_supervision:set"],
    });
    expect(res.status).toBe(201);
    expect(tx.permiso.upsert.mock.calls.map(([a]: any[]) => a.where.Clave)).toEqual([
      "caja_supervision:page",
      "caja_supervision:get",
      "caja_supervision:set",
    ]);
    expect((await res.json()).rol.permisos).toHaveLength(3);
  });

  it("el alta no toma el lock de autorización (un rol nuevo no tiene usuarios que revocar)", async () => {
    autenticarAdmin();
    const tx = armarPost();
    await crear({ nombre: "Supervisor", tipo: "EMPLEADO", permisos: ["caja_supervision:get"] });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("el rol se crea en el comercio de la sesión aunque el body traiga otro", async () => {
    autenticarAdmin(); // tenantId 2
    const tx = armarPost();
    await crear({ nombre: "Supervisor", tipo: "EMPLEADO", permisos: ["caja:get"], tenantId: 99, TenantId: 99 });
    expect(tx.perfiles.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ TenantId: 2n }),
    });
    expect(tx.perfilPermiso.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ TenantId: 2n })] }),
    );
  });

  it("un empleado no puede crear un rol ADMINISTRADOR (que supervisa por defecto): 403", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2,
      usuarioId: 6,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      isAdministrador: false,
      permissions: ["empleados:set"],
    } as any);
    const res = await crear({ nombre: "Gerente", tipo: "ADMINISTRADOR", permisos: [] });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("un administrador de comercio no puede crear un rol SUPERADMIN: 403", async () => {
    autenticarAdmin();
    const res = await crear({ nombre: "Plataforma", tipo: "SUPERADMIN", permisos: [] });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// PROV-002 T06 (R5): un rol solo guarda permisos de módulos de su tipo de comercio.
// ---------------------------------------------------------------------------

describe("POST/PATCH /api/roles - permisos por tipo de comercio", () => {
  beforeEach(() => vi.clearAllMocks());

  const comoComercio = (extra: object = {}) =>
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2,
      usuarioId: 5,
      user: {} as any,
      sucursalId: 0,
      isSuperAdmin: false,
      isAdministrador: true,
      permissions: [],
      ...extra,
    } as any);

  function armarTx() {
    const tx = {
      $executeRaw: vi.fn(async () => 1),
      perfiles: {
        create: vi.fn(async () => ({ Id: 11n, Descripcion: "Rol", Tipo: "EMPLEADO" })),
        update: vi.fn(async () => ({})),
        findFirst: vi.fn(async () => ({
          Id: 7n,
          Descripcion: "Rol",
          Tipo: "EMPLEADO",
          PerfilUsuario: [],
          PerfilPermiso: [],
        })),
      },
      permiso: { upsert: vi.fn(async ({ where }: any) => ({ Id: 1n, Clave: where.Clave })) },
      perfilPermiso: {
        createMany: vi.fn(async () => ({ count: 1 })),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) => fn(tx));
    return tx;
  }

  const crear = (permisos: string[]) =>
    POST(
      new NextRequest("http://localhost:3000/api/roles", {
        method: "POST",
        body: JSON.stringify({ nombre: "Rol", tipo: "EMPLEADO", permisos }),
      }),
    );
  const editar = (permisos: string[]) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/roles", {
        method: "PATCH",
        body: JSON.stringify({ Id: 7, nombre: "Rol", tipo: "EMPLEADO", permisos }),
      }),
    );
  const rolExistente = () =>
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Rol",
      Tipo: "EMPLEADO",
      PerfilPermiso: [],
    } as any);

  it("una tienda (tipo del contexto) no puede crear un rol con un módulo de proveedor: 400 sin escribir", async () => {
    comoComercio({ tipoComercio: "TIENDA" });
    const tx = armarTx();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue(null);
    const res = await crear(["caja:get", "ficticio:get"]);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe(
      "El permiso ficticio:get no está disponible para este tipo de comercio",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.perfiles.create).not.toHaveBeenCalled();
    expect(tx.permiso.upsert).not.toHaveBeenCalled();
    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it("una tienda no puede editar un rol con un módulo de proveedor: 400 y el rol no cambia", async () => {
    comoComercio({ tipoComercio: "TIENDA" });
    const tx = armarTx();
    rolExistente();
    const res = await editar(["ficticio:set"]);
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.perfilPermiso.deleteMany).not.toHaveBeenCalled();
    expect(tx.permiso.upsert).not.toHaveBeenCalled();
    expect(registrarAuditoria).not.toHaveBeenCalled();
    expect(actualizarPermisosUsuariosDelRol).not.toHaveBeenCalled();
  });

  it("un proveedor guarda el módulo restringido al crear y al editar", async () => {
    comoComercio({ tipoComercio: "PROVEEDOR" });
    const tx = armarTx();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce(null);
    expect((await crear(["ficticio:page", "ficticio:get"])).status).toBe(201);
    expect(tx.permiso.upsert.mock.calls.map(([a]: any[]) => a.where.Clave)).toEqual([
      "ficticio:page",
      "ficticio:get",
    ]);

    tx.permiso.upsert.mockClear();
    rolExistente();
    expect((await editar(["ficticio:set", "caja:get"])).status).toBe(200);
    expect(tx.permiso.upsert.mock.calls.map(([a]: any[]) => a.where.Clave)).toEqual([
      "ficticio:set",
      "caja:get",
    ]);
  });

  it("sin tipoComercio en el contexto se trata como tienda (R8) y no consulta la base", async () => {
    comoComercio();
    armarTx();
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValue(null);
    const res = await crear(["ficticio:get"]);
    expect(res.status).toBe(400);
    expect(prisma.tenant.findUnique).not.toHaveBeenCalled();
  });

  it("las claves inexistentes se descartan en silencio y no se consulta el tipo si no hace falta", async () => {
    comoComercio();
    const tx = armarTx();
    rolExistente();
    const res = await editar(["inventada:set", "caja:get"]);
    expect(res.status).toBe(200);
    expect(tx.permiso.upsert.mock.calls.map(([a]: any[]) => a.where.Clave)).toEqual(["caja:get"]);
    expect(prisma.tenant.findUnique).not.toHaveBeenCalled();
  });

  it("una tienda sigue guardando todas las claves de hoy", async () => {
    comoComercio({ tipoComercio: "TIENDA" });
    const tx = armarTx();
    rolExistente();
    const res = await editar(["caja:page", "caja_supervision:get", "comprobantes:set"]);
    expect(res.status).toBe(200);
    expect(tx.permiso.upsert).toHaveBeenCalledTimes(3);
  });
});

// ---------------------------------------------------------------------------
// SPEC-CALLE-001 R1 y C6: permisos de la preventa según esté prendida o no.
// ---------------------------------------------------------------------------
describe("roles - permisos del módulo de preventa", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2,
      usuarioId: 5,
      isSuperAdmin: false,
      isAdministrador: true,
      permissions: [],
      tipoComercio: "PROVEEDOR",
    } as any);
  });

  const modulo = (activo: boolean) =>
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      ModuloPreventaActivo: activo,
    } as any);

  /** Edita un rol que tiene `actuales` y devuelve la respuesta y las claves que se guardaron. */
  async function editar(actuales: string[], pedidos: string[]) {
    const guardadas: string[] = [];
    vi.mocked(prisma.perfiles.findFirst).mockResolvedValueOnce({
      Id: 7n,
      Descripcion: "Preventista",
      Tipo: "EMPLEADO",
      PerfilPermiso: actuales.map((Clave) => ({ Permiso: { Clave, EstaEliminado: false } })),
    } as any);
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: any) =>
      fn({
        $executeRaw: vi.fn(),
        perfiles: {
          update: vi.fn(),
          findFirst: vi.fn(async () => ({
            Id: 7n, Descripcion: "Preventista", Tipo: "EMPLEADO", PerfilUsuario: [], PerfilPermiso: [],
          })),
        },
        perfilPermiso: { deleteMany: vi.fn(), createMany: vi.fn() },
        permiso: {
          upsert: vi.fn(async ({ where }: any) => {
            guardadas.push(where.Clave);
            return { Id: 1n, Clave: where.Clave };
          }),
        },
      }),
    );
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/roles", {
        method: "PATCH",
        body: JSON.stringify({ Id: 7, nombre: "Preventista", tipo: "EMPLEADO", permisos: pedidos }),
      }),
    );
    return { res, guardadas };
  }

  it("prendido: se guarda lo pedido", async () => {
    modulo(true);
    const { res, guardadas } = await editar(["calle_preventa:get"], ["calle_preventa:set"]);
    expect(res.status).toBe(200);
    expect(guardadas).toEqual(["calle_preventa:set"]);
  });

  it("apagado: el rol conserva los suyos aunque no lleguen", async () => {
    modulo(false);
    const { res, guardadas } = await editar(["calle_preventa:get", "ventas:get"], ["caja:get"]);
    expect(res.status).toBe(200);
    expect(guardadas).toEqual(["caja:get", "calle_preventa:get"]);
  });

  it("apagado: no se pueden sumar, ni al editar ni al crear", async () => {
    modulo(false);
    const { res, guardadas } = await editar([], ["preventa:get"]);
    expect(res.status).toBe(400);
    expect(guardadas).toEqual([]);

    const alta = await POST(
      new NextRequest("http://localhost:3000/api/roles", {
        method: "POST",
        body: JSON.stringify({ nombre: "Calle", tipo: "EMPLEADO", permisos: ["preventa:get"] }),
      }),
    );
    expect(alta.status).toBe(400);
  });

  it("sin permisos de preventa de por medio, no consulta el módulo", async () => {
    await editar(["ventas:get"], ["caja:get"]);
    expect(prisma.perfilProveedor.findUnique).not.toHaveBeenCalled();
  });

  it("una tienda no puede guardarlos", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({
      tenantId: 2, usuarioId: 5, isAdministrador: true, isSuperAdmin: false, tipoComercio: "TIENDA",
    } as any);
    const { res } = await editar([], ["preventa:get"]);
    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.findUnique).not.toHaveBeenCalled();
  });
});
