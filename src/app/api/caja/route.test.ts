/**
 * Tests para la API de caja (GET, POST abrir, PATCH cerrar).
 * Estructura de referencia: src/app/api/marcas/route.test.ts
 * Usa getAuthContext; mismo patrón de mocks y casos 401/400/200.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { NextRequest, after } from "next/server";
import { enviarEmailCierreCaja } from "@/lib/caja/emailCierre";
import { GET, POST, PATCH, abrirCajaSchema, cerrarCajaSchema } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { verifyUserBranchAccess } from "@/lib/sucursal/verifyUserBranch";
import { PermisoError } from "@/lib/requirePermiso";
import { createError } from "@/lib/errors/types";
import {
  bloquearClave,
  bloquearClaveCompartida,
  configurarTimeoutLocks,
} from "@/lib/db/lock";
import {
  consultarCajaPorId,
  consultarSesionCaja,
  resolverSesionCaja,
} from "@/lib/caja/sesionCaja";
import { resolverModalidadSucursal } from "@/lib/caja/configuracionModalidad";
import { calcularGananciaVentasCaja } from "@/lib/caja/ganancias";
import { resolverAutorizacionCaja } from "@/lib/caja/autorizacionCaja";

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
    sucursal: { findFirst: vi.fn() },
    // Ledger del resumen financiero (T13): FormaPago de la caja con sus contextos
    formaPago: { findMany: vi.fn() },
    movimientoRendicion: { findMany: async () => [] },
    // Conciliación del cierre con DetalleCaja
    detalleCaja: { findMany: vi.fn() },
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
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));
// La sesión de caja (con su propio test) y la modalidad efectiva se mockean:
// acá se verifica el orden y las validaciones de la ruta. Lo demás es real.
vi.mock("@/lib/caja/sesionCaja", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/caja/sesionCaja")>()),
  resolverSesionCaja: vi.fn(),
  consultarSesionCaja: vi.fn(),
  consultarCajaPorId: vi.fn(),
}));
// Autorización de los titulares de las otras cajas (última caja operativa): sin Prisma real.
vi.mock("@/lib/caja/autorizacionCaja", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/caja/autorizacionCaja")>()),
  resolverAutorizacionCaja: vi.fn(),
}));
vi.mock("@/lib/caja/configuracionModalidad", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/caja/configuracionModalidad")>()),
  resolverModalidadSucursal: vi.fn(),
}));
// after() de Next solo funciona dentro de un request real: se captura el callback.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/lib/caja/emailCierre", () => ({ enviarEmailCierreCaja: vi.fn() }));
// La ganancia de ventas se calcula con consultas propias: acá se fija un valor.
vi.mock("@/lib/caja/ganancias", () => ({
  calcularGananciaVentasCaja: vi.fn(async () => 0),
}));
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

  it("retorna 200 con data y pagination (sin sucursal: cajas históricas, solo ADMINISTRADOR)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isAdministrador: true } as any);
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

// ---------------------------------------------------------------------------
// CAJA-001 T06: apertura de caja con sesión común, locks y modalidad.
// `resolverSesionCaja` (con su propio test) y `resolverModalidadSucursal` se
// mockean: acá se verifica el orden de la ruta, las validaciones y la respuesta.
// ---------------------------------------------------------------------------

/** Autorización de caja con todo concedido; se pisa lo que cada caso necesita. */
function autorizacionDe(over: Record<string, unknown> = {}) {
  return {
    tenantId: 1n,
    usuarioId: 3n,
    sucursalId: 5n,
    usuarioActivo: true,
    esSuperAdmin: false,
    esAdministrador: false,
    rolesIds: [],
    permisos: [],
    sucursalDelTenant: true,
    sucursalActiva: true,
    accesoSucursal: true,
    consultarCaja: true,
    operarCaja: true,
    supervisarConsulta: false,
    cierreExcepcional: false,
    ...over,
  };
}

const CAPACIDADES_NINGUNA = {
  consultar: true,
  operar: false,
  cerrarOrdinariamente: false,
  cerrarExcepcionalmente: false,
};

/** Sesión devuelta por `resolverSesionCaja` / `consultarSesionCaja`. */
function sesionDe(over: Record<string, unknown> = {}) {
  const caja = (over.caja ?? null) as Record<string, unknown> | null;
  return {
    caja,
    modalidad: caja ? (caja.ModalidadCaja ?? "TURNO_UNICO") : null,
    modalidadCajasAbiertas: caja ? (caja.ModalidadCaja ?? "TURNO_UNICO") : null,
    responsableId: caja ? (caja.UsuarioAperturaId ?? 1n) : null,
    esResponsable: false,
    suspendida: false,
    autorizacion: autorizacionDe(),
    capacidades: CAPACIDADES_NINGUNA,
    ...over,
  };
}

/** Caja abierta de la sucursal 5 por otro usuario (María Gómez). */
function cajaAjena(over: Record<string, unknown> = {}) {
  return {
    Id: 7n,
    TenantId: 1n,
    SucursalId: 5n,
    UsuarioAperturaId: 2n,
    ModalidadCaja: "TURNO_UNICO",
    FechaApertura: new Date("2026-12-09T12:00:00Z"),
    Usuario_Caja_UsuarioAperturaIdToUsuario: {
      Id: 2n,
      Nombre: "maria",
      Persona_Empleado: { Persona: { Nombre: "María", Apellido: "Gómez" } },
    },
    ...over,
  };
}

function modalidadDe(efectiva: string) {
  return {
    modalidadCajaPropia: null,
    modalidadCajaEfectiva: efectiva,
    modalidadHeredada: true,
  };
}

