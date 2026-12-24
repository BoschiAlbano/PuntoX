/**
 * Tests para la API de configuración (GET y PUT).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
const ordenLocks = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(async (_tx: unknown, clave: string) => {
    ordenLocks.push(clave);
  }),
}));
const tx = vi.hoisted(() => ({
  tenant: { update: vi.fn() },
  configuracion: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  sucursal: { findMany: vi.fn() },
  caja: { findMany: vi.fn() },
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: {
      findFirst: vi.fn(),
    },
    tenant: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));
// handleError es el real: así se ve el 400/409 de createError.*

describe("GET /api/configuracion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      Cuit: "20123456789",
      Direccion: "Calle 123",
      LocalidadId: 1,
      PuestoCajaSeparado: true,
      TipoFormaPagoPorDefectoVenta: null,
      TipoFormaPagoPorDefectoCompra: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
  });

  it("retorna 401 cuando no hay tenantId", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: null } as any);
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(401);
    expect(data.error).toBeDefined();
  });

  it("retorna 404 cuando no hay configuración", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("encontrada");
  });

  it("retorna 200 con configuración", async () => {
    const req = new NextRequest("http://localhost:3000/api/configuracion");
    const res = await GET(req);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.configuracion).toBeDefined();
    expect(data.configuracion.razonSocial).toBe("Empresa Test");
  });

  it("expone la modalidad de caja predeterminada sin flag de disponibilidad", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("COMPARTIDA");
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("un POR_USUARIO almacenado se informa tal cual", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "POR_USUARIO",
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("POR_USUARIO");
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("lee la fila canónica del tenant de la sesión (última Id)", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 9 } as any);
    await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const arg = vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0] as any;
    expect(arg.where).toEqual({ TenantId: 9n, EstaEliminado: false });
    expect(arg.orderBy).toEqual({ Id: "desc" });
    expect(arg.select.ModalidadCajaPredeterminada).toBe(true);
  });

  it("no toca PuestoCajaSeparado ni las preferencias de medio de pago (fallback vigente)", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const { configuracion } = await res.json();
    expect(configuracion.puestoCajaSeparado).toBe(true);
    expect(configuracion.tipoFormaPagoPorDefectoVenta).toBe(1); // null y 0 → Efectivo (SPEC-PAGO-001 PD5)
    expect(configuracion.tipoFormaPagoPorDefectoCompra).toBe(1);
    expect(configuracion.mediosPagoHabilitados).toHaveLength(5);
  });
});

describe("PUT /api/configuracion — perfil del negocio en una sola transacción", () => {
  const perfil = {
    razonSocial: "Empresa Test",
    cuit: "20123456789",
    direccion: "Calle 123",
    localidadId: 5,
  };
  const pedido = (body: object) =>
    PUT(
      new NextRequest("http://localhost:3000/api/configuracion", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
    } as any);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
    });
  });

  it("guarda el nombre y el dominio del comercio dentro de la transacción", async () => {
    const res = await pedido({
      ...perfil,
      tenant: { nombre: "  Mi Kiosco ", dominio: "" },
    });
    expect(res.status).toBe(200);
    expect(tx.tenant.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1) },
      data: { Nombre: "Mi Kiosco", Dominio: null },
    });
    expect(tx.configuracion.update).toHaveBeenCalled();
  });

  it("sin localidad no guarda nada, tampoco el nombre del comercio", async () => {
    const res = await pedido({
      ...perfil,
      localidadId: null,
      tenant: { nombre: "Otro nombre", dominio: "" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("localidad");
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("dominio de otro comercio → 409 sin guardar", async () => {
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue({ Id: BigInt(2) } as any);
    const res = await pedido({
      ...perfil,
      tenant: { nombre: "Mi Kiosco", dominio: "kiosco.com" },
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ese dominio ya lo usa otro comercio");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("nombre del comercio vacío → 400", async () => {
    const res = await pedido({ ...perfil, tenant: { nombre: "  " } });
    expect(res.status).toBe(400);
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("sin datos del comercio solo guarda la configuración", async () => {
    const res = await pedido(perfil);
    expect(res.status).toBe(200);
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.configuracion.update).toHaveBeenCalled();
  });
});

describe("PUT /api/configuracion — modalidad de caja predeterminada", () => {
  const perfil = {
    razonSocial: "Empresa Test",
    cuit: "20123456789",
    direccion: "Calle 123",
    localidadId: 5,
  };
  const pedido = (body: object) =>
    PUT(
      new NextRequest("http://localhost:3000/api/configuracion", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    tx.configuracion.findFirst.mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    tx.sucursal.findMany.mockResolvedValue([]);
    tx.caja.findMany.mockResolvedValue([]);
  });

  it("guarda COMPARTIDA en una transacción y la devuelve", async () => {
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // Con los 5 s por defecto de Prisma, este cambio se cortaba con la base lenta
    expect(vi.mocked(prisma.$transaction).mock.calls[0][1]).toMatchObject({ timeout: 30000 });
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1), TenantId: BigInt(1) },
      data: { ModalidadCajaPredeterminada: "COMPARTIDA" },
      select: { Id: true },
    });
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("COMPARTIDA");
  });

  it("sin el campo no toma locks de caja ni toca la modalidad", async () => {
    const res = await pedido(perfil);
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual([]);
    expect(tx.configuracion.findFirst).not.toHaveBeenCalled();
    for (const [arg] of tx.configuracion.update.mock.calls as any[]) {
      expect(arg.data.ModalidadCajaPredeterminada).toBeUndefined();
    }
  });

  it("valor inválido → 400 sin abrir transacción", async () => {
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "OTRA" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("modalidadCajaPredeterminada");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("guarda POR_USUARIO en una transacción con caja-config primero", async () => {
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      RazonSocial: "Empresa Test",
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "POR_USUARIO",
    });
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "POR_USUARIO" });
    expect(res.status).toBe(200);
    expect(ordenLocks[0]).toBe("caja-config:1");
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1), TenantId: BigInt(1) },
      data: { ModalidadCajaPredeterminada: "POR_USUARIO" },
      select: { Id: true },
    });
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("POR_USUARIO");
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("pasar a POR_USUARIO con caja abierta en una sucursal que hereda → 409 con la lista y sin guardar", async () => {
    tx.sucursal.findMany.mockResolvedValue([{ Id: BigInt(2), Nombre: "Norte" }]);
    tx.caja.findMany.mockResolvedValue([{ SucursalId: BigInt(2) }]);
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "POR_USUARIO" });
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.error.message).toContain("Norte");
    expect(body.error.details.sucursales).toEqual([{ id: 2, nombre: "Norte" }]);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });

  it("caja abierta en una sucursal que hereda → 409 con la lista y sin guardar", async () => {
    tx.sucursal.findMany.mockResolvedValue([
      { Id: BigInt(1), Nombre: "Centro" },
      { Id: BigInt(2), Nombre: "Norte" },
    ]);
    tx.caja.findMany.mockResolvedValue([{ SucursalId: BigInt(2) }]);
    const res = await pedido({
      ...perfil,
      modalidadCajaPredeterminada: "COMPARTIDA",
      tenant: { nombre: "Mi Kiosco" },
    });
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.error.message).toContain("Norte");
    expect(body.error.details.sucursales).toEqual([{ id: 2, nombre: "Norte" }]);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("sucursal con override propio no se bloquea ni frena el cambio", async () => {
    // La consulta sólo trae las que heredan (ModalidadCaja null): la de override no llega.
    tx.sucursal.findMany.mockResolvedValue([{ Id: BigInt(1), Nombre: "Centro" }]);
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(tx.sucursal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(1), ModalidadCaja: null } }),
    );
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:1"]);
  });

  it("orden de locks: caja-config primero y sucursales en Id ascendente", async () => {
    tx.sucursal.findMany.mockResolvedValue([
      { Id: BigInt(7), Nombre: "G" },
      { Id: BigInt(3), Nombre: "C" },
    ]);
    await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:3", "caja:1:7"]);
  });

  it("el tenant sale de la sesión: un tenantId en el body se ignora", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 5 } as any);
    tx.sucursal.findMany.mockResolvedValue([{ Id: BigInt(1), Nombre: "A" }]);
    await pedido({ ...perfil, tenantId: 99, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:5", "caja:5:1"]);
    expect(tx.sucursal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(5), ModalidadCaja: null } }),
    );
  });

  it("mismo valor que el vigente: toma caja-config pero no bloquea sucursales", async () => {
    tx.configuracion.findFirst.mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual(["caja-config:1"]);
    expect(tx.sucursal.findMany).not.toHaveBeenCalled();
  });

  it("no toca PuestoCajaSeparado ni las preferencias de medio de pago si no vienen", async () => {
    await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    const [arg] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(arg.data.PuestoCajaSeparado).toBeUndefined();
    expect(arg.data.TipoFormaPagoPorDefectoVenta).toBeUndefined();
    expect(arg.data.TipoFormaPagoPorDefectoCompra).toBeUndefined();
  });

  it("sin configuración previa la crea con la modalidad pedida", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    tx.configuracion.findFirst.mockResolvedValue(null);
    tx.configuracion.create.mockResolvedValue({
      Id: BigInt(2),
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    const res = await pedido({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(201);
    const [arg] = tx.configuracion.create.mock.calls[0] as any[];
    expect(arg.data.ModalidadCajaPredeterminada).toBe("COMPARTIDA");
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Revisión desde la aceptación de T05 (spec §13.3: "Configurar modalidad
// predeterminada", "Usuario sin permiso no modifica modalidad", transversalidad).
// ---------------------------------------------------------------------------

describe("/api/configuracion — permisos y sesión", () => {
  const perfil = {
    razonSocial: "Empresa Test",
    cuit: "20123456789",
    direccion: "Calle 123",
    localidadId: 5,
  };
  const pedirPut = (body: object) =>
    PUT(
      new NextRequest("http://localhost:3000/api/configuracion", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    tx.configuracion.findFirst.mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    tx.sucursal.findMany.mockResolvedValue([]);
    tx.caja.findMany.mockResolvedValue([]);
  });

  it("GET exige configuracion:get y PUT exige configuracion:set (lectura no modifica)", async () => {
    await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    await pedirPut(perfil);
    const permisos = vi.mocked(getAuthContext).mock.calls.map(([o]) => (o as any).permission);
    expect(permisos).toEqual(["configuracion:get", "configuracion:set"]);
  });

  it("PUT sin tenant en la sesión: 401 y no abre transacción ni toma locks", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: null } as any);
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(ordenLocks).toEqual([]);
  });

  it("PUT con cuerpo no JSON: 400 sin tocar nada", async () => {
    const res = await PUT(
      new NextRequest("http://localhost:3000/api/configuracion", { method: "PUT", body: "no es json" }),
    );
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  // Spec: "Usuario sin permiso no modifica modalidad" pide un rechazo limpio (403 JSON).
  it("PUT sin permiso configuracion:set responde 403 JSON", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(403);
  });

  it("GET sin permiso configuracion:get responde 403 JSON", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    expect(res.status).toBe(403);
  });

  it("sin permiso (cualquier rechazo) la modalidad nunca llega a tocarse", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(ordenLocks).toEqual([]);
    expect(tx.configuracion.update).not.toHaveBeenCalled();
  });
});

describe("/api/configuracion — modalidad: lectura y datos del comercio", () => {
  const perfil = {
    razonSocial: "Empresa Test",
    cuit: "20123456789",
    direccion: "Calle 123",
    localidadId: 5,
  };
  const pedirPut = (body: object) =>
    PUT(
      new NextRequest("http://localhost:3000/api/configuracion", {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({ Id: BigInt(1) } as any);
    vi.mocked(prisma.tenant.findFirst).mockResolvedValue(null);
    tx.configuracion.findFirst.mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
    tx.configuracion.update.mockResolvedValue({
      Id: BigInt(1),
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    tx.sucursal.findMany.mockResolvedValue([]);
    tx.caja.findMany.mockResolvedValue([]);
  });

  it("GET de una configuración legacy sin modalidad informa TURNO_UNICO", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: null,
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("TURNO_UNICO");
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("GET de TURNO_UNICO explícito también se informa", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const { configuracion } = await res.json();
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("GET no filtra por tipo de comercio ni por módulos: solo tenant de la sesión y no eliminada", async () => {
    await GET(new NextRequest("http://localhost:3000/api/configuracion"));
    const arg = vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0] as any;
    expect(Object.keys(arg.where).sort()).toEqual(["EstaEliminado", "TenantId"]);
  });

  it("el PUT devuelve la modalidad guardada", async () => {
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("COMPARTIDA");
    expect(configuracion).not.toHaveProperty("modalidadCajaPredeterminadaDisponible");
  });

  it("cambiar la modalidad no consulta ni exige Tenant.Tipo ni módulos del Portal", async () => {
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(prisma.tenant.findFirst).not.toHaveBeenCalled(); // solo se consulta con tenant.dominio
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("volver a TURNO_UNICO sobre una configuración en COMPARTIDA se guarda", async () => {
    tx.configuracion.findFirst.mockResolvedValue({
      Id: BigInt(1),
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "TURNO_UNICO" });
    expect(res.status).toBe(200);
    expect(tx.configuracion.update).toHaveBeenCalledWith({
      where: { Id: BigInt(1), TenantId: BigInt(1) },
      data: { ModalidadCajaPredeterminada: "TURNO_UNICO" },
      select: { Id: true },
    });
  });

  it("null o número como modalidad es inválido (400) y no abre transacción", async () => {
    for (const valor of [null, 1, "", "turno_unico"]) {
      vi.mocked(prisma.$transaction).mockClear();
      const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: valor });
      expect(res.status).toBe(400);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it("el 409 por caja abierta no deja guardar el perfil del comercio ni el resto de la configuración", async () => {
    tx.sucursal.findMany.mockResolvedValue([{ Id: BigInt(4), Nombre: "Sur" }]);
    tx.caja.findMany.mockResolvedValue([{ SucursalId: BigInt(4) }]);
    const res = await pedirPut({
      ...perfil,
      modalidadCajaPredeterminada: "COMPARTIDA",
      tenant: { nombre: "Otro nombre", dominio: "otro.com" },
      puestoCajaSeparado: true,
    });
    expect(res.status).toBe(409);
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.configuracion.update).not.toHaveBeenCalled();
    expect(tx.configuracion.create).not.toHaveBeenCalled();
  });

  it("el cambio de modalidad se resuelve antes que el resto de las escrituras de la transacción", async () => {
    const eventos: string[] = [];
    tx.sucursal.findMany.mockImplementation(async () => {
      eventos.push("sucursales");
      return [];
    });
    tx.tenant.update.mockImplementation(async () => {
      eventos.push("tenant");
      return {};
    });
    tx.configuracion.update.mockImplementation(async () => {
      eventos.push("configuracion");
      return { Id: BigInt(1), LocalidadId: BigInt(5), MontoMaximoRetiroCaja: 0 };
    });
    await pedirPut({
      ...perfil,
      modalidadCajaPredeterminada: "COMPARTIDA",
      tenant: { nombre: "Mi Kiosco" },
    });
    expect(eventos.indexOf("sucursales")).toBeLessThan(eventos.indexOf("tenant"));
    expect(eventos.indexOf("sucursales")).toBeLessThan(eventos.indexOf("configuracion"));
  });

  it("sin configuración previa y sin el campo, la alta no fija modalidad (rige el default de la base)", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    tx.configuracion.create.mockResolvedValue({
      Id: BigInt(2),
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
    const res = await pedirPut(perfil);
    expect(res.status).toBe(201);
    const [arg] = tx.configuracion.create.mock.calls.at(-1) as any[];
    expect(arg.data.ModalidadCajaPredeterminada).toBeUndefined();
    expect(ordenLocks).toEqual([]);
    const { configuracion } = await res.json();
    expect(configuracion.modalidadCajaPredeterminada).toBe("TURNO_UNICO");
  });

  it("el alta de la primera configuración usa el tenant de la sesión aunque el body traiga otro", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 4 } as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    tx.configuracion.findFirst.mockResolvedValue(null);
    tx.configuracion.create.mockResolvedValue({
      Id: BigInt(2),
      LocalidadId: BigInt(5),
      MontoMaximoRetiroCaja: 0,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    });
    await pedirPut({
      ...perfil,
      TenantId: 99,
      tenantId: 99,
      modalidadCajaPredeterminada: "COMPARTIDA",
    });
    const [arg] = tx.configuracion.create.mock.calls.at(-1) as any[];
    expect(arg.data.TenantId).toBe(BigInt(4));
    expect(ordenLocks[0]).toBe("caja-config:4");
  });

  it("la actualización de una configuración existente va con el tenant de la sesión", async () => {
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 8 } as any);
    await pedirPut({ ...perfil, tenantId: 1, modalidadCajaPredeterminada: "COMPARTIDA" });
    for (const [arg] of tx.configuracion.update.mock.calls as any[]) {
      expect(Number(arg.where.TenantId)).toBe(8);
    }
    expect(tx.configuracion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(8), EstaEliminado: false } }),
    );
  });

  it("un medio por defecto 0 se guarda como Efectivo (SPEC-PAGO-001 PD5)", async () => {
    await pedirPut({
      ...perfil,
      tipoFormaPagoPorDefectoVenta: 0,
      tipoFormaPagoPorDefectoCompra: 0,
      modalidadCajaPredeterminada: "COMPARTIDA",
    });
    const [arg] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(arg.data.TipoFormaPagoPorDefectoVenta).toBe(1);
    expect(arg.data.TipoFormaPagoPorDefectoCompra).toBe(1);
  });

  it("guarda los medios habilitados sin repetir y rechaza una lista vacía o con otro código", async () => {
    await pedirPut({ ...perfil, mediosPagoHabilitados: [5, 1, 1], modalidadCajaPredeterminada: "COMPARTIDA" });
    const [arg] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(arg.data.MediosPagoHabilitados).toEqual([1, 5]);
    for (const mediosPagoHabilitados of [[], [1, 6], [0]]) {
      expect((await pedirPut({ ...perfil, mediosPagoHabilitados })).status).toBe(400);
    }
    expect((await pedirPut({ ...perfil, tipoFormaPagoPorDefectoVenta: 7 })).status).toBe(400);
  });

  it("un medio por defecto null no cambia lo guardado", async () => {
    await pedirPut({ ...perfil, tipoFormaPagoPorDefectoVenta: null, modalidadCajaPredeterminada: "COMPARTIDA" });
    const [arg] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(arg.data.TipoFormaPagoPorDefectoVenta).toBeUndefined();
  });

  it("PuestoCajaSeparado se guarda solo cuando se envía y no depende de la modalidad", async () => {
    await pedirPut({ ...perfil, puestoCajaSeparado: true, modalidadCajaPredeterminada: "COMPARTIDA" });
    const [conPuesto] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(conPuesto.data.PuestoCajaSeparado).toBe(true);
    await pedirPut({ ...perfil, modalidadCajaPredeterminada: "TURNO_UNICO" });
    const [sinPuesto] = tx.configuracion.update.mock.calls.at(-1) as any[];
    expect(sinPuesto.data.PuestoCajaSeparado).toBeUndefined();
  });

  it("un error de lock/transacción inesperado no se confunde con un éxito", async () => {
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(new Error("lock timeout"));
    const res = await pedirPut({ ...perfil, modalidadCajaPredeterminada: "COMPARTIDA" });
    expect(res.status).toBeGreaterThanOrEqual(500);
  });
});
