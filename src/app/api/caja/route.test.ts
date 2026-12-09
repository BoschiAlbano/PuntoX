/**
 * Tests para la API de caja (GET, POST abrir, PATCH cerrar).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 * Usa getAuthContext; mismo patrón de mocks y casos 401/400/200.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, after } from "next/server";
import { enviarEmailCierreCaja } from "@/lib/caja/emailCierre";
import { GET, POST, PATCH } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { PermisoError } from "@/lib/requirePermiso";
import { bloquearClave } from "@/lib/db/lock";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
vi.mock("@/DB/prisma", () => {
  const prismaMock: any = {
    caja: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
    usuario: { findFirst: vi.fn() },
    // Guard de cierre: comprobantes pendientes de cobro
    comprobante: { count: vi.fn() },
    // Al cerrar, se marcan como leídas las notificaciones de la caja
    // Al abrir con una caja ya abierta se avisa (anti-spam: findFirst + create)
    notificacion: {
      updateMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  };
  // La transacción interactiva usa el mismo mock como cliente `tx`
  prismaMock.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) =>
    fn(prismaMock),
  );
  return { default: prismaMock };
});
// El lock advisory necesita Postgres real: acá solo se verifica que se llame
vi.mock("@/lib/db/lock", () => ({ bloquearClave: vi.fn() }));
// after() de Next solo funciona dentro de un request real: se captura el callback.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/lib/caja/emailCierre", () => ({ enviarEmailCierreCaja: vi.fn() }));
vi.mock("@/lib/sucursal/verifyUserBranch", () => ({
  verifyUserBranchAccess: vi.fn(),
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
const authOk = {
  user: { id: "auth-1" },
  tenantId: 1,
};

describe("GET /api/caja", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 401 si no está autenticado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No autenticado", 401),
    );
    const req = new NextRequest("http://localhost:3000/api/caja");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(401);
    expect(data.error ?? data.message).toBeDefined();
  });

  it("retorna 200 con data y pagination cuando está autenticado", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
    const req = new NextRequest("http://localhost:3000/api/caja");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.data).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(Array.isArray(data.data)).toBe(true);
  });
});

describe("POST /api/caja", () => {
  beforeEach(() => vi.clearAllMocks());

  it("retorna 401 si no está autenticado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No autenticado", 401),
    );
    const req = new NextRequest("http://localhost:3000/api/caja", {
      method: "POST",
      body: JSON.stringify({ montoInicial: 0 }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("retorna 400 con error cuando el body es inválido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/caja", {
      method: "POST",
      body: JSON.stringify({ montoInicial: -100 }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con caja creada cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 1,
      TenantId: 1,
      UsuarioAperturaId: 1,
      MontoInicial: 0,
      Usuario_Caja_UsuarioAperturaIdToUsuario: null,
    } as any);
    const req = new NextRequest("http://localhost:3000/api/caja", {
      method: "POST",
      body: JSON.stringify({ montoInicial: 0 }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.caja).toBeDefined();
    expect(data.caja.Id).toBe(1);
  });
});

describe("PATCH /api/caja", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Por defecto no hay comprobantes pendientes de cobro (no bloquea el cierre)
    vi.mocked(prisma.comprobante.count).mockResolvedValue(0);
  });

  it("retorna 401 si no está autenticado", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(
      new PermisoError("No autenticado", 401),
    );
    const req = new NextRequest(
      "http://localhost:3000/api/caja?accion=cerrar",
      {
        method: "PATCH",
        body: JSON.stringify({ montoCierre: 100 }),
      },
    );
    const res = await PATCH(req);
    expect(res.status).toBe(401);
  });

  it("retorna 400 cuando no tiene caja abierta", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    const req = new NextRequest(
      "http://localhost:3000/api/caja?accion=cerrar",
      {
        method: "PATCH",
        body: JSON.stringify({ montoCierre: 100 }),
      },
    );
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBe("No hay una caja abierta en esta sucursal");
  });

  it("retorna 400 cuando hay comprobantes pendientes de cobro", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(prisma.comprobante.count).mockResolvedValue(2);
    const req = new NextRequest(
      "http://localhost:3000/api/caja?accion=cerrar",
      {
        method: "PATCH",
        body: JSON.stringify({ montoCierre: 100 }),
      },
    );
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.pendientesCount).toBe(2);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("retorna 400 con error cuando el body para cerrar es inválido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: 1,
      UsuarioAperturaId: 1,
      Usuario_Caja_UsuarioCierreIdToUsuario: null,
    } as any);
    const req = new NextRequest(
      "http://localhost:3000/api/caja?accion=cerrar",
      {
        method: "PATCH",
        body: JSON.stringify({ montoCierre: -50 }),
      },
    );
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toBeDefined();
  });

  it("retorna 200 con caja cerrada cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst)
      .mockResolvedValueOnce({
        Id: 1,
        TenantId: 1,
        UsuarioAperturaId: 1,
        UsuarioCierreId: null,
        Usuario_Caja_UsuarioCierreIdToUsuario: null,
      } as any)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 1 } as any);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockResolvedValue({
      Id: 1,
      TenantId: 1,
      UsuarioAperturaId: 1,
      UsuarioCierreId: 1,
      Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 1, Nombre: "user" },
    } as any);
    const req = new NextRequest(
      "http://localhost:3000/api/caja?accion=cerrar",
      {
        method: "PATCH",
        body: JSON.stringify({ montoCierre: 100 }),
      },
    );
    const res = await PATCH(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.caja).toBeDefined();
    expect(data.caja.UsuarioCierreId).toBe(1);
    // El email de cierre se programa en segundo plano para la caja cerrada
    expect(after).toHaveBeenCalledTimes(1);
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<unknown>)();
    expect(enviarEmailCierreCaja).toHaveBeenCalledWith(1, 1n);
  });
});

// ---------------------------------------------------------------------------
// SPEC-COR-001, Tarea 7: A13 (403 sin acceso a la sucursal), A16 (aperturas
// simultáneas: lock + búsqueda + alta en una transacción), A17 (cierre
// condicional con 409), D5, D9 y R4.
// ---------------------------------------------------------------------------

function reqAbrir(query = "", body: unknown = { montoInicial: 100 }) {
  return new NextRequest(`http://localhost:3000/api/caja${query}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function reqCerrar(body: unknown = { montoCierre: 100 }) {
  return new NextRequest("http://localhost:3000/api/caja?accion=cerrar", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

describe("POST /api/caja - acceso a sucursal (A13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.caja.create).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
  });

  it("?sucursalId= sin acceso devuelve 403 y no abre caja", async () => {
    vi.mocked(verifyUserBranchAccess).mockResolvedValue(null as any);

    const res = await POST(reqAbrir("?sucursalId=99"));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error).toBe("No tienes acceso a la sucursal solicitada");
    expect(verifyUserBranchAccess).toHaveBeenCalledWith(1n, "auth-1", "99");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("no cae silenciosamente a 'sin sucursal' cuando se pidió una sucursal sin acceso", async () => {
    vi.mocked(verifyUserBranchAccess).mockResolvedValue(null as any);

    await POST(reqAbrir("?sucursalId=99"));

    expect(prisma.caja.create).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalledWith(
      expect.anything(),
      "caja:1:0",
    );
  });

  it("con acceso a la sucursal abre la caja en esa sucursal", async () => {
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 5n, Nombre: "Suc5" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(200);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.caja.create).mock.calls[0][0] as any;
    expect(arg.data.SucursalId).toBe(5n);
    expect(arg.data.TenantId).toBe(1n);
  });

  it("sin ?sucursalId= abre con SucursalId null como hasta ahora (sin consultar acceso)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    const res = await POST(reqAbrir());

    expect(res.status).toBe(200);
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
    const arg = vi.mocked(prisma.caja.create).mock.calls[0][0] as any;
    expect(arg.data.SucursalId).toBeNull();
  });
});

describe("POST /api/caja - lock y unicidad de caja abierta (A16, D5, R4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.caja.create).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1 } as any);
  });

  it("toma el lock caja:{tenantId}:{sucursalId} dentro de la transacción, con el mismo tx", async () => {
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 5n, Nombre: "Suc5" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    await POST(reqAbrir("?sucursalId=5"));

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // Lock por sucursal y, después, lock por usuario (una sola caja abierta por usuario)
    expect(bloquearClave).toHaveBeenCalledTimes(2);
    // El mock de $transaction pasa el propio prisma como tx
    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja:1:5");
  });

  it("sin sucursal la clave del lock termina en :0", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    await POST(reqAbrir());

    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja:1:0");
  });

  it("el lock se toma ANTES de buscar la caja abierta y esta antes de crear", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    await POST(reqAbrir());

    const orden = (m: unknown) =>
      (m as { mock: { invocationCallOrder: number[] } }).mock
        .invocationCallOrder[0];
    const lock = orden(bloquearClave);
    const buscar = orden(prisma.caja.findFirst);
    const crear = orden(prisma.caja.create);
    expect(lock).toBeLessThan(buscar);
    expect(buscar).toBeLessThan(crear);
  });

  it("búsqueda y alta ocurren dentro de la misma transacción (después de abrirla)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
    } as any);

    await POST(reqAbrir());

    const orden = (m: unknown) =>
      (m as { mock: { invocationCallOrder: number[] } }).mock
        .invocationCallOrder[0];
    expect(orden(prisma.$transaction)).toBeLessThan(orden(bloquearClave));
  });

  it("caja ya abierta: responde el 400 de hoy y no crea otra", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: 7n,
      FechaApertura: new Date("2026-12-09T12:00:00Z"),
      Usuario_Caja_UsuarioAperturaIdToUsuario: {
        Id: 2n,
        Nombre: "maria",
        Persona_Empleado: [{ Persona: { Nombre: "María", Apellido: "Gómez" } }],
      },
    } as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const res = await POST(reqAbrir());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(
      "Hay una caja abierta por María Gómez. Cerrá el turno anterior antes de abrir una nueva caja.",
    );
    expect(data.cajaAbierta.Id).toBe(7);
    expect(data.cajaAbierta.UsuarioApertura).toBe("María Gómez");
    expect(bloquearClave).toHaveBeenCalledTimes(1);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("caja ya abierta: crea la notificación de advertencia si no había una sin leer", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: 7n,
      FechaApertura: new Date("2026-12-09T12:00:00Z"),
      Usuario_Caja_UsuarioAperturaIdToUsuario: { Id: 2n, Nombre: "maria" },
    } as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    await POST(reqAbrir());

    expect(prisma.notificacion.create).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any;
    expect(arg.data.EntidadTipo).toBe("CAJA");
    expect(arg.data.EntidadId).toBe("7");
  });

  it("caja ya abierta: no duplica la notificación si ya hay una sin leer (anti-spam)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue({
      Id: 7n,
      FechaApertura: new Date("2026-12-09T12:00:00Z"),
      Usuario_Caja_UsuarioAperturaIdToUsuario: { Id: 2n, Nombre: "maria" },
    } as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({
      Id: 1n,
    } as any);

    const res = await POST(reqAbrir());

    expect(res.status).toBe(400);
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("dos aperturas simultáneas: una abre y la otra recibe el 400 de caja abierta", async () => {
    // Simula el efecto del lock: la 2da apertura ve la caja que creó la 1ra.
    const cajaCreada = {
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 1n,
      FechaApertura: new Date("2026-12-09T12:00:00Z"),
      Usuario_Caja_UsuarioAperturaIdToUsuario: { Id: 1, Nombre: "user" },
    };
    vi.mocked(prisma.caja.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(cajaCreada as any);
    vi.mocked(prisma.caja.create).mockResolvedValue(cajaCreada as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const [r1, r2] = await Promise.all([
      POST(reqAbrir()),
      POST(reqAbrir()),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
    // La que abre toma el lock por sucursal y por usuario; la otra corta tras el de sucursal
    expect(bloquearClave).toHaveBeenCalledTimes(3);
  });

  it("body inválido con caja libre sigue dando 400 y no crea", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await POST(reqAbrir("", { montoInicial: -1 }));

    expect(res.status).toBe(400);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/caja?accion=cerrar - cierre condicional (A17, D9)", () => {
  const cajaAbierta = {
    Id: 7n,
    TenantId: 1n,
    UsuarioAperturaId: 1n,
    UsuarioCierreId: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.caja.updateMany).mockReset();
    vi.mocked(prisma.caja.findUniqueOrThrow).mockReset();
    vi.mocked(prisma.comprobante.count).mockResolvedValue(0);
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 1n, Nombre: "Suc1" },
    } as any);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaAbierta as any);
  });

  it("cierra con updateMany condicional: where { Id, FechaCierre: null }", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 1 } as any);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockResolvedValue({
      ...cajaAbierta,
      UsuarioCierreId: 3n,
      Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 3, Nombre: "user" },
    } as any);

    await PATCH(reqCerrar({ montoCierre: 250 }));

    expect(prisma.caja.updateMany).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ Id: 7n, FechaCierre: null });
    expect(arg.data.UsuarioCierreId).toBe(3n);
    expect(arg.data.MontoCierre).toBe(250);
    expect(arg.data.FechaCierre).toBeInstanceOf(Date);
  });

  it("count 1: responde 200 con la caja cerrada y programa el mail y la notificación", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 1 } as any);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockResolvedValue({
      ...cajaAbierta,
      UsuarioCierreId: 3n,
      Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 3, Nombre: "user" },
    } as any);

    const res = await PATCH(reqCerrar());
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.caja.Id).toBe(7);
    expect(data.caja.UsuarioCierreId).toBe(3);
    expect(data.caja.UsuarioCierre).toEqual({
      Id: 3,
      Nombre: "user",
      NombreCompleto: "user",
    });
    expect(prisma.caja.findUniqueOrThrow).toHaveBeenCalledTimes(1);
    expect(prisma.notificacion.updateMany).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<unknown>)();
    expect(enviarEmailCierreCaja).toHaveBeenCalledWith(7n, 1n);
  });

  it("count 0: responde 409 'La caja ya fue cerrada'", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 0 } as any);

    const res = await PATCH(reqCerrar());
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe("La caja ya fue cerrada");
  });

  it("count 0: no envía el mail ni toca las notificaciones ni relee la caja", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 0 } as any);

    await PATCH(reqCerrar());

    expect(after).not.toHaveBeenCalled();
    expect(enviarEmailCierreCaja).not.toHaveBeenCalled();
    expect(prisma.notificacion.updateMany).not.toHaveBeenCalled();
    expect(prisma.caja.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("dos cierres de la misma caja: uno cierra (200) y el otro recibe 409", async () => {
    vi.mocked(prisma.caja.updateMany)
      .mockResolvedValueOnce({ count: 1 } as any)
      .mockResolvedValueOnce({ count: 0 } as any);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockResolvedValue({
      ...cajaAbierta,
      UsuarioCierreId: 3n,
      Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 3, Nombre: "user" },
    } as any);

    const [r1, r2] = await Promise.all([
      PATCH(reqCerrar()),
      PATCH(reqCerrar()),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(after).toHaveBeenCalledTimes(1);
    expect(prisma.notificacion.updateMany).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// SPEC-VENT-001, Tarea 7: D8 (una sola caja abierta por usuario en todo el
// comercio). Después del control por sucursal, abrir con otra caja propia
// abierta en cualquier sucursal da 400 y no crea nada.
// ---------------------------------------------------------------------------

describe("POST /api/caja - una caja abierta por usuario (D8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.caja.create).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(verifyUserBranchAccess).mockResolvedValue({
      sucursal: { Id: 5n, Nombre: "Suc5" },
    } as any);
  });

  /** 1ra búsqueda (control por sucursal): libre. 2da (caja propia): la que se pasa. */
  function cajaPropia(valor: unknown) {
    vi.mocked(prisma.caja.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(valor as any);
  }

  it("con una caja propia abierta en otra sucursal responde 400 con el nombre de esa sucursal", async () => {
    cajaPropia({ Id: 9n, Sucursal: { Nombre: "Sucursal Norte" } });

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe("Ya tenés una caja abierta en Sucursal Norte");
  });

  it("no crea la caja ni notifica cuando ya tiene una abierta en otra sucursal", async () => {
    cajaPropia({ Id: 9n, Sucursal: { Nombre: "Sucursal Norte" } });

    await POST(reqAbrir("?sucursalId=5"));

    expect(prisma.caja.create).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("si la caja propia no tiene sucursal (SucursalId null) el mensaje dice 'otra sucursal'", async () => {
    cajaPropia({ Id: 9n, Sucursal: null });

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe("Ya tenés una caja abierta en otra sucursal");
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("busca la caja propia por comercio y usuario, sin cerrar ni eliminada", async () => {
    cajaPropia(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 3n,
    } as any);

    await POST(reqAbrir("?sucursalId=5"));

    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(2);
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[1][0] as any).where;
    expect(where).toMatchObject({
      TenantId: 1n,
      UsuarioAperturaId: 3n,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
    });
    // Sin filtro de sucursal: vale cualquiera
    expect(where).not.toHaveProperty("SucursalId");
  });

  it("toma el lock por usuario caja-usuario:{tenant}:{usuario} con el mismo tx", async () => {
    cajaPropia({ Id: 9n, Sucursal: { Nombre: "Sucursal Norte" } });

    await POST(reqAbrir("?sucursalId=5"));

    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja:1:5");
    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja-usuario:1:3");
  });

  it("el lock por usuario va después del de la sucursal y antes de buscar la caja propia y de crear", async () => {
    cajaPropia(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 3n,
    } as any);

    await POST(reqAbrir("?sucursalId=5"));

    const lockSucursal = vi
      .mocked(bloquearClave)
      .mock.calls.findIndex((c) => c[1] === "caja:1:5");
    const lockUsuario = vi
      .mocked(bloquearClave)
      .mock.calls.findIndex((c) => c[1] === "caja-usuario:1:3");
    expect(lockSucursal).toBeGreaterThanOrEqual(0);
    expect(lockUsuario).toBeGreaterThan(lockSucursal);

    const ordenLockUsuario = vi.mocked(bloquearClave).mock.invocationCallOrder[lockUsuario];
    const ordenBuscarPropia = vi.mocked(prisma.caja.findFirst).mock.invocationCallOrder[1];
    const ordenCrear = vi.mocked(prisma.caja.create).mock.invocationCallOrder[0];
    expect(ordenLockUsuario).toBeLessThan(ordenBuscarPropia);
    expect(ordenBuscarPropia).toBeLessThan(ordenCrear);
  });

  it("sin caja propia abierta abre normalmente (200) en la sucursal pedida", async () => {
    cajaPropia(null);
    vi.mocked(prisma.caja.create).mockResolvedValue({
      Id: 10n,
      TenantId: 1n,
      UsuarioAperturaId: 3n,
    } as any);

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.caja.Id).toBe(10);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
    expect((vi.mocked(prisma.caja.create).mock.calls[0][0] as any).data.SucursalId).toBe(5n);
  });

  it("la caja abierta de la sucursal (de otro usuario) se controla primero: responde su 400 de hoy y no toma el lock por usuario", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValueOnce({
      Id: 7n,
      FechaApertura: new Date("2026-12-09T12:00:00Z"),
      Usuario_Caja_UsuarioAperturaIdToUsuario: { Id: 2n, Nombre: "maria" },
    } as any);
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toBe(
      "Hay una caja abierta por maria. Cerrá el turno anterior antes de abrir una nueva caja.",
    );
    expect(bloquearClave).not.toHaveBeenCalledWith(prisma, "caja-usuario:1:3");
    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("sin ?sucursalId= (sucursal null) también controla la caja propia en otra sucursal", async () => {
    cajaPropia({ Id: 9n, Sucursal: { Nombre: "Sucursal Norte" } });

    const res = await POST(reqAbrir());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toBe("Ya tenés una caja abierta en Sucursal Norte");
    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja:1:0");
    expect(bloquearClave).toHaveBeenCalledWith(prisma, "caja-usuario:1:3");
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });
});