describe("POST /api/caja - sesión autenticada y entrada", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(resolverSesionCaja).mockReset();
    vi.mocked(resolverModalidadSucursal).mockReset();
  });

  it("sin sesión: 401 y no abre transacción", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("pide el permiso caja:set a la sesión", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "caja:set",
    });
  });

  it("usuario inexistente: 401 'Usuario no encontrado' y no abre transacción", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin sucursalId: 400 (ya no se abre una caja sin sucursal) y no toma locks", async () => {
    const res = await POST(reqAbrir());
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error.message).toContain("sucursal");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(configurarTimeoutLocks).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it.each(["abc", "0", "-3", "5.5", "5;DROP", "1234567890123456789", ""])(
    "sucursalId inválido (%j): 400",
    async (valor) => {
      const res = await POST(reqAbrir(`?sucursalId=${encodeURIComponent(valor)}`));

      expect(res.status).toBe(400);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it("body inválido: 400 antes de la transacción (no se toman locks por un pedido inválido)", async () => {
    const res = await POST(reqAbrir("?sucursalId=5", { montoInicial: -100 }));

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("body que no es JSON: 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/caja?sucursalId=5", {
      method: "POST",
      body: "no-es-json{",
    });

    const res = await POST(req);

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("POST /api/caja - locks, validaciones y alta (CAJA-001 T06)", () => {
  /** Llamadas relevantes en orden, para verificar el orden único de adquisición. */
  let llamadas: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    llamadas = [];
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(prisma.caja.create).mockReset();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(configurarTimeoutLocks).mockImplementation((async () => {
      llamadas.push("timeout");
    }) as never);
    vi.mocked(bloquearClaveCompartida).mockImplementation((async (_tx: unknown, clave: string) => {
      llamadas.push(`compartido:${clave}`);
    }) as never);
    vi.mocked(resolverSesionCaja).mockReset();
    vi.mocked(resolverSesionCaja).mockImplementation((async () => {
      llamadas.push("sesion(auth compartida -> caja:1:5 exclusivo -> lee la caja)");
      return sesionDe();
    }) as never);
    vi.mocked(resolverModalidadSucursal).mockReset();
    vi.mocked(resolverModalidadSucursal).mockImplementation((async () => {
      llamadas.push("modalidad");
      return modalidadDe("TURNO_UNICO");
    }) as never);
    vi.mocked(prisma.caja.create).mockImplementation((async ({ data }: any) => {
      llamadas.push("create");
      return { Id: 10n, TenantId: 1n, UsuarioAperturaId: 3n, ...data };
    }) as never);
  });

  const datosCreados = () =>
    (vi.mocked(prisma.caja.create).mock.calls[0][0] as any).data as Record<string, unknown>;

  it("orden exacto: timeout -> caja-config COMPARTIDO -> sesión (auth compartida, caja exclusivo, lectura) -> modalidad -> alta", async () => {
    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(200);
    expect(llamadas).toEqual([
      "timeout",
      "compartido:caja-config:1",
      "sesion(auth compartida -> caja:1:5 exclusivo -> lee la caja)",
      "modalidad",
      "create",
    ]);
  });

  it("una sola transacción: todo recibe el mismo tx y la transacción se abre antes de cualquier lock", async () => {
    await POST(reqAbrir("?sucursalId=5"));

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // el mock de $transaction usa el propio prisma como tx
    expect(configurarTimeoutLocks).toHaveBeenCalledWith(prisma);
    expect(bloquearClaveCompartida).toHaveBeenCalledWith(prisma, "caja-config:1");
    expect(resolverSesionCaja).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 3n,
      sucursalId: 5n,
    });
    expect(resolverModalidadSucursal).toHaveBeenCalledWith(prisma, 1, 5n);
    expect(ORDEN(prisma.$transaction)).toBeLessThan(ORDEN(configurarTimeoutLocks));
  });

  it("el timeout de la transacción (30 s) es mayor que el lock_timeout (5 s)", async () => {
    await POST(reqAbrir("?sucursalId=5"));

    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
  });

  it("caja-config va en modo compartido: la ruta no toma ningún lock exclusivo por su cuenta ni el viejo caja-usuario", async () => {
    await POST(reqAbrir("?sucursalId=5"));

    // el exclusivo de la sucursal lo toma resolverSesionCaja (mockeado acá)
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(vi.mocked(bloquearClaveCompartida).mock.calls.map((c) => c[1])).toEqual([
      "caja-config:1",
    ]);
  });

  it("sucursal de otro comercio o inexistente: 404 y no crea", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          sucursalDelTenant: false,
          sucursalActiva: false,
          accesoSucursal: false,
          operarCaja: false,
        }),
      }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=999"));

    expect(res.status).toBe(404);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("sucursal inactiva: 404 y no crea", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ sucursalActiva: false, operarCaja: false }),
      }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(404);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("sin acceso a la sucursal: 403 y no crea", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          accesoSucursal: false,
          consultarCaja: false,
          operarCaja: false,
        }),
      }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error.message).toBe("No tienes acceso a la sucursal solicitada");
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("sin caja:set efectivo (releído de la base): 403 aunque el token lo traiga, y no crea", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ autorizacion: autorizacionDe({ operarCaja: false }) }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(403);
    expect(prisma.caja.create).not.toHaveBeenCalled();
    expect(resolverModalidadSucursal).not.toHaveBeenCalled();
  });

  it("usuario bloqueado (usuarioActivo false => operarCaja false): 403", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          usuarioActivo: false,
          accesoSucursal: false,
          operarCaja: false,
        }),
      }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(403);
  });

  it("modalidad efectiva POR_USUARIO sin caja propia: abre (ya no hay 409 por modalidad) y copia la modalidad", async () => {
    vi.mocked(resolverModalidadSucursal).mockResolvedValue(
      modalidadDe("POR_USUARIO") as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
    expect(datosCreados()).toMatchObject({
      UsuarioAperturaId: 3n,
      SucursalId: 5n,
      ModalidadCaja: "POR_USUARIO",
    });
    expect(data.caja.ModalidadCaja).toBe("POR_USUARIO");
  });

  it("sucursal sin modalidad resoluble: 404", async () => {
    vi.mocked(resolverModalidadSucursal).mockResolvedValue(null as never);

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(404);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("TURNO_UNICO con caja abierta por otro: 409 con quién la abrió, avisa y no crea", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toBe(
      "Hay una caja abierta por María Gómez. Cerrá el turno anterior antes de abrir una nueva caja.",
    );
    expect(data.cajaAbierta).toMatchObject({
      Id: 7,
      UsuarioApertura: "María Gómez",
      ModalidadCaja: "TURNO_UNICO",
    });
    expect(prisma.caja.create).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).toHaveBeenCalledTimes(1);
    expect((vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any).data).toMatchObject({
      EntidadTipo: "CAJA",
      EntidadId: "7",
      UsuarioId: null,
    });
  });

  it("TURNO_UNICO con caja abierta: no duplica el aviso si ya hay uno sin leer", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as any);

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(409);
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("COMPARTIDA con caja abierta por otro: 409 que lo dice y sin aviso de 'cerrá el turno'", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena({ ModalidadCaja: "COMPARTIDA" }) }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toContain("caja compartida abierta por María Gómez");
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("el propio usuario ya tiene la caja abierta en esa sucursal: 409 'Ya tenés una caja abierta' sin aviso", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena({ UsuarioAperturaId: 3n }) }) as never,
    );

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toBe("Ya tenés una caja abierta en esta sucursal.");
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("una caja propia abierta en OTRA sucursal no impide abrir esta (CAJA-4 por sucursal)", async () => {
    // La sesión se resuelve solo con la sucursal 5: la caja de la 9 ni se consulta.
    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(200);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
    // ya no hay una búsqueda de caja propia en todo el comercio
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(vi.mocked(resolverSesionCaja).mock.calls[0][1]).toMatchObject({ sucursalId: 5n });
  });

  it.each(["TURNO_UNICO", "COMPARTIDA"])(
    "abre la caja copiando la modalidad efectiva (%s) y con el usuario como responsable",
    async (efectiva) => {
      vi.mocked(resolverModalidadSucursal).mockResolvedValue(modalidadDe(efectiva) as never);

      const res = await POST(reqAbrir("?sucursalId=5", { montoInicial: 1234.5 }));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(datosCreados()).toMatchObject({
        TenantId: 1n,
        SucursalId: 5n,
        UsuarioAperturaId: 3n,
        ModalidadCaja: efectiva,
        MontoInicial: 1234.5,
      });
      expect(data.caja.ModalidadCaja).toBe(efectiva);
      expect(data.caja.Id).toBe(10);
    },
  );

  it("todos los acumuladores y la ganancia nacen en 0; nace abierta y sin cierre", async () => {
    await POST(reqAbrir("?sucursalId=5"));

    const d = datosCreados();
    for (const campo of [
      "TotalEntradaEfectivo",
      "TotalSalidaEfectivo",
      "TotalEntradaTarjeta",
      "TotalSalidaTarjeta",
      "TotalEntradaCheque",
      "TotalSalidaCheque",
      "TotalEntradaCtaCte",
      "TotalSalidaCtaCte",
      "TotalEntradaTransf",
      "TotalSalidaTransf",
      "Ganancia",
    ]) {
      expect(d[campo], campo).toBe(0);
    }
    expect(d.FechaApertura).toBeInstanceOf(Date);
    expect(d.EstaEliminado).toBe(false);
    for (const campo of ["FechaCierre", "UsuarioCierreId", "MontoCierre"]) {
      expect(d, campo).not.toHaveProperty(campo);
    }
  });

  it("el comercio, la sucursal y la modalidad salen de la sesión y la base: un body con tenantId/SucursalId/ModalidadCaja se ignora", async () => {
    await POST(
      reqAbrir("?sucursalId=5", {
        montoInicial: 10,
        tenantId: 999,
        SucursalId: 77,
        ModalidadCaja: "COMPARTIDA",
        UsuarioAperturaId: 55,
      }),
    );

    expect(datosCreados()).toMatchObject({
      TenantId: 1n,
      SucursalId: 5n,
      UsuarioAperturaId: 3n,
      ModalidadCaja: "TURNO_UNICO",
    });
  });

  it("dos aperturas simultáneas de la misma sucursal: una abre (200) y la otra ve la caja y recibe 409", async () => {
    // Simula el efecto del lock exclusivo: la 2da apertura ya ve la caja de la 1ra.
    vi.mocked(resolverSesionCaja)
      .mockResolvedValueOnce(sesionDe() as never)
      .mockResolvedValueOnce(
        sesionDe({ caja: cajaAjena({ Id: 10n, UsuarioAperturaId: 4n }) }) as never,
      );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const [r1, r2] = await Promise.all([
      POST(reqAbrir("?sucursalId=5")),
      POST(reqAbrir("?sucursalId=5")),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(prisma.caja.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["lock vencido 55P03", Object.assign(new Error("lock timeout"), { code: "55P03" })],
    ["deadlock 40P01", Object.assign(new Error("deadlock"), { code: "40P01" })],
    ["serialización 40001", Object.assign(new Error("serializacion"), { code: "40001" })],
    ["Prisma P2034", Object.assign(new Error("write conflict"), { code: "P2034" })],
  ])("conflicto de concurrencia (%s): 409 claro, sin reintento y sin alta", async (_n, error) => {
    vi.mocked(resolverSesionCaja).mockRejectedValue(error);

    const res = await POST(reqAbrir("?sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toBe("Otra operación está en curso sobre estos datos; recargá y probá de nuevo");
    expect(resolverSesionCaja).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });

  it("un lock vencido al esperar caja-config también responde 409", async () => {
    vi.mocked(bloquearClaveCompartida).mockRejectedValue(
      Object.assign(new Error("lock timeout"), { code: "55P03" }),
    );

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(409);
    expect(resolverSesionCaja).not.toHaveBeenCalled();
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T01: caracterización del comportamiento financiero actual de /api/caja.
// Fija cómo funciona HOY (no cómo debería según la spec nueva) para que las
// tareas siguientes detecten cualquier cambio. Los tests con el comentario
// "Caracterización CAJA-001 T01: comportamiento actual" fijan algo que
// SPEC-CAJA-001 va a cambiar.
// ---------------------------------------------------------------------------

// src/DB/prisma.ts (mockeado acá) serializa los BigInt como número en el JSON; se replica.
beforeAll(() => {
  (BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
    return Number(this);
  };
});

const ORDEN = (m: unknown, i = 0) =>
  (m as { mock: { invocationCallOrder: number[] } }).mock.invocationCallOrder[i];

function reqGet(query: string) {
  return new NextRequest(`http://localhost:3000/api/caja${query}`);
}

const TOTALES_CERO = {
  TotalEntradaEfectivo: "0",
  TotalSalidaEfectivo: "0",
  TotalEntradaTarjeta: "0",
  TotalSalidaTarjeta: "0",
  TotalEntradaCheque: "0",
  TotalSalidaCheque: "0",
  TotalEntradaCtaCte: "0",
  TotalSalidaCtaCte: "0",
  TotalEntradaTransf: "0",
  TotalSalidaTransf: "0",
  Ganancia: "0",
};

function cajaDb(overrides: Record<string, unknown> = {}) {
  return {
    Id: 7n,
    TenantId: 1n,
    SucursalId: 5n,
    UsuarioAperturaId: 1n,
    UsuarioCierreId: null,
    MontoInicial: "1000",
    MontoCierre: null,
    FechaApertura: new Date("2026-12-09T12:00:00Z"),
    FechaCierre: null,
    ...TOTALES_CERO,
    Usuario_Caja_UsuarioAperturaIdToUsuario: {
      Id: 1n,
      Nombre: "ana",
      Persona_Empleado: [{ Persona: { Nombre: "Ana", Apellido: "Pérez" } }],
    },
    Usuario_Caja_UsuarioCierreIdToUsuario: null,
    DetalleCaja: [],
    Gasto: [],
    Movimiento: [],
    ...overrides,
  };
}

function movimientoDb(id: bigint) {
  return {
    Id: id,
    CajaId: 7n,
    ComprobanteId: id + 100n,
    UsuarioId: 1n,
    TenantId: 1n,
    Monto: "100",
    Comprobante: { Id: id + 100n, Numero: 1, TipoComprobante: 2, Total: "100" },
    Usuario: { Id: 1n, Nombre: "ana" },
  };
}

/** FormaPago de la base con un Movimiento de la caja 7 (sucursal 5) del usuario 1 (Ana Pérez). */
function formaPagoDb(
  id: bigint,
  tipoPago: number,
  monto: string,
  over: {
    tipoComprobante?: number;
    tipoMovimiento?: number;
    cajaId?: bigint;
    movimientos?: Record<string, unknown>[];
  } = {},
) {
  return {
    Id: id,
    TenantId: 1n,
    TipoPago: tipoPago,
    Monto: monto,
    Comprobante: {
      TipoComprobante: over.tipoComprobante ?? 2,
      Movimiento: over.movimientos ?? [
        {
          Id: id + 500n,
          TenantId: 1n,
          CajaId: over.cajaId ?? 7n,
          SucursalId: 5n,
          UsuarioId: 1n,
          TipoMovimiento: over.tipoMovimiento ?? 1,
          Usuario: {
            Id: 1n,
            Nombre: "ana",
            Persona_Empleado: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
          },
        },
      ],
    },
    Gasto: null,
  };
}

describe("GET /api/caja?id= - caja con resumen financiero y acceso por sucursal de la caja (CAJA-001 T01, T13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe() as never);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(calcularGananciaVentasCaja).mockResolvedValue(42);
  });

  it("busca por id y comercio: la sucursal sale de la caja, no del query string", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);

    await GET(reqGet("?id=7&sucursalId=999"));

    expect(prisma.caja.findFirst).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ Id: 7n, TenantId: 1n, EstaEliminado: false });
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
  });

  it("valida el acceso con la sucursal de la caja (releído de la base, sin transacción ni locks)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ SucursalId: 5n }) as any);

    const res = await GET(reqGet("?id=7&sucursalId=999"));

    expect(res.status).toBe(200);
    expect(consultarSesionCaja).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 1n,
      sucursalId: 5n,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
  });

  it("sin acceso a la sucursal de la caja: 403 y no devuelve la caja ni lee el ledger", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ accesoSucursal: false, consultarCaja: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data).not.toHaveProperty("caja");
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(calcularGananciaVentasCaja).not.toHaveBeenCalled();
  });

  it("la sucursal de la caja no es del comercio: 404", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ sucursalDelTenant: false, accesoSucursal: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(404);
  });

  it("sucursal dada de baja: ADMINISTRADOR ve la caja (historial de solo lectura); el resto, 404", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ sucursalDelTenant: false, accesoSucursal: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );
    vi.mocked((prisma as any).sucursal.findFirst).mockResolvedValue({ Id: 5n });

    const empleado = await GET(reqGet("?id=7"));
    expect(empleado.status).toBe(404);

    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isAdministrador: true } as any);
    const admin = await GET(reqGet("?id=7"));
    expect(admin.status).toBe(200);
    expect((prisma as any).sucursal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ EstaEliminado: true }) }),
    );

    vi.mocked((prisma as any).sucursal.findFirst).mockResolvedValue(null);
    const ajena = await GET(reqGet("?id=7"));
    expect(ajena.status).toBe(404);
  });

  it("supervisor de consulta (sin caja:get) puede ver la caja", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ consultarCaja: false, supervisarConsulta: true }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: true },
      }) as never,
    );

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(200);
  });

  it("usuario inexistente: 401 y no devuelve la caja", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(401);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("caja sin sucursal (histórica): sólo la ve ADMINISTRADOR/SUPERADMIN; el resto, 403", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ SucursalId: null }) as any);

    const empleado = await GET(reqGet("?id=7"));
    expect(empleado.status).toBe(403);

    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isAdministrador: true } as any);
    const admin = await GET(reqGet("?id=7"));
    expect(admin.status).toBe(200);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("id inválido: 400 sin consultar la base", async () => {
    const res = await GET(reqGet("?id=abc"));

    expect(res.status).toBe(400);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("caja inexistente o de otro comercio: 404 'Caja no encontrada' sin resolver acceso", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?id=7&sucursalId=5"));

    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Caja no encontrada");
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("trae DetalleCaja no eliminado y los gastos con sus formas de pago no eliminadas", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);

    await GET(reqGet("?id=7&sucursalId=5"));

    const inc = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).include;
    expect(inc.DetalleCaja).toEqual({ where: { EstaEliminado: false } });
    expect(inc.Gasto.where).toEqual({ EstaEliminado: false });
    expect(inc.Gasto.include.FormaPago.where).toEqual({ EstaEliminado: false });
    // El detalle para editar el gasto, sin el número de tarjeta (SPEC-PAGO-001)
    expect(JSON.stringify(inc.Gasto.include.FormaPago)).not.toContain("NumeroTarjeta");
    expect(inc.Gasto.orderBy).toEqual({ Fecha: "desc" });
  });

  // Caracterización CAJA-001 T01 (actualizada en T13): la LISTA visual sigue paginada
  // a 50, pero ahora avisa cuántos hay y el resumen financiero no depende de ella.
  it("la lista de movimientos sigue en 50 (más recientes primero) y la respuesta informa el total y que está truncada", async () => {
    const cincuenta = Array.from({ length: 50 }, (_, i) => movimientoDb(BigInt(i + 1)));
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ Movimiento: cincuenta, _count: { Movimiento: 120 } }) as any,
    );

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const data = await res.json();

    const arg = vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any;
    expect(arg.include.Movimiento.take).toBe(50);
    expect(arg.include.Movimiento.orderBy).toEqual({ Fecha: "desc" });
    expect(arg.include._count).toEqual({
      select: { Movimiento: { where: { EstaEliminado: false } } },
    });
    expect(data.caja.Movimiento).toHaveLength(50);
    expect(data.caja.Movimiento[0].Comprobante.Id).toBe(101);
    expect(data.listaMovimientos).toEqual({ total: 120, mostrados: 50, truncada: true });
  });

  it("más de 50 movimientos: el resumen financiero cuenta TODAS las formas de pago, sin take ni paginación", async () => {
    const formas = Array.from({ length: 120 }, (_, i) =>
      formaPagoDb(BigInt(i + 1), 1, "10.00"),
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ Movimiento: [], _count: { Movimiento: 120 } }) as any,
    );
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue(formas as any);

    const res = await GET(reqGet("?id=7"));
    const { resumenFinanciero } = await res.json();

    const arg = vi.mocked(prisma.formaPago.findMany).mock.calls[0][0] as any;
    expect(arg).not.toHaveProperty("take");
    expect(resumenFinanciero.filas).toEqual([
      {
        usuarioId: "1",
        usuarioNombre: "Ana Pérez",
        tipoPago: 1,
        direccion: "ENTRADA",
        monto: "1200.00",
      },
    ]);
    // 1000 de fondo inicial + 1200 cobrados en efectivo
    expect(resumenFinanciero.efectivoEsperado).toBe("2200.00");
  });

  it("resumenFinanciero: pago mixto por medio, cuenta corriente aparte y fondo inicial sólo en el efectivo esperado", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "60.00"),
      formaPagoDb(2n, 2, "40.00"),
      formaPagoDb(3n, 4, "500.00"), // cuenta corriente: crédito, no dinero
    ] as any);

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(data.resumenFinanciero).toMatchObject({
      origen: "LEDGER",
      legacy: false,
      version: 1,
      montoInicial: "1000.00",
      efectivoEsperado: "1060.00",
      cuentaCorriente: { creditoOtorgado: "500.00", creditoRecibido: "0.00", cantidad: 1 },
      integro: true,
    });
    expect(data.resumenFinanciero.totales.entradas).toBe("100.00");
    expect(data.inconsistencias).toEqual([]);
  });

  it("una FormaPago con contextos incompatibles se informa en `inconsistencias` y no se suma", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "60.00"),
      formaPagoDb(2n, 1, "99.00", {
        movimientos: [
          { Id: 1n, TenantId: 1n, CajaId: 7n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
          { Id: 2n, TenantId: 1n, CajaId: 8n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
        ],
      }),
    ] as any);

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.resumenFinanciero.integro).toBe(false);
    expect(data.resumenFinanciero.totales.entradas).toBe("60.00");
    expect(data.inconsistencias).toHaveLength(1);
    expect(data.inconsistencias[0]).toMatchObject({
      formaPagoId: "2",
      monto: "99.00",
      motivos: ["CAJA_DISTINTA"],
    });
  });

  it("los totales de la caja y el DetalleCaja se devuelven tal cual, y los desfases con el ledger se reportan sin cambiar el esperado", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({
        MontoInicial: "1000",
        TotalEntradaEfectivo: "500",
        TotalSalidaEfectivo: "200",
        TotalEntradaTarjeta: "300",
        // El DetalleCaja a propósito NO coincide con los acumuladores
        DetalleCaja: [
          { Id: 1n, CajaId: 7n, TenantId: 1n, TipoPago: 1, Monto: "111" },
          { Id: 2n, CajaId: 7n, TenantId: 1n, TipoPago: 2, Monto: "-5" },
        ],
      }) as any,
    );
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "500.00"),
      formaPagoDb(2n, 1, "200.00", { tipoMovimiento: 2 }),
      formaPagoDb(3n, 2, "300.00"),
    ] as any);

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const { caja, resumenFinanciero, desfases } = await res.json();

    // Id y claves se pasan a número, pero el Monto del detalle (decimal como texto) no se toca
    expect(caja.TotalEntradaEfectivo).toBe("500");
    expect(caja.DetalleCaja).toEqual([
      { Id: 1, CajaId: 7, TenantId: 1, TipoPago: 1, Monto: "111" },
      { Id: 2, CajaId: 7, TenantId: 1, TipoPago: 2, Monto: "-5" },
    ]);
    // El esperado sale del ledger: 1000 + 500 - 200
    expect(resumenFinanciero.efectivoEsperado).toBe("1300.00");
    expect(desfases.map((d: any) => [d.fuente, d.tipoPago, d.diferencia])).toEqual([
      ["DETALLE_CAJA", 1, "-189.00"],
      ["DETALLE_CAJA", 2, "-305.00"],
    ]);
  });

  it("caja cerrada con snapshot v1: devuelve el snapshot sin releer el ledger", async () => {
    const filas = [
      { usuarioId: "1", usuarioNombre: "Ana Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "300.00" },
    ];
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({
        FechaCierre: new Date("2026-12-09T20:00:00Z"),
        UsuarioCierreId: 1n,
        MontoCierre: "1290",
        EfectivoEsperadoCierre: "1300",
        ResumenFinancieroCierre: { filas },
        VersionResumenCierre: 1,
      }) as any,
    );

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(data.resumenFinanciero).toMatchObject({
      origen: "SNAPSHOT",
      legacy: false,
      filas,
      efectivoEsperado: "1300.00",
    });
    expect(data.desfases).toEqual([]);
  });

  it("caja cerrada sin snapshot: legacy, con lo persistido y sin reconstruir el arqueo", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({
        FechaCierre: new Date("2026-12-01T20:00:00Z"),
        UsuarioCierreId: 1n,
        MontoCierre: "1290",
      }) as any,
    );

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(data.resumenFinanciero).toMatchObject({
      origen: "LEGACY",
      legacy: true,
      montoCierre: "1290.00",
      filas: null,
      efectivoEsperado: null,
    });
    expect(data.caja.MontoCierre).toBe("1290");
  });

  it("agrega la ganancia de ventas calculada aparte y convierte ids y nombre de quien abrió", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const { caja } = await res.json();

    expect(calcularGananciaVentasCaja).toHaveBeenCalledWith(7n);
    expect(caja.GananciaVentas).toBe(42);
    expect(caja.Id).toBe(7);
    expect(caja.UsuarioAperturaId).toBe(1);
    expect(caja.UsuarioApertura).toEqual({
      Id: 1,
      Nombre: "ana",
      NombreCompleto: "Ana Pérez",
    });
    expect(caja.UsuarioCierre).toBeNull();
  });

  it("los pagos de un gasto se serializan con Monto y TipoPago numéricos", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({
        Gasto: [
          {
            Id: 3n,
            CajaId: 7n,
            ConceptoGastoId: 2n,
            TenantId: 1n,
            FormaPago: [
              { Id: 9n, GastoId: 3n, TenantId: 1n, TipoPago: 1, Monto: "250.50" },
              { Id: 10n, GastoId: 3n, TenantId: 1n, TipoPago: 5, Monto: "49.50" },
            ],
          },
        ],
      }) as any,
    );

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const { caja } = await res.json();

    expect(caja.Gasto[0].FormaPago.map((p: any) => [p.TipoPago, p.Monto])).toEqual([
      [1, 250.5],
      [5, 49.5],
    ]);
  });
});

