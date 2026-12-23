/**
 * Tests para la API de sucursales (GET, POST).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { AppErrorClass } from "@/lib/errors/types";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
const ordenLocks = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(async (_tx: unknown, clave: string) => {
    ordenLocks.push(clave);
  }),
}));
const tx = vi.hoisted(() => ({
  // SPEC-STOCK-001 D13: transferencias en camino de la sucursal
  transferenciaStock: { count: vi.fn(async (_: unknown) => 0) },
  sucursal: { update: vi.fn() },
  caja: {
    count: vi.fn(),
    // La baja nunca cierra ni borra cajas: estos espías lo comprueban
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    sucursal: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    configuracion: { findFirst: vi.fn() },
    localidad: { findFirst: vi.fn() },
    perfilProveedor: { findFirst: vi.fn() },
    tenant: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));
// handleError es el real: así se ve el 400/409 de createError.*
const authOk = {
  tenantId: 1,
  usuarioId: 1,
  user: {} as any,
  sucursalId: 0,
  isSuperAdmin: false,
  permissions: ["empleados"],
};

describe("GET /api/sucursales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      {
        Id: BigInt(1),
        Nombre: "Sucursal 1",
        Direccion: null,
        Telefono: null,
        EsPrincipal: true,
        EstaActiva: true,
        ModalidadCaja: null,
        FechaCreacion: new Date(),
        _count: { UsuariosSucursales: 2 },
      },
    ] as any);
  });

  it("retorna 403 sin permiso EMPLEADOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales");
    const res = await GET(req);
    expect((await res.json()).error).toBeDefined();
    expect(res.status).toBe(403);
  });

  it("retorna 200 con sucursales", async () => {
    const req = new NextRequest("http://localhost:3000/api/sucursales");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    // Formato paginado estándar (GenericCrud): { data, pagination }
    expect(Array.isArray(data.data)).toBe(true);
    expect(data.pagination).toBeDefined();
  });

  it("informa la modalidad propia, efectiva y heredada de cada sucursal", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      { Id: 1n, Nombre: "A", EsPrincipal: true, EstaActiva: true, ModalidadCaja: null, FechaCreacion: new Date(), _count: { UsuariosSucursales: 1 } },
      { Id: 2n, Nombre: "B", EsPrincipal: false, EstaActiva: true, ModalidadCaja: "TURNO_UNICO", FechaCreacion: new Date(), _count: { UsuariosSucursales: 1 } },
    ] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales"));
    const { data } = await res.json();
    expect(data[0]).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
    expect(data[1]).toMatchObject({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });

  it("lee la configuración del comercio de la sesión", async () => {
    await GET(new NextRequest("http://localhost:3000/api/sucursales"));
    const arg = vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(1n);
  });
});

describe("POST /api/sucursales", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Nueva Sucursal",
      Direccion: null,
      Telefono: null,
      EsPrincipal: false,
      EstaActiva: true,
      ModalidadCaja: null,
    } as any);
  });

  it("retorna 403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales", {
      method: "POST",
      body: JSON.stringify({ nombre: "Nueva Sucursal" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("retorna 400 cuando body inválido", async () => {
    const req = new NextRequest("http://localhost:3000/api/sucursales", {
      method: "POST",
      body: JSON.stringify({ nombre: "" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("retorna 400 cuando ya existe sucursal con ese nombre", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    const req = new NextRequest("http://localhost:3000/api/sucursales", {
      method: "POST",
      body: JSON.stringify({ nombre: "Sucursal Existente" }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.error).toContain("nombre");
  });

  it("retorna 201 con sucursal creada", async () => {
    const req = new NextRequest("http://localhost:3000/api/sucursales", {
      method: "POST",
      body: JSON.stringify({ nombre: "Nueva Sucursal" }),
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.sucursal).toBeDefined();
    expect(data.sucursal.Id).toBe(1);
    expect(data.sucursal.nombre).toBe("Nueva Sucursal");
  });

  it("retorna 403 cuando se alcanzó el límite de sucursales del plan", async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: '{"maxSucursales":1}' },
    } as any);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(1);
    const req = new NextRequest("http://localhost:3000/api/sucursales", {
      method: "POST",
      body: JSON.stringify({ nombre: "Nueva Sucursal" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/sucursales — modalidad de caja", () => {
  const crear = (body: object) =>
    POST(
      new NextRequest("http://localhost:3000/api/sucursales", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: 3n,
      Nombre: "Nueva",
      Direccion: null,
      Telefono: null,
      EsPrincipal: false,
      EstaActiva: true,
      ModalidadCaja: "COMPARTIDA",
    } as any);
  });

  it("guarda el override y responde propia, efectiva y heredada", async () => {
    const res = await crear({ nombre: "Nueva", modalidadCaja: "COMPARTIDA" });
    const data = await res.json();
    expect(res.status).toBe(201);
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.ModalidadCaja).toBe("COMPARTIDA");
    expect(data.sucursal).toMatchObject({
      modalidadCajaPropia: "COMPARTIDA",
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: false,
    });
  });

  it("sin modalidadCaja (o null) hereda la del comercio", async () => {
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: 3n, Nombre: "Nueva", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null,
    } as any);
    const res = await crear({ nombre: "Nueva", modalidadCaja: null });
    const data = await res.json();
    expect(res.status).toBe(201);
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.ModalidadCaja).toBeNull();
    expect(data.sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("acepta POR_USUARIO y lo guarda como override de la sucursal", async () => {
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: 3n, Nombre: "Nueva", EsPrincipal: false, EstaActiva: true, ModalidadCaja: "POR_USUARIO",
    } as any);
    const res = await crear({ nombre: "Nueva", modalidadCaja: "POR_USUARIO" });
    const data = await res.json();
    expect(res.status).toBe(201);
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.ModalidadCaja).toBe("POR_USUARIO");
    expect(data.sucursal).toMatchObject({
      modalidadCajaPropia: "POR_USUARIO",
      modalidadCajaEfectiva: "POR_USUARIO",
      modalidadHeredada: false,
    });
  });

  it("rechaza una modalidad desconocida con 400", async () => {
    const res = await crear({ nombre: "Nueva", modalidadCaja: "OTRA" });
    expect(res.status).toBe(400);
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });

  it("el comercio sale de la sesión: un tenantId en el body no se usa", async () => {
    await crear({ nombre: "Nueva", tenantId: 99 });
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.TenantId).toBe(1n);
  });
});

describe("GET y POST /api/sucursales — localidad (SPEC-PROV-007 D3)", () => {
  const crear = (body: object) =>
    POST(
      new NextRequest("http://localhost:3000/api/sucursales", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  const localidad = {
    Id: 55n,
    Descripcion: "Quilmes",
    Departamento: { Descripcion: "Quilmes", Provincia: { Descripcion: "Buenos Aires" } },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
      Plan: { Caracteristicas: null },
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({ Id: 55n } as any);
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: 4n,
      Nombre: "Con localidad",
      EsPrincipal: false,
      EstaActiva: true,
      ModalidadCaja: null,
      LocalidadId: 55n,
      Localidad: localidad,
    } as any);
  });

  it("crea con localidadId, lo guarda y devuelve la localidad con su departamento y provincia", async () => {
    const res = await crear({ nombre: "Con localidad", localidadId: 55 });
    const data = await res.json();
    expect(res.status).toBe(201);
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.LocalidadId).toBe(55n);
    expect(data.sucursal.localidadId).toBe(55);
    expect(data.sucursal.localidad).toEqual({
      id: 55,
      nombre: "Quilmes",
      departamento: "Quilmes",
      provincia: "Buenos Aires",
    });
  });

  it("valida la localidad contra el catálogo (no eliminada, sin TenantId)", async () => {
    await crear({ nombre: "Con localidad", localidadId: 55 });
    const arg = vi.mocked(prisma.localidad.findFirst).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ Id: 55n, EstaEliminado: false });
  });

  it("una localidad inexistente o eliminada da 400 y no crea", async () => {
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue(null);
    const res = await crear({ nombre: "Con localidad", localidadId: 999 });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(JSON.stringify(data)).toContain("La localidad no existe");
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });

  it("rechaza un localidadId que no es un número positivo", async () => {
    for (const localidadId of [0, -3, 1.5, "55"]) {
      const res = await crear({ nombre: "Nueva", localidadId });
      expect(res.status).toBe(400);
    }
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });

  it("sin localidadId queda como hoy: sin localidad y sin consultar el catálogo", async () => {
    vi.mocked(prisma.sucursal.create).mockResolvedValue({
      Id: 4n, Nombre: "Nueva", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null,
    } as any);
    const res = await crear({ nombre: "Nueva" });
    const data = await res.json();
    expect(res.status).toBe(201);
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.LocalidadId).toBeNull();
    expect(prisma.localidad.findFirst).not.toHaveBeenCalled();
    expect(data.sucursal.localidadId).toBeNull();
    expect(data.sucursal.localidad).toBeNull();
  });

  it("GET devuelve localidadId y la localidad de cada sucursal", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      { Id: 1n, Nombre: "A", EsPrincipal: true, EstaActiva: true, ModalidadCaja: null, LocalidadId: 55n, Localidad: localidad, FechaCreacion: new Date(), _count: { UsuariosSucursales: 1 } },
      { Id: 2n, Nombre: "B", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null, LocalidadId: null, Localidad: null, FechaCreacion: new Date(), _count: { UsuariosSucursales: 1 } },
    ] as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales"));
    const { data } = await res.json();
    expect(data[0].localidadId).toBe(55);
    expect(data[0].localidad).toMatchObject({ nombre: "Quilmes", provincia: "Buenos Aires" });
    expect(data[1].localidadId).toBeNull();
    expect(data[1].localidad).toBeNull();
    const arg = vi.mocked(prisma.sucursal.findMany).mock.calls[0][0] as any;
    expect(arg.select.LocalidadId).toBe(true);
    expect(arg.select.Localidad).toBeDefined();
  });
});

describe("DELETE /api/sucursales?Id=", () => {
  const baja = (id = "2") =>
    DELETE(
      new NextRequest(`http://localhost:3000/api/sucursales?Id=${id}`, {
        method: "DELETE",
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true,
    } as any);
    tx.caja.count.mockResolvedValue(0);
    tx.sucursal.update.mockResolvedValue({} as any);
    // No es el depósito de pedidos de nadie
    vi.mocked(prisma.perfilProveedor.findFirst).mockResolvedValue(null);
  });

  it("D16: la sucursal que es el depósito de pedidos no se da de baja (400, sin locks)", async () => {
    vi.mocked(prisma.perfilProveedor.findFirst).mockResolvedValue({ TenantId: 1n } as any);
    const res = await baja();
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe(
      "Es el depósito de pedidos: cambialo antes en el perfil",
    );
    expect(ordenLocks).toEqual([]);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("D16: pregunta por el depósito del comercio de la sesión y de esa sucursal", async () => {
    await baja();
    expect(prisma.perfilProveedor.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 1n, DepositoPedidosId: 2n },
      select: { TenantId: true },
    });
  });

  it("D16: una sucursal que no es el depósito se da de baja como siempre", async () => {
    const res = await baja();
    expect(res.status).toBe(200);
    expect(tx.sucursal.update).toHaveBeenCalled();
  });

  it("con la caja abierta responde 409 y no da de baja", async () => {
    tx.caja.count.mockResolvedValue(1);
    const res = await baja();
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("caja abierta");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("controla la caja abierta de este comercio y sucursal, sin cerradas ni eliminadas", async () => {
    await baja();
    expect(tx.caja.count).toHaveBeenCalledWith({
      where: {
        TenantId: 1n,
        SucursalId: 2n,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
      },
    });
  });

  it("toma caja-config y después la caja de la sucursal, antes de controlar", async () => {
    await baja();
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "transferencias:1:2"]);
  });

  it("sin caja abierta da de baja lógica filtrando por comercio", async () => {
    const res = await baja();
    expect(res.status).toBe(200);
    expect(tx.sucursal.update).toHaveBeenCalledWith({
      where: { Id: 2n, TenantId: 1n },
      data: { EstaEliminado: true, EstaActiva: false },
    });
  });

  it("una sucursal de otro comercio da 404 y no toma locks", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const res = await baja("77");
    expect(res.status).toBe(404);
    expect(ordenLocks).toEqual([]);
    const arg = vi.mocked(prisma.sucursal.findFirst).mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(1n);
  });

  it("no deja eliminar la sucursal principal", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Central", EsPrincipal: true,
    } as any);
    const res = await baja();
    expect(res.status).toBe(400);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });
});

describe("GET /api/sucursales — modalidad (T5B)", () => {
  const listar = (qs = "") => GET(new NextRequest(`http://localhost:3000/api/sucursales${qs}`));
  const fila = (id: bigint, modalidad: string | null, extra: object = {}) => ({
    Id: id, Nombre: `S${id}`, EsPrincipal: false, EstaActiva: true, ModalidadCaja: modalidad,
    FechaCreacion: new Date(), _count: { UsuariosSucursales: 0 }, ...extra,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n, ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
    vi.mocked(prisma.sucursal.count).mockResolvedValue(2);
  });

  it("filtra el listado y el conteo por el comercio de la sesión", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([] as any);
    await listar();
    const lista = vi.mocked(prisma.sucursal.findMany).mock.calls[0][0] as any;
    const cuenta = vi.mocked(prisma.sucursal.count).mock.calls[0][0] as any;
    expect(lista.where.TenantId).toBe(1n);
    expect(cuenta.where.TenantId).toBe(1n);
  });

  it("pide al select el override propio de cada sucursal", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([] as any);
    await listar();
    const lista = vi.mocked(prisma.sucursal.findMany).mock.calls[0][0] as any;
    expect(lista.select.ModalidadCaja).toBe(true);
  });

  it("sin configuración del comercio las que heredan muestran TURNO_UNICO", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([fila(1n, null)] as any);
    const { data } = await (await listar()).json();
    expect(data[0]).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("un override igual al del comercio sigue figurando como propio (no heredado)", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([fila(1n, "TURNO_UNICO")] as any);
    const { data } = await (await listar()).json();
    expect(data[0]).toMatchObject({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });

  it("cambiar la predeterminada del comercio mueve solo a las que heredan", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n, ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      fila(1n, null),
      fila(2n, "TURNO_UNICO"),
    ] as any);
    const { data } = await (await listar()).json();
    expect(data[0].modalidadCajaEfectiva).toBe("COMPARTIDA");
    expect(data[1].modalidadCajaEfectiva).toBe("TURNO_UNICO");
  });

  it("una sucursal desactivada (listada con incluirInactivos) conserva su modalidad", async () => {
    vi.mocked(prisma.sucursal.findMany).mockResolvedValue([
      fila(3n, "COMPARTIDA", { EstaActiva: false }),
    ] as any);
    const res = await listar("?incluirInactivos=true");
    const { data } = await res.json();
    const lista = vi.mocked(prisma.sucursal.findMany).mock.calls[0][0] as any;
    expect(lista.where.EstaActiva).toBeUndefined();
    expect(data[0]).toMatchObject({
      estaActiva: false,
      modalidadCajaPropia: "COMPARTIDA",
      modalidadHeredada: false,
    });
  });
});

describe("POST /api/sucursales — modalidad, otros casos (T5B)", () => {
  const crear = (body: object) =>
    POST(
      new NextRequest("http://localhost:3000/api/sucursales", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ Plan: { Caracteristicas: null } } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n, ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
    vi.mocked(prisma.sucursal.create).mockImplementation((async ({ data }: any) => ({
      Id: 5n, Nombre: data.Nombre, Direccion: null, Telefono: null, EsPrincipal: false,
      EstaActiva: true, ModalidadCaja: data.ModalidadCaja,
    })) as any);
  });

  it("un override distinto al del comercio se guarda y se informa como propio", async () => {
    const res = await crear({ nombre: "Sur", modalidadCaja: "TURNO_UNICO" });
    expect(res.status).toBe(201);
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });

  it("sin modalidadCaja en el body guarda null y hereda la del comercio", async () => {
    const res = await crear({ nombre: "Sur" });
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.ModalidadCaja).toBeNull();
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
  });

  it("una modalidad inválida se rechaza antes de buscar nombres duplicados o escribir", async () => {
    const res = await crear({ nombre: "Sur", modalidadCaja: "OTRA" });
    expect(res.status).toBe(400);
    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
    expect(prisma.sucursal.updateMany).not.toHaveBeenCalled();
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });

  it("un tipo inválido (número) da 400 y no crea", async () => {
    const res = await crear({ nombre: "Sur", modalidadCaja: 3 });
    expect(res.status).toBe(400);
    expect(prisma.sucursal.create).not.toHaveBeenCalled();
  });

  it("el alta de una sucursal sin cajas no necesita locks de caja", async () => {
    await crear({ nombre: "Sur", modalidadCaja: "COMPARTIDA" });
    expect(ordenLocks).toEqual([]);
  });

  it("tenantId o ModalidadCaja del body no se filtran a otras columnas de pertenencia", async () => {
    await crear({ nombre: "Sur", tenantId: 99, TenantId: 99, modalidadCaja: "COMPARTIDA" });
    const arg = vi.mocked(prisma.sucursal.create).mock.calls[0][0] as any;
    expect(arg.data.TenantId).toBe(1n);
    expect(arg.data.UsuariosSucursales.create.TenantId).toBe(1n);
    const conf = vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0] as any;
    expect(conf.where.TenantId).toBe(1n);
  });
});

describe("DELETE /api/sucursales?Id= — orden y límites (T5B)", () => {
  const baja = (qs = "?Id=2") =>
    DELETE(new NextRequest(`http://localhost:3000/api/sucursales${qs}`, { method: "DELETE" }));

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(authOk as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true,
    } as any);
    tx.caja.count.mockImplementation(async () => {
      ordenLocks.push("count");
      return 0;
    });
    tx.sucursal.update.mockImplementation(async () => {
      ordenLocks.push("update");
      return {};
    });
  });

  it("orden: locks, control de cajas y recién después la baja", async () => {
    await baja();
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count", "transferencias:1:2", "update"]);
  });

  it("STOCK-001 D13: con transferencias en camino no se da de baja", async () => {
    tx.transferenciaStock.count.mockResolvedValueOnce(1);
    const res = await baja();
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe("Tiene transferencias en camino: recibilas o anulalas antes");
    expect(tx.transferenciaStock.count).toHaveBeenLastCalledWith({
      where: { TenantId: 1n, Estado: "ENVIADA", OR: [{ SucursalOrigenId: 2n }, { SucursalDestinoId: 2n }] },
    });
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("con 409 el código es CONFLICT, los locks ya estaban tomados y no se escribe", async () => {
    tx.caja.count.mockImplementation(async () => {
      ordenLocks.push("count");
      return 1;
    });
    const res = await baja();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("CONFLICT");
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count"]);
  });

  it("la baja con caja abierta no cierra ni borra la sesión", async () => {
    tx.caja.count.mockResolvedValue(1);
    await baja();
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.delete).not.toHaveBeenCalled();
    expect(tx.caja.deleteMany).not.toHaveBeenCalled();
  });

  it("la baja sin caja abierta conserva las cajas históricas", async () => {
    const res = await baja();
    expect(res.status).toBe(200);
    expect(tx.caja.delete).not.toHaveBeenCalled();
    expect(tx.caja.deleteMany).not.toHaveBeenCalled();
  });

  it("acepta el parámetro en minúscula (?id=)", async () => {
    const res = await baja("?id=2");
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count", "transferencias:1:2", "update"]);
  });

  it("sin Id responde 400 y no consulta nada", async () => {
    const res = await baja("");
    expect(res.status).toBe(400);
    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
    expect(ordenLocks).toEqual([]);
  });

  it("busca la sucursal no eliminada del comercio de la sesión", async () => {
    await baja();
    const arg = vi.mocked(prisma.sucursal.findFirst).mock.calls[0][0] as any;
    expect(arg.where).toMatchObject({ Id: 2n, TenantId: 1n, EstaEliminado: false });
  });

  it("la principal se rechaza antes de tomar locks", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Central", EsPrincipal: true,
    } as any);
    await baja();
    expect(ordenLocks).toEqual([]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin permiso responde 403 y no toca nada", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await baja();
    expect(res.status).toBe(403);
    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
    expect(ordenLocks).toEqual([]);
  });
});