describe("GET /api/caja?soloAbierta=true (CAJA-001 T01, T06)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe() as never);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(calcularGananciaVentasCaja).mockResolvedValue(0);
  });

  it("usuario inexistente: 401 'Usuario no encontrado' y no consulta cajas", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(res.status).toBe(401);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("sin sucursalId: 400", async () => {
    const res = await GET(reqGet("?soloAbierta=true"));

    expect(res.status).toBe(400);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("la sesión se resuelve en lectura (prisma global, sin transacción ni locks) con el tenant de la sesión", async () => {
    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(consultarSesionCaja).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 1n,
      sucursalId: 5n,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    // el acceso sale de la autorización releída, no de verifyUserBranchAccess
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
  });

  it("sucursal de otro comercio o inexistente: 404", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          sucursalDelTenant: false,
          accesoSucursal: false,
          consultarCaja: false,
        }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=999"));

    expect(res.status).toBe(404);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("sin caja:get, sin supervisión o sin acceso a la sucursal: 403", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ accesoSucursal: false, consultarCaja: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(res.status).toBe(403);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("sin caja abierta responde caja null con 200 y las capacidades de la sesión", async () => {
    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.caja).toBeNull();
    expect(data.sesion).toEqual({
      modalidad: null,
      modalidadCajasAbiertas: null,
      responsable: null,
      esResponsable: false,
      suspendida: false,
      capacidades: CAPACIDADES_NINGUNA,
    });
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  // Caracterización CAJA-001 T01: comportamiento actual
  it("trae la caja de la SUCURSAL (cualquier usuario/turno) por Id, comercio y sucursal: el where no filtra por quién la abrió", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where).toEqual({
      Id: 7n,
      TenantId: 1n,
      SucursalId: 5n,
      EstaEliminado: false,
      FechaCierre: null,
    });
    expect(where).not.toHaveProperty("UsuarioAperturaId");
  });

  // Caracterización CAJA-001 T01 (actualizada en T13): la lista visual sigue en 50
  // pero se pide también el total para informar que está truncada.
  it("la lista de movimientos de la caja abierta sigue en 50 y se pide el total", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    const arg = vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any;
    expect(arg.include.Movimiento.take).toBe(50);
    expect(arg.include.Movimiento.orderBy).toEqual({ Fecha: "desc" });
    expect(arg.include._count).toEqual({
      select: { Movimiento: { where: { EstaEliminado: false } } },
    });
    expect(arg.include.DetalleCaja).toEqual({ where: { EstaEliminado: false } });
  });

  it("caja abierta: agrega el resumen financiero del ledger completo (más de 50 movimientos), inconsistencias y desfases", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({
        UsuarioAperturaId: 2n,
        Movimiento: Array.from({ length: 50 }, (_, i) => movimientoDb(BigInt(i + 1))),
        _count: { Movimiento: 75 },
        TotalEntradaEfectivo: "750",
      }) as any,
    );
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue(
      Array.from({ length: 75 }, (_, i) => formaPagoDb(BigInt(i + 1), 1, "10.00")) as any,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const data = await res.json();

    expect(vi.mocked(prisma.formaPago.findMany).mock.calls[0][0]).not.toHaveProperty("take");
    expect(data.listaMovimientos).toEqual({ total: 75, mostrados: 50, truncada: true });
    expect(data.resumenFinanciero).toMatchObject({
      origen: "LEDGER",
      efectivoEsperado: "1750.00",
      montoInicial: "1000.00",
    });
    expect(data.resumenFinanciero.filas).toEqual([
      {
        usuarioId: "1",
        usuarioNombre: "Ana Pérez",
        tipoPago: 1,
        direccion: "ENTRADA",
        monto: "750.00",
      },
    ]);
    expect(data.inconsistencias).toEqual([]);
    // El acumulador (750) coincide con el ledger; el DetalleCaja vacío no
    expect(data.desfases.map((d: any) => d.fuente)).toEqual(["DETALLE_CAJA"]);
  });

  it("sin caja abierta no hay resumen financiero ni se lee el ledger", async () => {
    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const data = await res.json();

    expect(data).not.toHaveProperty("resumenFinanciero");
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
  });

  it("si la caja se cerró entre la sesión y la lectura de detalle responde caja null", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(res.status).toBe(200);
    expect((await res.json()).caja).toBeNull();
  });

  it("caja propia: la devuelve con UsuarioCierre null, modalidad, responsable y capacidades, sin avisar a nadie", async () => {
    const capacidades = {
      consultar: true,
      operar: true,
      cerrarOrdinariamente: true,
      cerrarExcepcionalmente: false,
    };
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena({
          UsuarioAperturaId: 1n,
          Usuario_Caja_UsuarioAperturaIdToUsuario: {
            Id: 1n,
            Nombre: "ana",
            Persona_Empleado: { Persona: { Nombre: "Ana", Apellido: "Pérez" } },
          },
        }),
        esResponsable: true,
        capacidades,
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ ModalidadCaja: "TURNO_UNICO" }) as any,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { caja, sesion: dto } = await res.json();

    expect(res.status).toBe(200);
    expect(caja.Id).toBe(7);
    expect(caja.ModalidadCaja).toBe("TURNO_UNICO");
    expect(caja.UsuarioCierreId).toBeNull();
    expect(caja.UsuarioCierre).toBeNull();
    expect(dto).toEqual({
      modalidad: "TURNO_UNICO",
      modalidadCajasAbiertas: "TURNO_UNICO",
      responsable: { id: 1, nombre: "Ana Pérez" },
      esResponsable: true,
      suspendida: false,
      capacidades,
    });
    expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("supervisor sin caja:get (supervisarConsulta): ve la caja de la sucursal aunque no pueda operar", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena(),
        autorizacion: autorizacionDe({
          consultarCaja: false,
          operarCaja: false,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
        capacidades: { ...CAPACIDADES_NINGUNA, cerrarExcepcionalmente: true },
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ UsuarioAperturaId: 2n }) as any,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { caja, sesion: dto } = await res.json();

    expect(res.status).toBe(200);
    expect(caja.Id).toBe(7);
    expect(dto.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
    // quien solo supervisa no tiene un turno que empezar: sin aviso
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("COMPARTIDA suspendida se informa en la sesión", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena({ ModalidadCaja: "COMPARTIDA" }),
        suspendida: true,
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ ModalidadCaja: "COMPARTIDA", UsuarioAperturaId: 2n }) as any,
    );

    const { sesion: dto } = await (
      await GET(reqGet("?soloAbierta=true&sucursalId=5"))
    ).json();

    expect(dto.modalidad).toBe("COMPARTIDA");
    expect(dto.suspendida).toBe(true);
    expect(dto.capacidades.operar).toBe(false);
  });

  // Caracterización CAJA-001 T01: comportamiento actual (solo TURNO_UNICO)
  it("TURNO_UNICO abierta por OTRO usuario: la devuelve y le crea al usuario que podría operar un aviso WARNING", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ UsuarioAperturaId: 1n }) as any,
    );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { caja } = await res.json();

    expect(caja.Id).toBe(7);
    expect(prisma.notificacion.create).toHaveBeenCalledTimes(1);
    const dato = (vi.mocked(prisma.notificacion.create).mock.calls[0][0] as any).data;
    expect(dato).toMatchObject({
      TenantId: 1n,
      UsuarioId: 3n,
      Tipo: "WARNING",
      EntidadTipo: "CAJA",
      EntidadId: "7",
      Leida: false,
    });
    expect(dato.Mensaje).toContain("María Gómez");
  });

  it("TURNO_UNICO de otro usuario con aviso sin leer: no duplica el aviso", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ UsuarioAperturaId: 1n }) as any,
    );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as any);

    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("COMPARTIDA abierta por otro: no se le pide cerrar el turno a nadie (sin aviso)", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena({ ModalidadCaja: "COMPARTIDA" }) }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ ModalidadCaja: "COMPARTIDA", UsuarioAperturaId: 1n }) as any,
    );

    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/caja - listado de cajas (CAJA-001 T01, T14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.count).mockReset();
    vi.mocked(prisma.caja.findMany).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(verifyUserBranchAccess).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe() as never);
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
  });

  it("la sucursal se autoriza con la sesión releída de la base (sin verifyUserBranchAccess)", async () => {
    await GET(reqGet("?sucursalId=5"));

    expect(consultarSesionCaja).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 1n,
      sucursalId: 5n,
    });
    expect(verifyUserBranchAccess).not.toHaveBeenCalled();
  });

  it("sin acceso a la sucursal: 403 y no lista (no cae al listado sin sucursal)", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ accesoSucursal: false, consultarCaja: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?sucursalId=5"));

    expect(res.status).toBe(403);
    expect(prisma.caja.count).not.toHaveBeenCalled();
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("sucursal de otro comercio: 404", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ sucursalDelTenant: false, accesoSucursal: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?sucursalId=999"));

    expect(res.status).toBe(404);
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("supervisor de consulta (sin caja:get) con acceso a la sucursal: lista", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ consultarCaja: false, supervisarConsulta: true }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: true },
      }) as never,
    );

    const res = await GET(reqGet("?sucursalId=5"));

    expect(res.status).toBe(200);
    expect(prisma.caja.findMany).toHaveBeenCalledTimes(1);
  });

  it("sucursalId inválido: 400 sin consultar la base", async () => {
    const res = await GET(reqGet("?sucursalId=abc"));

    expect(res.status).toBe(400);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("usuario inexistente: 401 y no lista", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?sucursalId=5"));

    expect(res.status).toBe(401);
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("sin sucursalId: solo ADMINISTRADOR/SUPERADMIN (cajas históricas sin sucursal); el resto, 403", async () => {
    const empleado = await GET(reqGet(""));
    expect(empleado.status).toBe(403);
    expect(prisma.caja.findMany).not.toHaveBeenCalled();

    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isSuperAdmin: true } as any);
    const superadmin = await GET(reqGet(""));
    expect(superadmin.status).toBe(200);
    expect(
      (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where,
    ).toEqual({ TenantId: 1n, SucursalId: null, EstaEliminado: false });
  });

  it("lista las cajas del comercio y la sucursal, más recientes primero, con el mismo where para contar y para traer", async () => {
    await GET(reqGet("?sucursalId=5"));

    const whereCount = (vi.mocked(prisma.caja.count).mock.calls[0][0] as any).where;
    const arg = vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any;
    expect(whereCount).toEqual({
      TenantId: 1n,
      SucursalId: 5n,
      EstaEliminado: false,
      AND: [{ OR: [{ ModalidadCaja: { not: "POR_USUARIO" } }, { UsuarioAperturaId: 1n }] }],
    });
    expect(arg.where).toEqual(whereCount);
    expect(arg.orderBy).toEqual({ FechaApertura: "desc" });
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(20);
  });

  describe("cajas POR_USUARIO ajenas (CAJA-002 T10)", () => {
    const filtroPropias = {
      AND: [{ OR: [{ ModalidadCaja: { not: "POR_USUARIO" } }, { UsuarioAperturaId: 1n }] }],
    };

    it.each(["?sucursalId=5", "?sucursalId=5&historial=true"])(
      "%s: con `caja:get` sin supervisión no lista la POR_USUARIO ajena; TURNO_UNICO/COMPARTIDA y la propia sí, y count y findMany usan el mismo where",
      async (query) => {
        await GET(reqGet(query));

        const whereCount = (vi.mocked(prisma.caja.count).mock.calls[0][0] as any).where;
        const whereLista = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
        expect(whereCount).toMatchObject(filtroPropias);
        expect(whereLista).toEqual(whereCount);
      },
    );

    it("el usuario del filtro sale de la sesión (la base), no del query string", async () => {
      await GET(reqGet("?sucursalId=5&usuarioId=99&responsableId=99"));

      const where = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
      expect(where.AND).toEqual(filtroPropias.AND);
    });

    it("supervisor (caja_supervision page+get con acceso a la sucursal): sin restricción", async () => {
      vi.mocked(consultarSesionCaja).mockResolvedValue(
        sesionDe({
          autorizacion: autorizacionDe({ consultarCaja: false, supervisarConsulta: true }),
        }) as never,
      );

      await GET(reqGet("?sucursalId=5"));

      const where = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
      expect(where).toEqual({ TenantId: 1n, SucursalId: 5n, EstaEliminado: false });
      expect((vi.mocked(prisma.caja.count).mock.calls[0][0] as any).where).toEqual(where);
    });

    it("ADMINISTRADOR/SUPERADMIN: sin restricción, con o sin sucursal", async () => {
      vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isAdministrador: true } as any);
      vi.mocked(consultarSesionCaja).mockResolvedValue(
        sesionDe({
          autorizacion: autorizacionDe({ esAdministrador: true, supervisarConsulta: true }),
        }) as never,
      );

      await GET(reqGet("?sucursalId=5"));
      await GET(reqGet(""));

      const [conSucursal, sinSucursal] = vi
        .mocked(prisma.caja.findMany)
        .mock.calls.map((c) => (c[0] as any).where);
      expect(conSucursal).toEqual({ TenantId: 1n, SucursalId: 5n, EstaEliminado: false });
      expect(sinSucursal).toEqual({ TenantId: 1n, SucursalId: null, EstaEliminado: false });
    });
  });

  it("con historial=true agrega el filtro de cajas cerradas", async () => {
    await GET(reqGet("?sucursalId=5&historial=true"));

    const where = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
    expect(where.FechaCierre).toEqual({ isNot: null });
  });

  it("el listado devuelve los ids como número y el cierre como null si no hay", async () => {
    vi.mocked(prisma.caja.count).mockResolvedValue(1);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([cajaDb({ UsuarioCierreId: null })] as any);

    const res = await GET(reqGet("?sucursalId=5"));
    const data = await res.json();

    expect(data.data[0]).toMatchObject({
      Id: 7,
      TenantId: 1,
      UsuarioAperturaId: 1,
      UsuarioCierreId: null,
    });
    expect(data.pagination.total).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T14 (parte B): la lectura se autoriza con capacidades releídas de la
// base (`consultarSesionCaja`), no con `permission` de getAuthContext. Un
// supervisor con solo caja_supervision page+get entra; ADMIN/SUPERADMIN ven todas
// las sucursales de su comercio.
// ---------------------------------------------------------------------------
describe("GET /api/caja - autorización de lectura por capacidades (CAJA-001 T14)", () => {
  const SUPERVISOR_CONSULTA = {
    autorizacion: autorizacionDe({
      consultarCaja: false,
      operarCaja: false,
      supervisarConsulta: true,
    }),
    capacidades: { ...CAPACIDADES_NINGUNA, consultar: true },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.caja.findMany).mockReset();
    vi.mocked(prisma.caja.count).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe(SUPERVISOR_CONSULTA) as never);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
    vi.mocked(prisma.caja.count).mockResolvedValue(0);
    vi.mocked(calcularGananciaVentasCaja).mockResolvedValue(0);
  });

  it.each([
    ["?id=7", "caja puntual"],
    ["?soloAbierta=true&sucursalId=5", "caja abierta"],
    ["?sucursalId=5", "listado"],
  ])("%s (%s): getAuthContext se llama sin `permission` (solo sesión y suscripción)", async (query) => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);

    const res = await GET(reqGet(query));

    expect(res.status).toBe(200);
    const arg = vi.mocked(getAuthContext).mock.calls[0][0] as Record<string, unknown>;
    expect(arg).not.toHaveProperty("permission");
  });

  it.each([
    ["?id=7", "caja puntual"],
    ["?soloAbierta=true&sucursalId=5", "caja abierta"],
    ["?sucursalId=5", "listado"],
  ])("%s (%s): sin caja:get ni supervisión, 403 y no lee datos", async (query) => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb() as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ consultarCaja: false, supervisarConsulta: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet(query));

    expect(res.status).toBe(403);
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.count).not.toHaveBeenCalled();
  });

  it("usuario bloqueado o eliminado (sin capacidades): 403 en la caja abierta", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          usuarioActivo: false,
          accesoSucursal: false,
          consultarCaja: false,
          operarCaja: false,
        }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(res.status).toBe(403);
  });

  it("supervisor de consulta (page+get): ve la caja abierta y NO puede operar ni cerrar", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena(), ...SUPERVISOR_CONSULTA }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ UsuarioAperturaId: 2n }) as any);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { sesion: dto } = await res.json();

    expect(res.status).toBe(200);
    expect(dto.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: false,
    });
  });

  it("supervisor con page+get+set: ve la caja y solo puede el cierre excepcional", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena(),
        autorizacion: autorizacionDe({
          consultarCaja: false,
          operarCaja: false,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
        capacidades: { ...CAPACIDADES_NINGUNA, cerrarExcepcionalmente: true },
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ UsuarioAperturaId: 2n }) as any);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { sesion: dto } = await res.json();

    expect(res.status).toBe(200);
    expect(dto.capacidades).toEqual({
      consultar: true,
      operar: false,
      cerrarOrdinariamente: false,
      cerrarExcepcionalmente: true,
    });
  });

  it("?id=: el supervisor sin acceso a la sucursal de ESA caja recibe 403 (no devuelve la caja)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ SucursalId: 9n }) as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ accesoSucursal: false, supervisarConsulta: false, consultarCaja: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?id=7&sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data).not.toHaveProperty("caja");
    expect(vi.mocked(consultarSesionCaja).mock.calls[0][1]).toMatchObject({ sucursalId: 9n });
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
  });

  it("?id=: ADMINISTRADOR/SUPERADMIN ven la caja de cualquier sucursal del comercio (alcance total releído)", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDb({ SucursalId: 9n }) as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          esAdministrador: true,
          accesoSucursal: true,
          supervisarConsulta: true,
          cierreExcepcional: true,
        }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: true, cerrarExcepcionalmente: true },
      }) as never,
    );

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(200);
  });

  it("?id=: la caja se busca por comercio de la sesión; una caja de otro comercio es 404 y no se resuelve acceso", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(404);
    expect((vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where.TenantId).toBe(1n);
    expect(consultarSesionCaja).not.toHaveBeenCalled();
  });

  it("el usuario se busca por comercio de la sesión (no solo por AuthUserId)", async () => {
    await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    for (const [arg] of vi.mocked(prisma.usuario.findFirst).mock.calls) {
      expect((arg as any).where).toMatchObject({ AuthUserId: "auth-1", TenantId: 1n });
    }
  });

  it("POST (apertura) sigue exigiendo caja:set en getAuthContext: la supervisión no abre cajas", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));

    const res = await POST(reqAbrir("?sucursalId=5"));

    expect(res.status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({ permission: "caja:set" });
  });
});

describe("abrirCajaSchema / cerrarCajaSchema - límites de los montos (CAJA-001 T01)", () => {
  const MAX = 999_999_999_999;

  it("el fondo inicial acepta 0 y el máximo, y rechaza negativos, el máximo + 1, texto y faltante", () => {
    expect(abrirCajaSchema.safeParse({ montoInicial: 0 }).success).toBe(true);
    expect(abrirCajaSchema.safeParse({ montoInicial: MAX }).success).toBe(true);
    expect(abrirCajaSchema.safeParse({ montoInicial: -0.01 }).success).toBe(false);
    expect(abrirCajaSchema.safeParse({ montoInicial: MAX + 1 }).success).toBe(false);
    expect(abrirCajaSchema.safeParse({ montoInicial: "100" }).success).toBe(false);
    expect(abrirCajaSchema.safeParse({}).success).toBe(false);
  });

  it("el monto de cierre acepta 0 y el máximo, y rechaza negativos y el máximo + 1", () => {
    expect(cerrarCajaSchema.safeParse({ montoCierre: 0 }).success).toBe(true);
    expect(cerrarCajaSchema.safeParse({ montoCierre: MAX }).success).toBe(true);
    expect(cerrarCajaSchema.safeParse({ montoCierre: -1 }).success).toBe(false);
    expect(cerrarCajaSchema.safeParse({ montoCierre: MAX + 1 }).success).toBe(false);
  });

  // CAJA-001 T12: reemplaza la caracterización "el cierre solo pide montoCierre"
  it("el cierre ordinario acepta montoCierre y motivoDiferencia y descarta cualquier otro campo (efectivoEsperado, tenant, actor)", () => {
    const r = cerrarCajaSchema.parse({
      montoCierre: 100,
      motivoDiferencia: "faltó plata",
      efectivoEsperado: 500,
      tenantId: 99,
      usuarioCierreId: 4,
    });
    expect(r).toEqual({ montoCierre: 100, motivoDiferencia: "faltó plata" });
  });

  it("el cierre excepcional exige cajaId y motivo juntos; el cajaId se convierte a bigint", () => {
    const ok = cerrarCajaSchema.parse({
      montoCierre: 10,
      cajaId: 7,
      motivoCierreExcepcional: "Cajero ausente",
    });
    expect(ok.cajaId).toBe(7n);
    expect(cerrarCajaSchema.parse({ montoCierre: 10, cajaId: "7", motivoCierreExcepcional: "x" }).cajaId).toBe(7n);

    expect(cerrarCajaSchema.safeParse({ montoCierre: 10, cajaId: 7 }).success).toBe(false);
    expect(
      cerrarCajaSchema.safeParse({ montoCierre: 10, cajaId: 7, motivoCierreExcepcional: "   " }).success,
    ).toBe(false);
    expect(
      cerrarCajaSchema.safeParse({ montoCierre: 10, motivoCierreExcepcional: "falta cajaId" }).success,
    ).toBe(false);
    expect(cerrarCajaSchema.safeParse({ montoCierre: 10, cajaId: 0, motivoCierreExcepcional: "x" }).success).toBe(false);
    expect(cerrarCajaSchema.safeParse({ montoCierre: 10, cajaId: "abc", motivoCierreExcepcional: "x" }).success).toBe(false);
  });

  it("los motivos admiten hasta 500 caracteres", () => {
    expect(cerrarCajaSchema.safeParse({ montoCierre: 1, motivoDiferencia: "a".repeat(500) }).success).toBe(true);
    expect(cerrarCajaSchema.safeParse({ montoCierre: 1, motivoDiferencia: "a".repeat(501) }).success).toBe(false);
    expect(
      cerrarCajaSchema.safeParse({ montoCierre: 1, cajaId: 1, motivoCierreExcepcional: "a".repeat(501) }).success,
    ).toBe(false);
  });

  it("mensajes de validación de hoy", () => {
    const a = abrirCajaSchema.safeParse({ montoInicial: -1 });
    const c = cerrarCajaSchema.safeParse({ montoCierre: -1 });
    expect(a.success === false && a.error.issues[0].message).toBe(
      "El monto inicial debe ser mayor o igual a 0",
    );
    expect(c.success === false && c.error.issues[0].message).toBe(
      "El monto de cierre debe ser mayor o igual a 0",
    );
  });
});

// ---------------------------------------------------------------------------
// CAJA-001 T12: cierre atómico. `resolverSesionCaja` (con su propio test) se
// mockea: acá se verifica el orden de la ruta, las capacidades que exige, los
// pendientes, el arqueo y lo que se escribe. El ledger (T13) es el real.
//
// Caracterizaciones de T01 que este bloque reemplaza: el cierre ajeno ya no se
// permite, sin sucursal es 400 (no cae a SucursalId null), el control de
// pendientes es de la sucursal (no de todo el comercio) y va dentro de la
// transacción, con lock; el cierre escribe arqueo, motivo, tipo y snapshot (no
// solo 3 campos) y el body se valida antes de los controles.
// ---------------------------------------------------------------------------

describe("PATCH /api/caja?accion=cerrar - cierre atómico (CAJA-001 T12)", () => {
  /** Llamadas relevantes en orden. */
  let llamadas: string[];
  /** Pendientes por sucursal; la clave "null" son los históricos sin sucursal. */
  let pendientesPorSucursal: Record<string, number>;

  /** Caja abierta de la sucursal 5; el usuario 3 (quien cierra) es el responsable. */
  const cajaAbierta = (over: Record<string, unknown> = {}) => ({
    ...cajaDb({ UsuarioAperturaId: 3n, ModalidadCaja: "TURNO_UNICO" }),
    ...over,
  });

  const CAP_RESPONSABLE = {
    consultar: true,
    operar: true,
    cerrarOrdinariamente: true,
    cerrarExcepcionalmente: false,
  };

  /** Sesión donde el usuario 3 es el responsable y cierra de forma ordinaria. */
  const sesionResponsable = (over: Record<string, unknown> = {}) =>
    sesionDe({
      caja: cajaAbierta(),
      esResponsable: true,
      capacidades: CAP_RESPONSABLE,
      ...over,
    });

  /** Sesión de quien NO es responsable (el usuario 3 mira la caja de la usuaria 2). */
  const sesionAjena = (
    capacidades: Record<string, unknown>,
    autorizacion: Record<string, unknown> = {},
    over: Record<string, unknown> = {},
  ) =>
    sesionDe({
      caja: cajaAbierta({ UsuarioAperturaId: 2n }),
      esResponsable: false,
      capacidades: {
        consultar: true,
        operar: false,
        cerrarOrdinariamente: false,
        cerrarExcepcionalmente: false,
        ...capacidades,
      },
      autorizacion: autorizacionDe(autorizacion),
      ...over,
    });

  const cerrar = (
    query = "&sucursalId=5",
    body: unknown = { montoCierre: 1000 },
  ) =>
    PATCH(
      new NextRequest(`http://localhost:3000/api/caja?accion=cerrar${query}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    );

  const excepcional = (extra: Record<string, unknown> = {}) =>
    cerrar("&sucursalId=5", {
      montoCierre: 1000,
      cajaId: 7,
      motivoCierreExcepcional: "El cajero no se presentó",
      ...extra,
    });

  const datosCierre = () =>
    (vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any).data as Record<string, any>;

  beforeEach(() => {
    vi.clearAllMocks();
    llamadas = [];
    pendientesPorSucursal = {};
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(configurarTimeoutLocks).mockImplementation((async () => {
      llamadas.push("timeout");
    }) as never);
    vi.mocked(resolverSesionCaja).mockReset();
    vi.mocked(resolverSesionCaja).mockImplementation((async () => {
      llamadas.push("sesion(auth compartida -> caja:1:5 exclusivo -> lee la caja)");
      return sesionResponsable();
    }) as never);
    vi.mocked(prisma.comprobante.count).mockReset();
    vi.mocked(prisma.comprobante.count).mockImplementation((async ({ where }: any) => {
      llamadas.push(where.SucursalId === null ? "pendientes-no-asignados" : "pendientes");
      return pendientesPorSucursal[String(where.SucursalId)] ?? 0;
    }) as never);
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockImplementation((async () => {
      llamadas.push("ledger");
      return [];
    }) as never);
    vi.mocked(prisma.detalleCaja.findMany).mockReset();
    vi.mocked(prisma.detalleCaja.findMany).mockImplementation((async () => {
      llamadas.push("detalleCaja");
      return [];
    }) as never);
    vi.mocked(prisma.caja.updateMany).mockReset();
    vi.mocked(prisma.caja.updateMany).mockImplementation((async () => {
      llamadas.push("updateMany");
      return { count: 1 };
    }) as never);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockReset();
    vi.mocked(prisma.caja.findUniqueOrThrow).mockImplementation((async () => {
      llamadas.push("releer");
      const d = datosCierre();
      return {
        ...cajaAbierta(),
        UsuarioCierreId: d.UsuarioCierreId,
        FechaCierre: d.FechaCierre,
        MontoCierre: d.MontoCierre,
        TipoCierre: d.TipoCierre,
        MotivoCierreExcepcional: d.MotivoCierreExcepcional,
        Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 3n, Nombre: "carlos" },
      };
    }) as never);
    vi.mocked(prisma.notificacion.updateMany).mockReset();
    vi.mocked(prisma.notificacion.updateMany).mockImplementation((async () => {
      llamadas.push("notificacion");
      return { count: 0 };
    }) as never);
    vi.mocked(after).mockReset();
    vi.mocked(after).mockImplementation((() => {
      llamadas.push("after");
    }) as never);
    vi.mocked(enviarEmailCierreCaja).mockReset();
  });

  // --- Orden, transacción y lock ------------------------------------------------

  it("orden exacto: timeout -> sesión/lock -> pendientes -> lectura del ledger -> updateMany; notificación y mail después", async () => {
    const res = await cerrar();

    expect(res.status).toBe(200);
    expect(llamadas).toEqual([
      "timeout",
      "sesion(auth compartida -> caja:1:5 exclusivo -> lee la caja)",
      "pendientes",
      "pendientes-no-asignados",
      "ledger",
      "detalleCaja",
      "updateMany",
      "releer",
      "notificacion",
      "after",
    ]);
  });

  it("una sola transacción de 30 s: sesión, pendientes, ledger y cierre usan el mismo tx; no hay búsquedas fuera ni lock propio", async () => {
    await cerrar();

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toEqual({ timeout: 30000 });
    expect(configurarTimeoutLocks).toHaveBeenCalledWith(prisma);
    expect(resolverSesionCaja).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 3n,
      sucursalId: 5n,
    });
    expect(ORDEN(prisma.$transaction)).toBeLessThan(ORDEN(configurarTimeoutLocks));
    expect(ORDEN(configurarTimeoutLocks)).toBeLessThan(ORDEN(resolverSesionCaja));
    expect(ORDEN(resolverSesionCaja)).toBeLessThan(ORDEN(prisma.comprobante.count));
    expect(ORDEN(prisma.comprobante.count)).toBeLessThan(ORDEN(prisma.formaPago.findMany));
    expect(ORDEN(prisma.formaPago.findMany)).toBeLessThan(ORDEN(prisma.caja.updateMany));
    // ya no se busca la caja ni se controlan los pendientes antes de la transacción
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    // el lock de sucursal lo toma resolverSesionCaja: la ruta no toma locks por su cuenta
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    // el tenant y el actor salen de la sesión
    expect(prisma.usuario.findFirst).toHaveBeenCalledWith({
      where: { AuthUserId: "auth-1", TenantId: 1n, EstaEliminado: false },
      select: { Id: true },
    });
  });

  it("el updateMany filtra por Id, tenant, sucursal y sesión abierta; escribe arqueo, tipo y snapshot", async () => {
    await cerrar();

    const arg = vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any;
    expect(arg.where).toEqual({
      Id: 7n,
      TenantId: 1n,
      SucursalId: 5n,
      FechaCierre: null,
      UsuarioCierreId: null,
    });
    expect(Object.keys(arg.data).sort()).toEqual([
      "DiferenciaCierre",
      "EfectivoEsperadoCierre",
      "FechaCierre",
      "MontoCierre",
      "MotivoCierreExcepcional",
      "MotivoDiferencia",
      "ResumenFinancieroCierre",
      "TipoCierre",
      "UsuarioCierreId",
      "VersionResumenCierre",
    ]);
    expect(arg.data.FechaCierre).toBeInstanceOf(Date);
    expect(arg.data.UsuarioCierreId).toBe(3n);
  });

  // --- Entrada ------------------------------------------------------------------

  it("sin ?sucursalId= es 400: no cae a SucursalId null ni abre transacción", async () => {
    const res = await cerrar("");

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(resolverSesionCaja).not.toHaveBeenCalled();
  });

  it("sucursalId inválido (texto, 0) es 400", async () => {
    expect((await cerrar("&sucursalId=abc")).status).toBe(400);
    expect((await cerrar("&sucursalId=0")).status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sucursal sin acceso: 403 y no escribe", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          accesoSucursal: false,
          consultarCaja: false,
          operarCaja: false,
        }),
      }) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(403);
    expect(prisma.comprobante.count).not.toHaveBeenCalled();
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("sucursal de otro comercio o inexistente: 404", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({
          sucursalDelTenant: false,
          sucursalActiva: false,
          accesoSucursal: false,
          operarCaja: false,
        }),
      }) as never,
    );

    const res = await cerrar("&sucursalId=999");

    expect(res.status).toBe(404);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("sin caja abierta en la sucursal: 409 y no escribe", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionDe() as never);

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe(
      "No hay una caja abierta en esta sucursal",
    );
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("una acción distinta de cerrar responde 400 'Acción no válida'", async () => {
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/caja?accion=gasto", {
        method: "PATCH",
        body: JSON.stringify({}),
      }),
    );

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Acción no válida");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("usuario inexistente: 401 y no abre transacción", async () => {
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue(null);

    const res = await cerrar();

    expect(res.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin sesión: 401", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No autenticado", 401));

    expect((await cerrar()).status).toBe(401);
  });

  it("body inválido (monto negativo): 400 antes de tomar locks", async () => {
    const res = await cerrar("&sucursalId=5", { montoCierre: -50 });

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("body que no es JSON: 400", async () => {
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/caja?accion=cerrar&sucursalId=5", {
        method: "PATCH",
        body: "no es json",
      }),
    );

    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  // --- Cierre ordinario ---------------------------------------------------------

  it("ordinario por el responsable (TURNO_UNICO): 200, tipo ORDINARIO sin motivo excepcional", async () => {
    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(datosCierre()).toMatchObject({
      TipoCierre: "ORDINARIO",
      MotivoCierreExcepcional: null,
      MontoCierre: "1000.00",
      EfectivoEsperadoCierre: "1000.00",
      DiferenciaCierre: "0.00",
      MotivoDiferencia: null,
      VersionResumenCierre: 1,
    });
    expect(data.caja.Id).toBe(7);
    expect(data.caja.UsuarioCierre).toEqual({ Id: 3, Nombre: "carlos", NombreCompleto: "carlos" });
    expect(data.arqueo).toEqual({
      efectivoEsperado: "1000.00",
      montoContado: "1000.00",
      diferencia: "0.00",
      motivoDiferencia: null,
      tipoCierre: "ORDINARIO",
      motivoCierreExcepcional: null,
    });
  });

  it("ordinario por el responsable en COMPARTIDA: 200", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionResponsable({
        caja: cajaAbierta({ ModalidadCaja: "COMPARTIDA" }),
      }) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(200);
    expect(datosCierre().TipoCierre).toBe("ORDINARIO");
  });

  it("ordinario por otro usuario (TURNO_UNICO): 403 y no escribe; ya no se cierra una caja ajena", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionAjena({}) as never);

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error.details).toEqual({ motivo: "NO_ES_RESPONSABLE" });
    expect(data.error.message).toContain("solo el responsable puede cerrarla");
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("ordinario por un operador de una COMPARTIDA que no la abrió: 403 aunque pueda operar", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { operar: true },
        {},
        { caja: cajaAbierta({ UsuarioAperturaId: 2n, ModalidadCaja: "COMPARTIDA" }) },
      ) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("ordinario de un supervisor (page+get+set de supervisión) sin caja:set: 403", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { cerrarExcepcionalmente: true },
        { operarCaja: false, cierreExcepcional: true, supervisarConsulta: true },
      ) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("ordinario con el responsable revocado en COMPARTIDA (sin caja:set): 403", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionResponsable({
        caja: cajaAbierta({ ModalidadCaja: "COMPARTIDA" }),
        autorizacion: autorizacionDe({ operarCaja: false }),
        capacidades: { ...CAP_RESPONSABLE, operar: false, cerrarOrdinariamente: false },
      }) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("COMPARTIDA suspendida (responsable revocado) y otro operador intenta el ordinario: 403 SESION_SUSPENDIDA", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        {},
        {},
        {
          caja: cajaAbierta({ UsuarioAperturaId: 2n, ModalidadCaja: "COMPARTIDA" }),
          suspendida: true,
        },
      ) as never,
    );

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data.error.details).toEqual({ motivo: "SESION_SUSPENDIDA" });
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  // --- Cierre excepcional -------------------------------------------------------

  it("excepcional con caja_supervision page+get+set: 200, tipo EXCEPCIONAL con motivo, actor y caja", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { cerrarExcepcionalmente: true },
        { operarCaja: false, supervisarConsulta: true, cierreExcepcional: true },
      ) as never,
    );

    const res = await excepcional();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(datosCierre()).toMatchObject({
      TipoCierre: "EXCEPCIONAL",
      MotivoCierreExcepcional: "El cajero no se presentó",
      UsuarioCierreId: 3n,
    });
    expect((vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any).where.Id).toBe(7n);
    expect(data.arqueo.tipoCierre).toBe("EXCEPCIONAL");
    expect(data.arqueo.motivoCierreExcepcional).toBe("El cajero no se presentó");
  });

  it.each([
    ["ADMINISTRADOR", { esAdministrador: true }],
    ["SUPERADMIN", { esSuperAdmin: true }],
  ])("excepcional por %s (sin rol de supervisión asignado): 200", async (_n, extra) => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { operar: false, cerrarExcepcionalmente: true },
        { ...extra, cierreExcepcional: true, supervisarConsulta: true },
      ) as never,
    );

    const res = await excepcional();

    expect(res.status).toBe(200);
    expect(datosCierre().TipoCierre).toBe("EXCEPCIONAL");
  });

  it("excepcional sin motivo (o en blanco) o sin cajaId: 400 y no abre transacción", async () => {
    const sinMotivo = await cerrar("&sucursalId=5", { montoCierre: 1000, cajaId: 7 });
    const enBlanco = await excepcional({ motivoCierreExcepcional: "   " });
    const sinCaja = await cerrar("&sucursalId=5", {
      montoCierre: 1000,
      motivoCierreExcepcional: "x",
    });

    expect([sinMotivo.status, enBlanco.status, sinCaja.status]).toEqual([400, 400, 400]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("supervisor SIN set (solo page+get): 403 y no escribe", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        {},
        { operarCaja: false, supervisarConsulta: true, cierreExcepcional: false },
      ) as never,
    );

    const res = await excepcional();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(prisma.comprobante.count).not.toHaveBeenCalled();
  });

  it("empleado común (caja:set pero sin supervisión) pidiendo el excepcional: 403", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena({ operar: true }, { cierreExcepcional: false }) as never,
    );

    const res = await excepcional();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("responsable revocado en COMPARTIDA: el ordinario da 403 y el excepcional de supervisión cierra", async () => {
    const caja = cajaAbierta({ UsuarioAperturaId: 2n, ModalidadCaja: "COMPARTIDA" });
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { cerrarExcepcionalmente: true },
        { cierreExcepcional: true, supervisarConsulta: true },
        { caja, suspendida: true },
      ) as never,
    );

    expect((await cerrar()).status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();

    const res = await excepcional();

    expect(res.status).toBe(200);
    expect(datosCierre().TipoCierre).toBe("EXCEPCIONAL");
  });

  it("excepcional con un cajaId que no es la caja abierta de la sucursal: 409 y no escribe", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { cerrarExcepcionalmente: true },
        { cierreExcepcional: true },
      ) as never,
    );

    const res = await excepcional({ cajaId: 999 });

    expect(res.status).toBe(409);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("el excepcional también exige motivo de la diferencia", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena({ cerrarExcepcionalmente: true }, { cierreExcepcional: true }) as never,
    );

    const res = await excepcional({ montoCierre: 900 });

    expect(res.status).toBe(400);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  // --- Pendientes ---------------------------------------------------------------

  it("un cobro pendiente de la sucursal bloquea (409, singular) y no lee el ledger ni escribe", async () => {
    pendientesPorSucursal = { "5": 1 };

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toContain("hay 1 comprobante pendiente de cobro");
    expect(data.error.details).toMatchObject({ pendientesCount: 1 });
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("V11: el cierre excepcional exceptúa los pendientes de la sucursal (200) y los informa sin tocarlos", async () => {
    pendientesPorSucursal = { "5": 2 };
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena(
        { cerrarExcepcionalmente: true },
        { operarCaja: false, supervisarConsulta: true, cierreExcepcional: true },
      ) as never,
    );

    const res = await excepcional();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.pendientesExceptuados).toBe(2);
    expect(datosCierre().TipoCierre).toBe("EXCEPCIONAL");
    expect(prisma.comprobante.updateMany ?? vi.fn()).not.toHaveBeenCalled();
  });

  it("sin pendientes, el cierre ordinario informa pendientesExceptuados 0", async () => {
    const data = await (await cerrar()).json();
    expect(data.pendientesExceptuados).toBe(0);
  });

  it("varios pendientes: mensaje en plural", async () => {
    pendientesPorSucursal = { "5": 3 };

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("hay 3 comprobantes pendientes de cobro");
  });

  it("el control filtra por comercio y sucursal de la caja (Facturas A/B/C pendientes, no eliminadas) y no mira el estado fiscal", async () => {
    await cerrar();

    const wheres = vi.mocked(prisma.comprobante.count).mock.calls.map((c) => (c[0] as any).where);
    expect(wheres[0]).toMatchObject({
      TenantId: 1n,
      SucursalId: 5n,
      EstaEliminado: false,
      Comprobante_Factura: { Estado: 1 },
    });
    expect(wheres[0].TipoComprobante).toEqual({ in: [1, 2, 3] });
    expect(JSON.stringify(wheres[0], (_k, v) => (typeof v === "bigint" ? Number(v) : v))).not.toContain(
      "FacturaElectronica",
    );
  });

  it("un pendiente de OTRA sucursal no bloquea", async () => {
    pendientesPorSucursal = { "6": 4 };

    const res = await cerrar();

    expect(res.status).toBe(200);
    expect(prisma.caja.updateMany).toHaveBeenCalledTimes(1);
  });

  it("pendientes históricos sin sucursal no bloquean y se informan aparte", async () => {
    pendientesPorSucursal = { null: 3 };

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.pendientesNoAsignados).toBe(3);
  });

  it("la cuenta corriente no bloquea ni cambia el efectivo esperado: es crédito, no cobro pendiente", async () => {
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 4, "800.00"),
      formaPagoDb(2n, 1, "200.00"),
    ] as any);

    const res = await cerrar("&sucursalId=5", { montoCierre: 1200 });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.arqueo.efectivoEsperado).toBe("1200.00");
    expect(data.resumenFinanciero.cuentaCorriente.creditoOtorgado).toBe("800.00");
  });

  // --- Arqueo -------------------------------------------------------------------

  it("diferencia distinta de 0 sin motivo: 400 y no escribe", async () => {
    const res = await cerrar("&sucursalId=5", { montoCierre: 900 });

    expect(res.status).toBe(400);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("diferencia con motivo: 200 y se guardan esperado, contado, diferencia y motivo", async () => {
    const res = await cerrar("&sucursalId=5", {
      montoCierre: 900.5,
      motivoDiferencia: "  Faltó el vuelto  ",
    });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(datosCierre()).toMatchObject({
      MontoCierre: "900.50",
      EfectivoEsperadoCierre: "1000.00",
      DiferenciaCierre: "-99.50",
      MotivoDiferencia: "Faltó el vuelto",
    });
    expect(data.arqueo).toMatchObject({
      efectivoEsperado: "1000.00",
      montoContado: "900.50",
      diferencia: "-99.50",
      motivoDiferencia: "Faltó el vuelto",
    });
  });

  it("diferencia 0 sin motivo: 200 y MotivoDiferencia queda null", async () => {
    const res = await cerrar("&sucursalId=5", { montoCierre: 1000 });

    expect(res.status).toBe(200);
    expect(datosCierre().MotivoDiferencia).toBeNull();
    expect(datosCierre().DiferenciaCierre).toBe("0.00");
  });

  it("el efectivo esperado sale del ledger (fondo inicial + entradas - salidas en efectivo), no de los acumuladores ni de la ganancia", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionResponsable({
        caja: cajaAbierta({ TotalEntradaEfectivo: "9999", Ganancia: "777" }),
      }) as never,
    );
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "500.00"),
      formaPagoDb(2n, 2, "200.00"),
      formaPagoDb(3n, 1, "300.00", { tipoComprobante: 8, tipoMovimiento: 2 }),
    ] as any);

    const res = await cerrar("&sucursalId=5", { montoCierre: 1200 });

    expect(res.status).toBe(200);
    // 1000 + 500 - 300; la tarjeta y la ganancia comercial no entran
    expect(datosCierre().EfectivoEsperadoCierre).toBe("1200.00");
    expect(datosCierre().DiferenciaCierre).toBe("0.00");
  });

  // --- Snapshot e integridad ----------------------------------------------------

  it("el snapshot v1 persistido es igual al agregado de la respuesta: solo `filas` y versión 1", async () => {
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "500.00"),
      formaPagoDb(2n, 2, "200.00"),
      formaPagoDb(3n, 1, "300.00", { tipoComprobante: 8, tipoMovimiento: 2 }),
    ] as any);

    const res = await cerrar("&sucursalId=5", { montoCierre: 1200 });
    const data = await res.json();

    const d = datosCierre();
    expect(d.VersionResumenCierre).toBe(1);
    expect(Object.keys(d.ResumenFinancieroCierre)).toEqual(["filas"]);
    expect(d.ResumenFinancieroCierre.filas).toEqual([
      { usuarioId: "1", usuarioNombre: "Ana Pérez", tipoPago: 1, direccion: "ENTRADA", monto: "500.00" },
      { usuarioId: "1", usuarioNombre: "Ana Pérez", tipoPago: 1, direccion: "SALIDA", monto: "300.00" },
      { usuarioId: "1", usuarioNombre: "Ana Pérez", tipoPago: 2, direccion: "ENTRADA", monto: "200.00" },
    ]);
    expect(data.resumenFinanciero.filas).toEqual(d.ResumenFinancieroCierre.filas);
    expect(data.resumenFinanciero.version).toBe(1);
    expect(data.resumenFinanciero.totales.entradas).toBe("700.00");
    expect(data.resumenFinanciero.efectivoEsperado).toBe(d.EfectivoEsperadoCierre);
  });

  it("inconsistencia financiera: 409 INTEGRIDAD_FINANCIERA_INCONSISTENTE, no escribe ni notifica", async () => {
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "60.00"),
      formaPagoDb(2n, 1, "99.00", {
        movimientos: [
          { Id: 1n, TenantId: 1n, CajaId: 7n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
          { Id: 2n, TenantId: 1n, CajaId: 8n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
        ],
      }),
    ] as any);

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.details.codigo).toBe("INTEGRIDAD_FINANCIERA_INCONSISTENTE");
    expect(data.error.details.inconsistencias[0]).toMatchObject({ formaPagoId: "2" });
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(prisma.notificacion.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("la inconsistencia bloquea también el cierre excepcional", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionAjena({ cerrarExcepcionalmente: true }, { cierreExcepcional: true }) as never,
    );
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(2n, 1, "99.00", {
        movimientos: [
          { Id: 1n, TenantId: 1n, CajaId: 7n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
          { Id: 2n, TenantId: 1n, CajaId: 8n, SucursalId: 5n, UsuarioId: 1n, TipoMovimiento: 1, Usuario: null },
        ],
      }),
    ] as any);

    const res = await excepcional();

    expect(res.status).toBe(409);
    expect((await res.json()).error.details.codigo).toBe("INTEGRIDAD_FINANCIERA_INCONSISTENTE");
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("un desfase con DetalleCaja/acumuladores se informa pero no bloquea ni cambia el esperado", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionResponsable({ caja: cajaAbierta({ TotalEntradaEfectivo: "123" }) }) as never,
    );
    vi.mocked(prisma.detalleCaja.findMany).mockResolvedValue([
      { TipoPago: 1, Monto: "55.00" },
    ] as any);

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.desfases.length).toBeGreaterThan(0);
    expect(data.desfases[0]).toHaveProperty("fuente");
    expect(datosCierre().EfectivoEsperadoCierre).toBe("1000.00");
  });

  it("lee el DetalleCaja de la caja del comercio, sin eliminados", async () => {
    await cerrar();

    expect(prisma.detalleCaja.findMany).toHaveBeenCalledWith({
      where: { TenantId: 1n, CajaId: 7n, EstaEliminado: false },
      select: { TipoPago: true, Monto: true },
    });
  });

  // --- Doble cierre y errores ---------------------------------------------------

  it("doble cierre (updateMany con 0 filas): 409, sin mail, sin notificación y sin releer", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 0 } as any);

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("La caja ya fue cerrada");
    expect(after).not.toHaveBeenCalled();
    expect(enviarEmailCierreCaja).not.toHaveBeenCalled();
    expect(prisma.notificacion.updateMany).not.toHaveBeenCalled();
    expect(prisma.caja.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("dos cierres de la misma caja: uno cierra (200) y el otro recibe 409", async () => {
    vi.mocked(prisma.caja.updateMany)
      .mockResolvedValueOnce({ count: 1 } as any)
      .mockResolvedValueOnce({ count: 0 } as any);

    const [r1, r2] = await Promise.all([cerrar(), cerrar()]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect(after).toHaveBeenCalledTimes(1);
    expect(prisma.notificacion.updateMany).toHaveBeenCalledTimes(1);
  });

  it("timeout de lock de Postgres (55P03) dentro de la sesión: 409 de concurrencia, sin escrituras", async () => {
    vi.mocked(resolverSesionCaja).mockRejectedValue(
      Object.assign(new Error("lock timeout"), { code: "55P03" }),
    );

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.details).toEqual({ motivo: "CONCURRENCIA" });
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("un error durante la lectura del ledger aborta el cierre sin escribir", async () => {
    vi.mocked(prisma.formaPago.findMany).mockRejectedValue(new Error("boom"));

    const res = await cerrar();

    expect(res.status).toBe(500);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  // --- Después del commit -------------------------------------------------------

  it("notificación y mail van DESPUÉS del updateMany; el mail se programa con la caja y el comercio", async () => {
    let callback: (() => Promise<unknown>) | undefined;
    vi.mocked(after).mockImplementation(((fn: () => Promise<unknown>) => {
      callback = fn;
    }) as never);

    const res = await cerrar();

    expect(res.status).toBe(200);
    expect(ORDEN(prisma.caja.updateMany)).toBeLessThan(ORDEN(prisma.notificacion.updateMany));
    expect(prisma.notificacion.updateMany).toHaveBeenCalledWith({
      where: { TenantId: 1n, EntidadTipo: "CAJA", EntidadId: "7", Leida: false },
      data: { Leida: true },
    });
    expect(after).toHaveBeenCalledTimes(1);
    expect(enviarEmailCierreCaja).not.toHaveBeenCalled();
    await callback!();
    expect(enviarEmailCierreCaja).toHaveBeenCalledWith(7n, 1n);
  });

  it("si falla la notificación el cierre ya confirmado responde 200 y el mail igual se programa", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.notificacion.updateMany).mockRejectedValue(new Error("db caída"));

    const res = await cerrar();

    expect(res.status).toBe(200);
    expect(prisma.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    consola.mockRestore();
  });

  it("si falla el envío del mail o no se puede programar, el cierre responde 200", async () => {
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    let callback: (() => Promise<unknown>) | undefined;
    vi.mocked(after).mockImplementation(((fn: () => Promise<unknown>) => {
      callback = fn;
    }) as never);
    vi.mocked(enviarEmailCierreCaja).mockRejectedValueOnce(new Error("smtp caído"));

    const res = await cerrar();
    expect(res.status).toBe(200);
    await expect(callback!()).resolves.toBeUndefined();

    vi.mocked(after).mockImplementation((() => {
      throw new Error("fuera de request");
    }) as never);
    expect((await cerrar()).status).toBe(200);
    consola.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Caracterización SPEC-CAJA-002 T01 — lo que hoy hace /api/caja y CAJA-002
// (T07, T10) todavía va a cambiar. Los tests "cambia en CAJA-002" fijan el
// comportamiento de la etapa 1; el que lo cambie los reescribe a propósito.
// Los de T05 (apertura y caja propia en `soloAbierta`) ya se reescribieron: ver
// los bloques "CAJA-002 T05" de más abajo.
//
// Ya cubiertos arriba (no se duplican):
//  - POST: `TURNO_UNICO con caja abierta por otro: 409` y `COMPARTIDA con caja
//    abierta por otro: 409`; `una caja propia abierta en OTRA sucursal no impide
//    abrir esta`.
//  - PATCH: `excepcional con un cajaId que no es la caja abierta de la sucursal: 409`.
//    (T07 retiró el 409 por modalidad no disponible: ver el bloque "CAJA-002 T07".)
//  - GET soloAbierta: `TURNO_UNICO abierta por OTRO usuario ... aviso WARNING` y
//    `COMPARTIDA abierta por otro: sin aviso`.
//  - GET resumenDia: retirado en T10; el bloque "GET /api/caja?resumenDia=true (retirado en T10)" fija que se ignora.
// ---------------------------------------------------------------------------
describe("Caracterización CAJA-002 T01 — cambia en CAJA-002", () => {
  const CAP_CONSULTA = {
    consultar: true,
    operar: false,
    cerrarOrdinariamente: false,
    cerrarExcepcionalmente: false,
  };

  describe("POST /api/caja (apertura)", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      // otros bloques dejan implementaciones (p. ej. un lock vencido): se limpian
      vi.mocked(bloquearClaveCompartida).mockReset();
      vi.mocked(configurarTimeoutLocks).mockReset();
      vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
      vi.mocked(prisma.notificacion.findFirst).mockReset();
      vi.mocked(prisma.caja.create).mockReset();
      vi.mocked(prisma.caja.findFirst).mockReset();
      vi.mocked(resolverSesionCaja).mockReset();
      vi.mocked(resolverSesionCaja).mockResolvedValue(sesionDe() as never);
      vi.mocked(resolverModalidadSucursal).mockReset();
      vi.mocked(resolverModalidadSucursal).mockResolvedValue(
        modalidadDe("TURNO_UNICO") as never,
      );
    });

    it("TURNO_UNICO y COMPARTIDA siguen igual: cualquier caja abierta en la sucursal (sin mirar el titular) impide abrir: 409 y el alta nunca se intenta", async () => {
      vi.mocked(prisma.notificacion.findFirst).mockResolvedValue({ Id: 1n } as any);
      for (const modalidad of ["TURNO_UNICO", "COMPARTIDA"]) {
        vi.mocked(resolverModalidadSucursal).mockResolvedValue(modalidadDe(modalidad) as never);
        vi.mocked(resolverSesionCaja).mockResolvedValue(
          sesionDe({
            caja: cajaAjena({ ModalidadCaja: modalidad, UsuarioAperturaId: 99n }),
          }) as never,
        );

        const res = await POST(reqAbrir("?sucursalId=5"));

        expect(res.status, modalidad).toBe(409);
      }
      expect(prisma.caja.create).not.toHaveBeenCalled();
    });

    it("D1 (T03): la apertura llama a resolverSesionCaja(tx, params) SIN modo: queda el valor por defecto (lock de sucursal EXCLUSIVO)", async () => {
      await POST(reqAbrir("?sucursalId=5"));

      expect(vi.mocked(resolverSesionCaja).mock.calls[0]).toHaveLength(2);
      // la ruta no toma `caja:` por su cuenta (solo caja-config compartido)
      expect(bloquearClave).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/caja?accion=cerrar", () => {
    const cerrar = (body: unknown) =>
      PATCH(
        new NextRequest("http://localhost:3000/api/caja?accion=cerrar&sucursalId=5", {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      );

    /** Supervisor (3) que mira la caja 7, abierta por la usuaria 2. */
    const sesionSupervisor = (over: Record<string, unknown> = {}) =>
      sesionDe({
        caja: cajaAjena({ UsuarioAperturaId: 2n }),
        esResponsable: false,
        capacidades: { ...CAP_CONSULTA, cerrarExcepcionalmente: true },
        autorizacion: autorizacionDe({ operarCaja: false, cierreExcepcional: true }),
        ...over,
      });

    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
      vi.mocked(prisma.caja.findFirst).mockReset();
      vi.mocked(prisma.caja.updateMany).mockReset();
      vi.mocked(resolverSesionCaja).mockReset();
      vi.mocked(resolverSesionCaja).mockResolvedValue(sesionSupervisor() as never);
    });

    it("CAJA-002 T07: el excepcional con un cajaId que no es la caja de la sesión la busca por Id, tenant, sucursal y estado abierto; si no hay → 409 y no escribe", async () => {
      vi.mocked(prisma.caja.findFirst).mockResolvedValue(null as any);

      const res = await cerrar({
        montoCierre: 1000,
        cajaId: 8, // otra caja: la sesión resuelve la 7
        motivoCierreExcepcional: "El cajero no se presentó",
      });
      const data = await res.json();

      expect(res.status).toBe(409);
      expect(data.error.message).toBe(
        "La caja indicada no es una caja abierta de esta sucursal",
      );
      expect(resolverSesionCaja).toHaveBeenCalledTimes(1);
      expect(prisma.caja.findFirst).toHaveBeenCalledWith({
        where: {
          Id: 8n,
          TenantId: 1n,
          SucursalId: 5n,
          FechaCierre: null,
          UsuarioCierreId: null,
          EstaEliminado: false,
        },
      });
      expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    });

    it("D1 (T03): el cierre llama a resolverSesionCaja(tx, params) SIN modo: queda el valor por defecto (lock de sucursal EXCLUSIVO) y la ruta no toma locks propios", async () => {
      await cerrar({
        montoCierre: 1000,
        cajaId: 8,
        motivoCierreExcepcional: "El cajero no se presentó",
      });

      expect(vi.mocked(resolverSesionCaja).mock.calls[0]).toHaveLength(2);
      expect(bloquearClave).not.toHaveBeenCalled();
      expect(bloquearClaveCompartida).not.toHaveBeenCalled();
    });
  });

  describe("GET /api/caja?resumenDia=true (retirado en T10)", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
      vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 1n } as any);
      vi.mocked(consultarSesionCaja).mockReset();
      vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe() as never);
      vi.mocked(prisma.caja.count).mockReset();
      vi.mocked(prisma.caja.count).mockResolvedValue(0);
      vi.mocked(prisma.caja.findMany).mockReset();
      vi.mocked(prisma.caja.findMany).mockResolvedValue([]);
      vi.mocked(prisma.formaPago.findMany).mockReset();
      vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
      vi.mocked(calcularGananciaVentasCaja).mockReset();
    });

    it("T10 (esc. 42): `resumenDia` se ignora y se trata como el GET normal (listado): sin clave `resumenDia`, sin filtro por día, sin ledger ni ganancia", async () => {
      const res = await GET(reqGet("?resumenDia=true&sucursalId=5"));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).not.toHaveProperty("resumenDia");
      expect(data).toHaveProperty("data");
      expect(data).toHaveProperty("pagination");
      const where = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
      expect(where).toEqual({
        TenantId: 1n,
        SucursalId: 5n,
        EstaEliminado: false,
        AND: [{ OR: [{ ModalidadCaja: { not: "POR_USUARIO" } }, { UsuarioAperturaId: 1n }] }],
      });
      expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
      expect(calcularGananciaVentasCaja).not.toHaveBeenCalled();
    });

    it("T10: sin `sucursalId` ya no es 400 (el parámetro no existe): sigue la regla del listado sin sucursal", async () => {
      const res = await GET(reqGet("?resumenDia=true"));

      // Sin sucursal y sin ser administrador: 403 del listado histórico, no 400.
      expect(res.status).toBe(403);
      expect(prisma.caja.findMany).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-002 T05 — POR_USUARIO en apertura, caja propia en soloAbierta y
// `?id=` de una caja ajena. `resolverSesionCaja` se emula con una lista de cajas
// abiertas y el MISMO filtro del resolver real (solo la del titular y la sucursal):
// la ruta nunca ve la caja de otro cajero.
// ---------------------------------------------------------------------------
describe("POST /api/caja - POR_USUARIO (CAJA-002 T05, escenarios 3, 4 y 5)", () => {
  /** Cajas abiertas del comercio, con la forma mínima que usa la ruta. */
  let cajas: Array<Record<string, any>>;
  /** Usuario que pega al endpoint. */
  let usuarioActual: bigint;

  beforeEach(() => {
    vi.clearAllMocks();
    cajas = [];
    usuarioActual = 3n;
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockImplementation((async () => ({
      Id: usuarioActual,
    })) as never);
    vi.mocked(bloquearClaveCompartida).mockReset();
    vi.mocked(configurarTimeoutLocks).mockReset();
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(resolverModalidadSucursal).mockReset();
    vi.mocked(resolverModalidadSucursal).mockResolvedValue(
      modalidadDe("POR_USUARIO") as never,
    );
    // Resolver de POR_USUARIO: solo la caja abierta DEL usuario en ESA sucursal.
    vi.mocked(resolverSesionCaja).mockReset();
    vi.mocked(resolverSesionCaja).mockImplementation((async (_tx: unknown, params: any) => {
      const propia =
        cajas.find(
          (c) =>
            c.SucursalId === params.sucursalId &&
            c.UsuarioAperturaId === params.usuarioId,
        ) ?? null;
      return sesionDe({ caja: propia });
    }) as never);
    vi.mocked(prisma.caja.create).mockReset();
    vi.mocked(prisma.caja.create).mockImplementation((async ({ data }: any) => {
      const nueva = { Id: BigInt(100 + cajas.length), ...data };
      cajas.push(nueva);
      return nueva;
    }) as never);
  });

  const abrirComo = (usuarioId: bigint, sucursalId: number) => {
    usuarioActual = usuarioId;
    return POST(reqAbrir(`?sucursalId=${sucursalId}`));
  };

  it("escenario 3: varios usuarios abren su caja en la misma sucursal y quedan abiertas a la vez, cada una con su titular", async () => {
    const laura = await abrirComo(4n, 5);
    const sofia = await abrirComo(3n, 5);

    expect(laura.status).toBe(200);
    expect(sofia.status).toBe(200);
    expect(prisma.caja.create).toHaveBeenCalledTimes(2);
    expect(cajas.map((c) => [c.SucursalId, c.UsuarioAperturaId, c.ModalidadCaja])).toEqual([
      [5n, 4n, "POR_USUARIO"],
      [5n, 3n, "POR_USUARIO"],
    ]);
    expect((await sofia.json()).caja.UsuarioAperturaId).toBe(3);
    // abrir con otras cajas abiertas no avisa a nadie
    expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("la apertura sigue usando el resolver exclusivo (sin modo) y la ruta no toma locks de sucursal por su cuenta", async () => {
    await abrirComo(3n, 5);

    expect(vi.mocked(resolverSesionCaja).mock.calls[0]).toHaveLength(2);
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(vi.mocked(bloquearClaveCompartida).mock.calls.map((c) => c[1])).toEqual([
      "caja-config:1",
    ]);
  });

  it("escenario 4: el mismo usuario no abre una segunda caja en la misma sucursal: 409 'Ya tenés una caja abierta', sin alta ni aviso", async () => {
    expect((await abrirComo(4n, 5)).status).toBe(200);
    // otra persona con caja propia en la misma sucursal no cambia nada
    expect((await abrirComo(3n, 5)).status).toBe(200);
    vi.mocked(prisma.caja.create).mockClear();

    const res = await abrirComo(4n, 5);
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toBe("Ya tenés una caja abierta en esta sucursal.");
    expect(data.cajaAbierta).toMatchObject({ ModalidadCaja: "POR_USUARIO" });
    expect(prisma.caja.create).not.toHaveBeenCalled();
    expect(cajas).toHaveLength(2);
    expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("escenario 5: el mismo usuario abre otra caja en OTRA sucursal y queda con una por sucursal", async () => {
    const casaCentral = await abrirComo(4n, 5);
    const norte = await abrirComo(4n, 6);

    expect(casaCentral.status).toBe(200);
    expect(norte.status).toBe(200);
    expect(cajas.map((c) => [c.SucursalId, c.UsuarioAperturaId])).toEqual([
      [5n, 4n],
      [6n, 4n],
    ]);
    // cada resolución se hace con la sucursal del pedido
    expect(
      vi.mocked(resolverSesionCaja).mock.calls.map((c) => (c[1] as any).sucursalId),
    ).toEqual([5n, 6n]);
    expect(resolverModalidadSucursal).toHaveBeenNthCalledWith(2, prisma, 1, 6n);
  });

  it("sin permiso de caja:set o sin acceso a la sucursal sigue siendo 403 en POR_USUARIO", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ autorizacion: autorizacionDe({ operarCaja: false }) }) as never,
    );

    const res = await abrirComo(4n, 5);

    expect(res.status).toBe(403);
    expect(prisma.caja.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/caja?soloAbierta=true - POR_USUARIO (CAJA-002 T05)", () => {
  const CAP_TITULAR = {
    consultar: true,
    operar: true,
    cerrarOrdinariamente: true,
    cerrarExcepcionalmente: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.notificacion.findFirst).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(calcularGananciaVentasCaja).mockResolvedValue(0);
  });

  it("devuelve la caja PROPIA y su sesión; la lee por Id, sucursal y titular, y no avisa de 'caja abierta por otro usuario'", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: 3n }),
        esResponsable: true,
        capacidades: CAP_TITULAR,
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: 3n }) as any,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const { caja, sesion: dto } = await res.json();

    expect(res.status).toBe(200);
    expect(caja.Id).toBe(7);
    expect(caja.ModalidadCaja).toBe("POR_USUARIO");
    expect(dto).toMatchObject({
      modalidad: "POR_USUARIO",
      esResponsable: true,
      responsable: { id: 3 },
      capacidades: CAP_TITULAR,
    });
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({
      Id: 7n,
      TenantId: 1n,
      SucursalId: 5n,
      UsuarioAperturaId: 3n,
      FechaCierre: null,
    });
    expect(prisma.notificacion.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("con cajas de otros cajeros abiertas pero sin la propia: caja null, modalidad null y sin leer ninguna caja ni avisar", async () => {
    // el resolver ya filtra por titular: sin caja propia devuelve la ausencia
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: null,
        modalidadCajasAbiertas: "POR_USUARIO",
        capacidades: { ...CAP_TITULAR, operar: false, cerrarOrdinariamente: false },
      }) as never,
    );

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.caja).toBeNull();
    expect(data.sesion).toMatchObject({
      modalidad: null,
      responsable: null,
      // la UI sabe que es POR_USUARIO aunque no tenga caja propia ("Abrí tu caja")
      modalidadCajasAbiertas: "POR_USUARIO",
    });
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("sin ninguna caja abierta en la sucursal, modalidadCajasAbiertas es null", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe({ caja: null }) as never);

    const data = await (await GET(reqGet("?soloAbierta=true&sucursalId=5"))).json();

    expect(data.sesion.modalidadCajasAbiertas).toBeNull();
  });

  it("nunca devuelve una caja con otro titular: si el resolver la trajera, el where por titular no la encuentra y responde caja null", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        caja: cajaAjena({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: 2n }),
      }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));
    const data = await res.json();

    expect(data.caja).toBeNull();
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where.UsuarioAperturaId).toBe(3n);
    expect(prisma.notificacion.create).not.toHaveBeenCalled();
  });

  it("TURNO_UNICO sigue igual: devuelve la caja de la sucursal (sin filtrar por titular) y avisa al que podría operar", async () => {
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({ caja: cajaAjena() }) as never,
    );
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ UsuarioAperturaId: 2n }) as any,
    );
    vi.mocked(prisma.notificacion.findFirst).mockResolvedValue(null);

    const res = await GET(reqGet("?soloAbierta=true&sucursalId=5"));

    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.caja.findFirst).mock.calls[0][0] as any).where;
    expect(where).not.toHaveProperty("UsuarioAperturaId");
    expect(prisma.notificacion.create).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/caja?id= - caja POR_USUARIO ajena (CAJA-002 T05, escenario 26)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(prisma.usuario.findFirst).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(consultarSesionCaja).mockReset();
    vi.mocked(consultarCajaPorId).mockReset();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(consultarSesionCaja).mockResolvedValue(sesionDe() as never);
    vi.mocked(consultarCajaPorId).mockResolvedValue(sesionDe() as never);
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(calcularGananciaVentasCaja).mockResolvedValue(0);
  });

  const cajaDeLaura = () =>
    cajaDb({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: 4n }) as any;

  it("el titular ve la suya sin pasar por la consulta por id", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(
      cajaDb({ ModalidadCaja: "POR_USUARIO", UsuarioAperturaId: 3n }) as any,
    );

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(200);
    expect(consultarCajaPorId).not.toHaveBeenCalled();
  });

  it("la de otro cajero se valida con consultarCajaPorId (tenant de la sesión, usuario y caja) y, con supervisión, se devuelve", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDeLaura());

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.caja.Id).toBe(7);
    expect(consultarCajaPorId).toHaveBeenCalledTimes(1);
    expect(consultarCajaPorId).toHaveBeenCalledWith(prisma, {
      tenantId: 1,
      usuarioId: 3n,
      cajaId: 7n,
    });
    // lectura sin locks ni transacción
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(bloquearClave).not.toHaveBeenCalled();
    expect(bloquearClaveCompartida).not.toHaveBeenCalled();
  });

  it("sin supervisión (solo caja:get) o sin acceso a esa sucursal: 403 y no devuelve la caja ni lee el ledger", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDeLaura());
    vi.mocked(consultarCajaPorId).mockRejectedValue(
      createError.forbidden("Permiso insuficiente para ejecutar esta acción."),
    );

    const res = await GET(reqGet("?id=7"));
    const data = await res.json();

    expect(res.status).toBe(403);
    expect(data).not.toHaveProperty("caja");
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(calcularGananciaVentasCaja).not.toHaveBeenCalled();
  });

  it("TURNO_UNICO y COMPARTIDA no cambian: la ajena se ve con caja:get y no se llama a la consulta por id", async () => {
    for (const modalidad of ["TURNO_UNICO", "COMPARTIDA"]) {
      vi.mocked(prisma.caja.findFirst).mockResolvedValue(
        cajaDb({ ModalidadCaja: modalidad, UsuarioAperturaId: 4n }) as any,
      );

      const res = await GET(reqGet("?id=7"));

      expect(res.status, modalidad).toBe(200);
    }
    expect(consultarCajaPorId).not.toHaveBeenCalled();
  });

  it("sucursal dada de baja: ADMINISTRADOR sigue viendo la caja POR_USUARIO ajena (solo lectura) sin pasar por la consulta por id", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDeLaura());
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ sucursalDelTenant: false, accesoSucursal: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );
    vi.mocked((prisma as any).sucursal.findFirst).mockResolvedValue({ Id: 5n });
    vi.mocked(getAuthContext).mockResolvedValue({ ...authOk, isAdministrador: true } as any);

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(200);
    expect(consultarCajaPorId).not.toHaveBeenCalled();
  });

  it("sin acceso a la sucursal de la caja: 403 antes de la consulta por id", async () => {
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaDeLaura());
    vi.mocked(consultarSesionCaja).mockResolvedValue(
      sesionDe({
        autorizacion: autorizacionDe({ accesoSucursal: false, consultarCaja: false }),
        capacidades: { ...CAPACIDADES_NINGUNA, consultar: false },
      }) as never,
    );

    const res = await GET(reqGet("?id=7"));

    expect(res.status).toBe(403);
    expect(consultarCajaPorId).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC-CAJA-002 T07 — cierre en POR_USUARIO: caja propia, cierre excepcional de
// cualquier caja de la sucursal y última caja operativa (escenarios 8, 19-22,
// 30, 31 y 36). `resolverSesionCaja` y la autorización de los otros titulares se
// emulan; pendientes, ledger y arqueo son los reales.
// ---------------------------------------------------------------------------
describe("PATCH /api/caja?accion=cerrar - POR_USUARIO (CAJA-002 T07)", () => {
  const CAP_TITULAR = {
    consultar: true,
    operar: true,
    cerrarOrdinariamente: true,
    cerrarExcepcionalmente: false,
  };
  /** Cajas abiertas de la sucursal 5: Sofía (3, quien pega), Laura (4) y Martín (6). */
  const cajaPU = (id: bigint, titular: bigint) =>
    cajaDb({ Id: id, UsuarioAperturaId: titular, ModalidadCaja: "POR_USUARIO" });

  let pendientes: number;
  /** Titulares con caja:set vigente (los demás están suspendidos). */
  let habilitados: Set<bigint>;
  /** Cajas abiertas de OTROS titulares que ve el conteo de "otras operativas". */
  let otras: Array<{ UsuarioAperturaId: bigint }>;

  const cerrar = (body: Record<string, unknown> = { montoCierre: 1000 }) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/caja?accion=cerrar&sucursalId=5", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    );
  const excepcionalPU = (cajaId: number, extra: Record<string, unknown> = {}) =>
    cerrar({
      montoCierre: 1000,
      cajaId,
      motivoCierreExcepcional: "Emergencia",
      ...extra,
    });
  const datos = () =>
    (vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any).data as Record<string, any>;

  /** Sofía (3) cierra su propia caja 7. */
  const sesionTitular = (over: Record<string, unknown> = {}) =>
    sesionDe({
      caja: cajaPU(7n, 3n),
      esResponsable: true,
      capacidades: CAP_TITULAR,
      ...over,
    });
  /** Supervisor (3) sin caja propia, que cierra la de otro por `cajaId`. */
  const sesionSupervisor = (over: Record<string, unknown> = {}) =>
    sesionDe({
      caja: null,
      modalidadCajasAbiertas: "POR_USUARIO",
      autorizacion: autorizacionDe({
        operarCaja: false,
        supervisarConsulta: true,
        cierreExcepcional: true,
      }),
      capacidades: { ...CAPACIDADES_NINGUNA, cerrarExcepcionalmente: false },
      ...over,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    pendientes = 0;
    habilitados = new Set([4n, 6n]);
    otras = [{ UsuarioAperturaId: 4n }];
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.usuario.findFirst).mockResolvedValue({ Id: 3n } as any);
    vi.mocked(configurarTimeoutLocks).mockReset();
    vi.mocked(resolverSesionCaja).mockReset();
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionTitular() as never);
    vi.mocked(prisma.comprobante.count).mockReset();
    vi.mocked(prisma.comprobante.count).mockImplementation((async ({ where }: any) =>
      where.SucursalId === null ? 0 : pendientes) as never);
    vi.mocked(prisma.caja.findMany).mockReset();
    vi.mocked(prisma.caja.findMany).mockImplementation((async () => otras) as never);
    vi.mocked(prisma.caja.findFirst).mockReset();
    vi.mocked(resolverAutorizacionCaja).mockReset();
    vi.mocked(resolverAutorizacionCaja).mockImplementation((async (_tx: unknown, p: any) => ({
      operarCaja: habilitados.has(p.usuarioId),
    })) as never);
    vi.mocked(prisma.formaPago.findMany).mockReset();
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([]);
    vi.mocked(prisma.detalleCaja.findMany).mockReset();
    vi.mocked(prisma.detalleCaja.findMany).mockResolvedValue([]);
    vi.mocked(prisma.caja.updateMany).mockReset();
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 1 } as any);
    vi.mocked(prisma.caja.findUniqueOrThrow).mockReset();
    vi.mocked(prisma.caja.findUniqueOrThrow).mockImplementation((async () => ({
      ...cajaPU(7n, 3n),
      UsuarioCierreId: datos().UsuarioCierreId,
      FechaCierre: datos().FechaCierre,
      MontoCierre: datos().MontoCierre,
      TipoCierre: datos().TipoCierre,
      MotivoCierreExcepcional: datos().MotivoCierreExcepcional,
      Usuario_Caja_UsuarioCierreIdToUsuario: { Id: 3n, Nombre: "sofia" },
    })) as never);
    vi.mocked(prisma.notificacion.updateMany).mockReset();
    vi.mocked(prisma.notificacion.updateMany).mockResolvedValue({ count: 0 } as any);
    vi.mocked(after).mockReset();
    vi.mocked(enviarEmailCierreCaja).mockReset();
  });

  // --- Cierre ordinario de la caja propia (esc. 19 y 22) ------------------------

  it("escenario 19: cierra SU caja con arqueo, snapshot v1 y su UsuarioCierreId, sin tocar las demás cajas", async () => {
    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any;
    expect(arg.where).toEqual({
      Id: 7n,
      TenantId: 1n,
      SucursalId: 5n,
      FechaCierre: null,
      UsuarioCierreId: null,
    });
    expect(prisma.caja.updateMany).toHaveBeenCalledTimes(1);
    expect(datos()).toMatchObject({
      TipoCierre: "ORDINARIO",
      UsuarioCierreId: 3n,
      MotivoCierreExcepcional: null,
      DiferenciaCierre: "0.00",
      VersionResumenCierre: 1,
    });
    expect(Object.keys(datos().ResumenFinancieroCierre)).toEqual(["filas"]);
    expect(data.pendientesInformados).toBe(0);
    expect(data.pendientesExceptuados).toBe(0);
    expect(after).toHaveBeenCalledTimes(1);
    expect(prisma.notificacion.updateMany).toHaveBeenCalledTimes(1);
    // sin pendientes no hace falta mirar las otras cajas
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("escenario 22: con diferencia sin motivo se rechaza (400); con motivo guarda la diferencia y el motivo", async () => {
    const sinMotivo = await cerrar({ montoCierre: 500 });
    expect(sinMotivo.status).toBe(400);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();

    const res = await cerrar({ montoCierre: 500, motivoDiferencia: "Faltó el vuelto" });

    expect(res.status).toBe(200);
    expect(datos()).toMatchObject({
      DiferenciaCierre: "-500.00",
      MotivoDiferencia: "Faltó el vuelto",
    });
  });

  it("sin caja propia en POR_USUARIO (hay otras abiertas): 409 con el mensaje del catálogo", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionDe({ caja: null, modalidadCajasAbiertas: "POR_USUARIO" }) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe(
      "No tenés una caja abierta en esta sucursal. Abrí tu caja para operar.",
    );
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("escenario 23: el titular revocado (sin caja:set) no cierra ordinariamente su caja: 403, sin escribir", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionTitular({
        autorizacion: autorizacionDe({ operarCaja: false }),
        capacidades: { ...CAP_TITULAR, operar: false, cerrarOrdinariamente: false },
        suspendida: true,
      }) as never,
    );

    const res = await cerrar();

    expect(res.status).toBe(403);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  // --- cajaId ajeno (esc. 8 y 20) y cierre excepcional (esc. 21) ----------------

  it("escenarios 8 y 20: sin supervisión, un cajaId ajeno es 403 antes de leer o tocar esa caja", async () => {
    // Sofía tiene caja:set pero no caja_supervision:set; manda el cajaId de Laura
    const res = await excepcionalPU(8);

    expect(res.status).toBe(403);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("escenario 8: sin cajaId el ordinario solo ve la caja propia aunque la sucursal tenga otras abiertas", async () => {
    await cerrar();

    expect((vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any).where.Id).toBe(7n);
    // la ruta no lee ninguna caja por su cuenta
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("escenario 21: el supervisor cierra la caja de Laura por cajaId: EXCEPCIONAL, motivo, UsuarioCierreId del supervisor, sin cambiar el titular", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionSupervisor() as never);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaPU(8n, 4n) as any);

    const res = await excepcionalPU(8);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(prisma.caja.findFirst).toHaveBeenCalledWith({
      where: {
        Id: 8n,
        TenantId: 1n,
        SucursalId: 5n,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
      },
    });
    const arg = vi.mocked(prisma.caja.updateMany).mock.calls[0][0] as any;
    expect(arg.where).toMatchObject({ Id: 8n, TenantId: 1n, SucursalId: 5n, FechaCierre: null });
    expect(arg.data).toMatchObject({
      TipoCierre: "EXCEPCIONAL",
      MotivoCierreExcepcional: "Emergencia",
      UsuarioCierreId: 3n,
    });
    expect(arg.data).not.toHaveProperty("UsuarioAperturaId");
    expect(data.arqueo.tipoCierre).toBe("EXCEPCIONAL");
  });

  it("el excepcional de una caja que no es abierta de la sucursal (otra sucursal, otro comercio, cerrada o inexistente): 409 y no escribe", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionSupervisor() as never);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(null as any);

    const res = await excepcionalPU(99);

    expect(res.status).toBe(409);
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("el excepcional sobre la caja propia del supervisor no hace otra lectura de la caja", async () => {
    vi.mocked(resolverSesionCaja).mockResolvedValue(
      sesionTitular({
        autorizacion: autorizacionDe({ cierreExcepcional: true, supervisarConsulta: true }),
      }) as never,
    );

    const res = await excepcionalPU(7);

    expect(res.status).toBe(200);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  // --- Pendientes y última caja operativa (esc. 30, 31, 36) ---------------------

  it("escenario 30: con pendientes y OTRA caja operativa, el ordinario cierra e informa pendientesInformados", async () => {
    pendientes = 1;

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.pendientesInformados).toBe(1);
    expect(data.pendientesExceptuados).toBe(0);
    expect(datos().TipoCierre).toBe("ORDINARIO");
    // las otras cajas: de la sucursal, distintas de la que se cierra, abiertas
    const where = (vi.mocked(prisma.caja.findMany).mock.calls[0][0] as any).where;
    expect(where).toMatchObject({
      TenantId: 1n,
      SucursalId: 5n,
      FechaCierre: null,
      UsuarioCierreId: null,
      EstaEliminado: false,
      Id: { not: 7n },
    });
  });

  it("escenario 31: con pendientes y sin otras cajas, es la última: 409 COBROS_PENDIENTES y no cierra", async () => {
    pendientes = 2;
    otras = [];

    const res = await cerrar();
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error.message).toContain("última caja operativa");
    expect(data.error.details).toMatchObject({
      codigo: "COBROS_PENDIENTES",
      pendientesCount: 2,
      ultimaCajaOperativa: true,
    });
    expect(prisma.formaPago.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it("escenario 31: las otras cajas suspendidas (titular sin caja:set) no cuentan como operativas", async () => {
    pendientes = 1;
    otras = [{ UsuarioAperturaId: 4n }];
    habilitados = new Set(); // Laura quedó suspendida

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect((await res.json()).error.details.codigo).toBe("COBROS_PENDIENTES");
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("una suspendida y otra operativa: alcanza para permitir el cierre ordinario", async () => {
    pendientes = 1;
    otras = [{ UsuarioAperturaId: 4n }, { UsuarioAperturaId: 6n }];
    habilitados = new Set([6n]);

    const res = await cerrar();

    expect(res.status).toBe(200);
    expect((await res.json()).pendientesInformados).toBe(1);
  });

  it("la última caja con pendientes sí se cierra de forma excepcional: exceptúa los pendientes y no mira las otras cajas", async () => {
    pendientes = 3;
    otras = [];
    vi.mocked(resolverSesionCaja).mockResolvedValue(sesionSupervisor() as never);
    vi.mocked(prisma.caja.findFirst).mockResolvedValue(cajaPU(8n, 4n) as any);

    const res = await excepcionalPU(8);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.pendientesExceptuados).toBe(3);
    expect(data.pendientesInformados).toBe(0);
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
  });

  it("TURNO_UNICO y COMPARTIDA no cambian: con pendientes bloquea el ordinario y no se cuentan otras cajas", async () => {
    pendientes = 1;
    for (const modalidad of ["TURNO_UNICO", "COMPARTIDA"]) {
      vi.mocked(resolverSesionCaja).mockResolvedValue(
        sesionTitular({
          caja: cajaDb({ UsuarioAperturaId: 3n, ModalidadCaja: modalidad }),
        }) as never,
      );

      const res = await cerrar();

      expect(res.status, modalidad).toBe(409);
      expect((await res.json()).error.message).toContain("hay 1 comprobante pendiente de cobro");
    }
    expect(prisma.caja.findMany).not.toHaveBeenCalled();
    expect(prisma.caja.updateMany).not.toHaveBeenCalled();
  });

  it("escenario 36: el snapshot que se guarda al cerrar en POR_USUARIO es el mismo agregado v1 que la respuesta", async () => {
    vi.mocked(prisma.formaPago.findMany).mockResolvedValue([
      formaPagoDb(1n, 1, "500.00"),
    ] as any);

    const res = await cerrar({ montoCierre: 1500 });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(datos().VersionResumenCierre).toBe(1);
    expect(data.resumenFinanciero.filas).toEqual(datos().ResumenFinancieroCierre.filas);
  });

  it("doble cierre de la misma caja propia (0 filas): 409 'La caja ya fue cerrada' sin mail ni notificación", async () => {
    vi.mocked(prisma.caja.updateMany).mockResolvedValue({ count: 0 } as any);

    const res = await cerrar();

    expect(res.status).toBe(409);
    expect(after).not.toHaveBeenCalled();
    expect(prisma.notificacion.updateMany).not.toHaveBeenCalled();
  });
});
