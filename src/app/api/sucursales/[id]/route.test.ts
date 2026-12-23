/**
 * Tests para la API de sucursal por ID (GET, PATCH, DELETE).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { assertDentroDeLimite } from "@/lib/planes/features";

vi.mock("@/lib/auth/getAuthUser", () => ({
  getAuthContext: vi.fn(),
}));
const ordenLocks = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(async (_tx: unknown, clave: string) => {
    ordenLocks.push(clave);
  }),
}));
// Transacción: las lecturas y escrituras del PATCH/DELETE pasan por acá
const tx = vi.hoisted(() => ({
  // SPEC-STOCK-001 D13: transferencias en camino de la sucursal
  transferenciaStock: { count: vi.fn(async (_: unknown) => 0) },
  sucursal: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  configuracion: { findFirst: vi.fn() },
  caja: {
    count: vi.fn(),
    // La desactivación y la baja nunca cierran ni borran cajas: estos espías lo comprueban
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
vi.mock("@/DB/prisma", () => ({
  default: {
    sucursal: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    configuracion: { findFirst: vi.fn() },
    localidad: { findFirst: vi.fn() },
    caja: { count: vi.fn() },
    perfilProveedor: { findFirst: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));
vi.mock("@/lib/planes/features", () => ({ assertDentroDeLimite: vi.fn() }));
// handleError es el real: así se ve el 400/409 de createError.*

const auth = {
  tenantId: 1,
  usuarioId: 1,
  user: {} as any,
  sucursalId: 0,
  isSuperAdmin: false,
  permissions: ["sucursales"],
};

describe("GET /api/sucursales/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
  });

  it("retorna 403 si no tiene permiso EMPLEADOS", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales/1");
    const res = await GET(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(403);
    expect(data.error).toBeDefined();
  });

  it("retorna 404 cuando la sucursal no existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/sucursales/999");
    const res = await GET(req, { params: Promise.resolve({ id: "999" }) });
    const data = await res.json();
    expect(res.status).toBe(404);
    expect(data.error).toContain("Sucursal");
  });

  it("retorna 200 con sucursal cuando existe", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Sucursal Central",
      Direccion: "Calle 1",
      Telefono: "123",
      EsPrincipal: true,
      EstaActiva: true,
      ModalidadCaja: null,
      FechaCreacion: new Date(),
      UsuariosSucursales: [],
      _count: { Cajas: 2, Comprobantes: 100 },
    } as any);
    const req = new NextRequest("http://localhost:3000/api/sucursales/1");
    const res = await GET(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.sucursal).toBeDefined();
    expect(data.sucursal.nombre).toBe("Sucursal Central");
    expect(data.sucursal.Id).toBe(1);
  });

  it("informa la modalidad heredada del comercio", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 1n, Nombre: "Central", EsPrincipal: true, EstaActiva: true, ModalidadCaja: null,
      FechaCreacion: new Date(), UsuariosSucursales: [], _count: { Cajas: 0, Comprobantes: 0 },
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales/1"), {
      params: Promise.resolve({ id: "1" }),
    });
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
  });

  it("informa el override propio por encima del comercio", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "COMPARTIDA",
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 1n, Nombre: "Central", EsPrincipal: true, EstaActiva: true, ModalidadCaja: "TURNO_UNICO",
      FechaCreacion: new Date(), UsuariosSucursales: [], _count: { Cajas: 0, Comprobantes: 0 },
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales/1"), {
      params: Promise.resolve({ id: "1" }),
    });
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: "TURNO_UNICO",
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: false,
    });
  });
});

describe("PATCH /api/sucursales/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    tx.configuracion.findFirst.mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
  });

  it("retorna 403 si no tiene permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const req = new NextRequest("http://localhost:3000/api/sucursales/1", {
      method: "PATCH",
      body: JSON.stringify({ nombre: "Nueva Sucursal" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "1" }) });
    expect(res.status).toBe(403);
  });

  it("retorna 200 con sucursal actualizada cuando el body es válido", async () => {
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst)
      .mockResolvedValueOnce({
        Id: BigInt(1),
        Nombre: "Vieja",
        EsPrincipal: false,
        EstaActiva: true,
      } as any)
      .mockResolvedValueOnce(null); // nombreDuplicado check
    tx.sucursal.update.mockResolvedValue({
      Id: BigInt(1),
      Nombre: "Sucursal Editada",
      Direccion: "Nueva Calle",
      EsPrincipal: false,
      EstaActiva: true,
      ModalidadCaja: null,
      FechaCreacion: new Date(),
    });
    const req = new NextRequest("http://localhost:3000/api/sucursales/1", {
      method: "PATCH",
      body: JSON.stringify({ nombre: "Sucursal Editada", direccion: "Nueva Calle" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "1" }) });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.sucursal.nombre).toBe("Sucursal Editada");
    expect(data.sucursal.modalidadHeredada).toBe(true);
    // Editar datos que no tocan la caja no toma locks
    expect(ordenLocks).toEqual([]);
  });
});

describe("GET y PATCH /api/sucursales/[id] — localidad (SPEC-PROV-007 D3)", () => {
  const pedido = (body: object) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "2" }) },
    );
  const norte = {
    Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null, LocalidadId: null,
  };
  const localidad = {
    Id: 55n,
    Descripcion: "Quilmes",
    Departamento: { Descripcion: "Quilmes", Provincia: { Descripcion: "Buenos Aires" } },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte as any);
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({ Id: 55n } as any);
    tx.configuracion.findFirst.mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
    tx.sucursal.update.mockImplementation(async ({ data }: any) => ({
      ...norte,
      LocalidadId: data.LocalidadId === undefined ? null : data.LocalidadId,
      Localidad: data.LocalidadId ? localidad : null,
    }));
  });

  it("GET devuelve localidadId y la localidad con su departamento y provincia", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      ...norte,
      LocalidadId: 55n,
      Localidad: localidad,
      FechaCreacion: new Date(),
      UsuariosSucursales: [],
      _count: { Cajas: 0, Comprobantes: 0 },
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales/2"), {
      params: Promise.resolve({ id: "2" }),
    });
    const data = await res.json();
    expect(data.sucursal.localidadId).toBe(55);
    expect(data.sucursal.localidad).toEqual({
      id: 55,
      nombre: "Quilmes",
      departamento: "Quilmes",
      provincia: "Buenos Aires",
    });
  });

  it("asigna la localidad, la valida contra el catálogo y la devuelve", async () => {
    const res = await pedido({ localidadId: 55 });
    const data = await res.json();
    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.localidad.findFirst).mock.calls[0][0] as any).where;
    expect(where).toEqual({ Id: 55n, EstaEliminado: false });
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect(arg.data.LocalidadId).toBe(55n);
    expect(data.sucursal.localidadId).toBe(55);
    expect(data.sucursal.localidad.nombre).toBe("Quilmes");
    // No toca la caja: sin locks
    expect(ordenLocks).toEqual([]);
  });

  it("null quita la localidad sin consultar el catálogo", async () => {
    const res = await pedido({ localidadId: null });
    const data = await res.json();
    expect(res.status).toBe(200);
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect(arg.data.LocalidadId).toBeNull();
    expect(prisma.localidad.findFirst).not.toHaveBeenCalled();
    expect(data.sucursal.localidadId).toBeNull();
    expect(data.sucursal.localidad).toBeNull();
  });

  it("sin localidadId en el body no se toca la localidad", async () => {
    const res = await pedido({ nombre: "Norte" });
    expect(res.status).toBe(200);
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect(arg.data).not.toHaveProperty("LocalidadId");
    expect(prisma.localidad.findFirst).not.toHaveBeenCalled();
  });

  it("una localidad inexistente o eliminada da 400 y no escribe", async () => {
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue(null);
    const res = await pedido({ localidadId: 999 });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(JSON.stringify(data)).toContain("La localidad no existe");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("rechaza un localidadId que no es un número positivo", async () => {
    for (const localidadId of [0, -1, 2.5, "55"]) {
      const res = await pedido({ localidadId });
      expect(res.status).toBe(400);
    }
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/sucursales/[id] — activar y desactivar", () => {
  const actualizada = {
    Id: 2n,
    Nombre: "Norte",
    Direccion: null,
    EsPrincipal: false,
    EstaActiva: false,
    ModalidadCaja: null,
    FechaCreacion: new Date(),
  };
  const pedido = (body: object) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "2" }) },
    );
  const norte = (extra: object = {}) => ({
    Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null, ...extra,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    tx.caja.count.mockResolvedValue(0);
    tx.sucursal.update.mockResolvedValue(actualizada);
    tx.configuracion.findFirst.mockResolvedValue({
      Id: 1n,
      ModalidadCajaPredeterminada: "TURNO_UNICO",
    });
  });

  it("no deja desactivar la sucursal principal", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte({ Nombre: "Central", EsPrincipal: true }) as any);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("principal");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("desactivar con la caja abierta responde 409 y no escribe", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte() as any);
    tx.sucursal.findFirst.mockResolvedValue(norte());
    tx.caja.count.mockResolvedValue(1);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("caja abierta");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("controla la caja abierta filtrando por comercio y sucursal", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte() as any);
    tx.sucursal.findFirst.mockResolvedValue(norte());
    await pedido({ estaActiva: false });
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

  it("desactivar toma caja-config y después la caja de la sucursal", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte() as any);
    tx.sucursal.findFirst.mockResolvedValue(norte());
    await pedido({ estaActiva: false });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "transferencias:1:2"]);
  });

  it("desactiva una sucursal secundaria sin caja abierta", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte() as any);
    tx.sucursal.findFirst.mockResolvedValue(norte());
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(200);
    expect(assertDentroDeLimite).not.toHaveBeenCalled();
    expect(tx.sucursal.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { Id: 2n, TenantId: 1n } }),
    );
  });

  it("si la sucursal se dio de baja antes de tomar el lock, responde 404", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte() as any);
    tx.sucursal.findFirst.mockResolvedValue(null);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(404);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("reactivar respeta el límite de sucursales del plan", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte({ EstaActiva: false }) as any);
    await pedido({ estaActiva: true });
    expect(assertDentroDeLimite).toHaveBeenCalledWith(1, "sucursales");
  });
});

describe("PATCH /api/sucursales/[id] — modalidad de caja", () => {
  const pedido = (body: object) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "2" }) },
    );
  const norte = (modalidad: string | null) => ({
    Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true, ModalidadCaja: modalidad,
  });
  const predeterminada = (m: string) =>
    tx.configuracion.findFirst.mockResolvedValue({ Id: 1n, ModalidadCajaPredeterminada: m });
  const dejarActual = (modalidad: string | null) => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte(modalidad) as any);
    tx.sucursal.findFirst.mockResolvedValue(norte(modalidad));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    tx.caja.count.mockResolvedValue(0);
    predeterminada("TURNO_UNICO");
    tx.sucursal.update.mockImplementation(async ({ data }: any) => ({
      Id: 2n,
      Nombre: "Norte",
      Direccion: null,
      Telefono: null,
      EsPrincipal: false,
      EstaActiva: true,
      ModalidadCaja: data.ModalidadCaja === undefined ? null : data.ModalidadCaja,
    }));
  });

  it("acepta POR_USUARIO como override y toma caja-config y la caja de la sucursal", async () => {
    dejarActual(null);
    const res = await pedido({ modalidadCaja: "POR_USUARIO" });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2"]);
    expect(tx.sucursal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ModalidadCaja: "POR_USUARIO" }),
      }),
    );
    expect(data.sucursal).toMatchObject({
      modalidadCajaPropia: "POR_USUARIO",
      modalidadCajaEfectiva: "POR_USUARIO",
      modalidadHeredada: false,
    });
  });

  it("cambiar a POR_USUARIO con la caja abierta: 409 y no escribe", async () => {
    dejarActual(null); // hereda TURNO_UNICO → pasa a POR_USUARIO
    tx.caja.count.mockResolvedValue(1);
    const res = await pedido({ modalidadCaja: "POR_USUARIO" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("caja abierta");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("salir de POR_USUARIO con caja abierta: 409; sin caja abierta guarda", async () => {
    dejarActual("POR_USUARIO");
    tx.caja.count.mockResolvedValue(1);
    const bloqueada = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(bloqueada.status).toBe(409);
    expect(tx.sucursal.update).not.toHaveBeenCalled();

    tx.caja.count.mockResolvedValue(0);
    const ok = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(ok.status).toBe(200);
    expect(tx.sucursal.update).toHaveBeenCalled();
  });

  it("rechaza una modalidad desconocida con 400", async () => {
    dejarActual(null);
    const res = await pedido({ modalidadCaja: "OTRA" });
    expect(res.status).toBe(400);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("toma caja-config y después la caja de la sucursal al cambiar el override", async () => {
    dejarActual(null);
    await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2"]);
  });

  it("cambia la efectiva con la caja abierta: 409 y no escribe", async () => {
    dejarActual(null); // hereda TURNO_UNICO → pasa a COMPARTIDA
    tx.caja.count.mockResolvedValue(1);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("caja abierta");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("cambia la efectiva sin caja abierta: guarda el override", async () => {
    dejarActual(null);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(tx.sucursal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { Id: 2n, TenantId: 1n },
        data: expect.objectContaining({ ModalidadCaja: "COMPARTIDA" }),
      }),
    );
    expect(data.sucursal).toMatchObject({
      modalidadCajaPropia: "COMPARTIDA",
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: false,
    });
  });

  it("pasar de heredar TURNO_UNICO a propio TURNO_UNICO se permite con caja abierta", async () => {
    dejarActual(null);
    tx.caja.count.mockResolvedValue(1);
    const res = await pedido({ modalidadCaja: "TURNO_UNICO" });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.sucursal.update).toHaveBeenCalled();
  });

  it("volver a heredar (null) cambia la efectiva según el comercio y se controla", async () => {
    predeterminada("TURNO_UNICO");
    dejarActual("COMPARTIDA"); // propia COMPARTIDA → hereda TURNO_UNICO
    tx.caja.count.mockResolvedValue(1);
    const res = await pedido({ modalidadCaja: null });
    expect(res.status).toBe(409);
  });

  it("volver a heredar (null) sin caja abierta guarda null y responde heredada", async () => {
    dejarActual("COMPARTIDA");
    const res = await pedido({ modalidadCaja: null });
    expect(res.status).toBe(200);
    expect(tx.sucursal.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ModalidadCaja: null }) }),
    );
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("sin modalidadCaja en el body no se toca el override", async () => {
    dejarActual("COMPARTIDA");
    await pedido({ direccion: "Calle 2" });
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect("ModalidadCaja" in arg.data).toBe(false);
  });

  it("el tenantId del body no se usa", async () => {
    dejarActual(null);
    await pedido({ modalidadCaja: "COMPARTIDA", tenantId: 99 });
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(1n);
    expect(arg.data.TenantId).toBeUndefined();
  });

  it("una sucursal de otro comercio da 404 y no toma locks", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(404);
    expect(ordenLocks).toEqual([]);
    const arg = vi.mocked(prisma.sucursal.findFirst).mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(1n);
  });
});

describe("PATCH /api/sucursales/[id] — modalidad: cuándo cambia la efectiva (T5B)", () => {
  const pedido = (body: object) =>
    PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "2" }) },
    );
  const norte = (modalidad: string | null, extra: object = {}) => ({
    Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true, ModalidadCaja: modalidad, ...extra,
  });
  const predeterminada = (m: string) =>
    tx.configuracion.findFirst.mockResolvedValue({ Id: 1n, ModalidadCajaPredeterminada: m });
  const dejarActual = (modalidad: string | null, extra: object = {}) => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte(modalidad, extra) as any);
    tx.sucursal.findFirst.mockResolvedValue(norte(modalidad, extra));
  };
  /** Registra en el mismo orden los locks, el control de cajas y las escrituras. */
  const cajasAbiertas = (n: number) =>
    tx.caja.count.mockImplementation(async () => {
      ordenLocks.push("count");
      return n;
    });

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    cajasAbiertas(0);
    predeterminada("TURNO_UNICO");
    tx.sucursal.update.mockImplementation(async ({ data }: any) => {
      ordenLocks.push("update");
      return {
        Id: 2n, Nombre: "Norte", Direccion: null, Telefono: null,
        EsPrincipal: false, EstaActiva: data.EstaActiva ?? true,
        ModalidadCaja: data.ModalidadCaja === undefined ? null : data.ModalidadCaja,
      };
    });
  });

  it("sobrescribir: pasar de un override a otro distinto con la caja abierta da 409 y no escribe", async () => {
    dejarActual("COMPARTIDA");
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "TURNO_UNICO" });
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.code).toBe("CONFLICT");
    expect(data.error.message).toContain("modalidad");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("repetir el mismo override con la caja abierta se permite (la efectiva no cambia) y no controla cajas", async () => {
    dejarActual("COMPARTIDA");
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.sucursal.update).toHaveBeenCalled();
  });

  it("heredar → heredar (null sobre null) con la caja abierta se permite", async () => {
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: null });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadHeredada: true,
    });
  });

  it("volver a heredar cuando el comercio ya tiene la misma modalidad se permite con la caja abierta", async () => {
    predeterminada("COMPARTIDA");
    dejarActual("COMPARTIDA"); // propia COMPARTIDA, el comercio también: la efectiva no cambia
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: null });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.sucursal.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ModalidadCaja: null }) }),
    );
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: true,
    });
  });

  it("sobrescribir con el mismo valor que el comercio (heredaba COMPARTIDA) se permite con la caja abierta", async () => {
    predeterminada("COMPARTIDA");
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: "COMPARTIDA",
      modalidadCajaEfectiva: "COMPARTIDA",
      modalidadHeredada: false,
    });
  });

  it("la efectiva se compara contra el comercio de la sesión: si el comercio es COMPARTIDA, pasar de heredar a TURNO_UNICO la cambia (409)", async () => {
    predeterminada("COMPARTIDA");
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "TURNO_UNICO" });
    expect(res.status).toBe(409);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("sin configuración del comercio rige TURNO_UNICO de fábrica", async () => {
    tx.configuracion.findFirst.mockResolvedValue(null);
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "TURNO_UNICO" });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
  });

  it("orden: caja-config, caja de la sucursal, control de cajas y recién después la escritura", async () => {
    dejarActual(null);
    await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count", "update"]);
  });

  it("con 409 los locks se tomaron antes del control y no hay escritura", async () => {
    dejarActual(null);
    cajasAbiertas(1);
    await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count"]);
  });

  it("repetir el override toma igual los locks (serializa con las aperturas) aunque no controle cajas", async () => {
    dejarActual("COMPARTIDA");
    await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "update"]);
  });

  it("relee la sucursal y la configuración dentro de la transacción, filtradas por comercio", async () => {
    dejarActual(null);
    await pedido({ modalidadCaja: "COMPARTIDA" });
    const suc = tx.sucursal.findFirst.mock.calls[0][0] as any;
    expect(suc.where).toMatchObject({ Id: 2n, TenantId: 1n, EstaEliminado: false });
    const conf = tx.configuracion.findFirst.mock.calls[0][0] as any;
    expect(conf.where.TenantId).toBe(1n);
  });

  it("si la sucursal pasó a otro estado antes del lock (relectura nula) responde 404 y no escribe", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte(null) as any);
    tx.sucursal.findFirst.mockResolvedValue(null);
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(404);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("usa la modalidad releída bajo el lock y no la leída antes: una apertura en carrera cambia el resultado", async () => {
    // Fuera de la transacción hereda; adentro (ya con lock) otro admin la dejó propia COMPARTIDA
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(norte(null) as any);
    tx.sucursal.findFirst.mockResolvedValue(norte("COMPARTIDA"));
    cajasAbiertas(1);
    const res = await pedido({ modalidadCaja: "TURNO_UNICO" }); // COMPARTIDA → TURNO_UNICO
    expect(res.status).toBe(409);
  });

  it("modalidadCaja con un tipo inválido (número) da 400 y no abre transacción", async () => {
    dejarActual(null);
    const res = await pedido({ modalidadCaja: 5 });
    expect(res.status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("editar solo el nombre o la dirección no toma locks ni controla cajas", async () => {
    dejarActual(null);
    vi.mocked(prisma.sucursal.findFirst)
      .mockResolvedValueOnce(norte(null) as any)
      .mockResolvedValueOnce(null); // sin nombre duplicado
    const res = await pedido({ nombre: "Norte 2", direccion: "Calle 3" });
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual(["update"]);
    expect(tx.caja.count).not.toHaveBeenCalled();
    expect(tx.sucursal.findFirst).not.toHaveBeenCalled();
  });

  it("la respuesta de un override nuevo y la de volver a heredar traen los tres campos", async () => {
    dejarActual(null);
    const r1 = await (await pedido({ modalidadCaja: "COMPARTIDA" })).json();
    expect(Object.keys(r1.sucursal)).toEqual(
      expect.arrayContaining(["modalidadCajaPropia", "modalidadCajaEfectiva", "modalidadHeredada"]),
    );
    dejarActual("COMPARTIDA");
    const r2 = await (await pedido({ modalidadCaja: null })).json();
    expect(r2.sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("el tenantId no se toma del body ni para los filtros ni para la escritura", async () => {
    dejarActual(null);
    await pedido({ modalidadCaja: "COMPARTIDA", tenantId: 99, TenantId: 99 });
    for (const c of tx.caja.count.mock.calls) {
      expect((c[0] as any).where.TenantId).toBe(1n);
    }
    expect(ordenLocks.filter((k) => k.startsWith("caja"))).toEqual(["caja-config:1", "caja:1:2"]);
    const arg = tx.sucursal.update.mock.calls[0][0] as any;
    expect(arg.where.TenantId).toBe(1n);
    expect(arg.data).not.toHaveProperty("TenantId");
  });

  // --- estado de la sucursal ---

  it("desactivar sin cambiar la modalidad con la caja abierta da 409 con el mensaje de desactivar", async () => {
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ estaActiva: false });
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.message).toContain("desactivar");
    expect(data.error.message).not.toContain("modalidad");
  });

  it("desactivar y repetir el mismo override con la caja abierta sigue siendo 409 (desactivar)", async () => {
    dejarActual("COMPARTIDA");
    cajasAbiertas(1);
    const res = await pedido({ estaActiva: false, modalidadCaja: "COMPARTIDA" });
    const data = await res.json();
    expect(res.status).toBe(409);
    expect(data.error.message).toContain("desactivar");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("cambiar la modalidad y desactivar a la vez con la caja abierta da 409 y no escribe nada", async () => {
    dejarActual(null);
    cajasAbiertas(1);
    const res = await pedido({ estaActiva: false, modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(409);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
    expect(tx.sucursal.updateMany).not.toHaveBeenCalled();
  });

  it("desactivar con la caja abierta no cierra ni borra la sesión", async () => {
    dejarActual(null);
    cajasAbiertas(1);
    await pedido({ estaActiva: false });
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.delete).not.toHaveBeenCalled();
    expect(tx.caja.deleteMany).not.toHaveBeenCalled();
  });

  it("desactivar sin caja abierta tampoco toca las cajas (el historial queda)", async () => {
    dejarActual(null);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(200);
    expect(tx.caja.update).not.toHaveBeenCalled();
    expect(tx.caja.updateMany).not.toHaveBeenCalled();
    expect(tx.caja.delete).not.toHaveBeenCalled();
    expect(tx.caja.deleteMany).not.toHaveBeenCalled();
    expect((await res.json()).sucursal.estaActiva).toBe(false);
  });

  it("desactivar: lock config, lock sucursal, control de cajas y recién después escribe", async () => {
    dejarActual(null);
    await pedido({ estaActiva: false });
    expect(ordenLocks).toEqual(["caja-config:1", "caja:1:2", "count", "transferencias:1:2", "update"]);
  });

  it("STOCK-001 D13: con transferencias en camino no se desactiva", async () => {
    dejarActual(null);
    tx.transferenciaStock.count.mockResolvedValueOnce(1);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe("Tiene transferencias en camino: recibilas o anulalas antes");
    expect(tx.transferenciaStock.count).toHaveBeenLastCalledWith({
      where: { TenantId: 1n, Estado: "ENVIADA", OR: [{ SucursalOrigenId: 2n }, { SucursalDestinoId: 2n }] },
    });
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("desactivar una sucursal que ya estaba inactiva no controla cajas (no hay cambio de estado)", async () => {
    dejarActual(null, { EstaActiva: false });
    cajasAbiertas(1);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(200);
    expect(tx.caja.count).not.toHaveBeenCalled();
  });

  it("reactivar no toma locks ni controla cajas", async () => {
    dejarActual(null, { EstaActiva: false });
    cajasAbiertas(1);
    const res = await pedido({ estaActiva: true });
    expect(res.status).toBe(200);
    expect(ordenLocks).toEqual(["update"]);
    expect(tx.caja.count).not.toHaveBeenCalled();
  });

  it("no deja desactivar si en el mismo pedido se marca como principal", async () => {
    dejarActual(null);
    const res = await pedido({ estaActiva: false, esPrincipal: true });
    expect(res.status).toBe(400);
    expect(tx.sucursal.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("la desactivación de la principal se rechaza antes de tomar locks", async () => {
    dejarActual(null, { EsPrincipal: true });
    await pedido({ estaActiva: false });
    expect(ordenLocks).toEqual([]);
  });

  it("una sucursal de otro comercio no se desactiva: 404, sin locks ni transacción", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const res = await pedido({ estaActiva: false });
    expect(res.status).toBe(404);
    expect(ordenLocks).toEqual([]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sin permiso de sucursales no hay locks ni escrituras", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await pedido({ modalidadCaja: "COMPARTIDA" });
    expect(res.status).toBe(403);
    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
    expect(ordenLocks).toEqual([]);
  });
});

describe("GET /api/sucursales/[id] — modalidad (T5B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
  });

  it("filtra por el comercio de la sesión y lee la configuración del mismo comercio", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue({
      Id: 1n, ModalidadCajaPredeterminada: "TURNO_UNICO",
    } as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 1n, Nombre: "C", EsPrincipal: true, EstaActiva: true, ModalidadCaja: null,
      FechaCreacion: new Date(), UsuariosSucursales: [], _count: { Cajas: 0, Comprobantes: 0 },
    } as any);
    await GET(new NextRequest("http://localhost:3000/api/sucursales/1"), {
      params: Promise.resolve({ id: "1" }),
    });
    const suc = vi.mocked(prisma.sucursal.findFirst).mock.calls[0][0] as any;
    expect(suc.where).toMatchObject({ Id: 1n, TenantId: 1n, EstaEliminado: false });
    const conf = vi.mocked(prisma.configuracion.findFirst).mock.calls[0][0] as any;
    expect(conf.where.TenantId).toBe(1n);
  });

  it("sin configuración del comercio informa TURNO_UNICO heredada", async () => {
    vi.mocked(prisma.configuracion.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 1n, Nombre: "C", EsPrincipal: true, EstaActiva: true, ModalidadCaja: null,
      FechaCreacion: new Date(), UsuariosSucursales: [], _count: { Cajas: 0, Comprobantes: 0 },
    } as any);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales/1"), {
      params: Promise.resolve({ id: "1" }),
    });
    expect((await res.json()).sucursal).toMatchObject({
      modalidadCajaPropia: null,
      modalidadCajaEfectiva: "TURNO_UNICO",
      modalidadHeredada: true,
    });
  });

  it("una sucursal de otro comercio da 404 y no revela la modalidad", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/sucursales/77"), {
      params: Promise.resolve({ id: "77" }),
    });
    expect(res.status).toBe(404);
    expect(prisma.configuracion.findFirst).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/sucursales/[id]", () => {
  const baja = () =>
    DELETE(
      new NextRequest("http://localhost:3000/api/sucursales/2", { method: "DELETE" }),
      { params: Promise.resolve({ id: "2" }) },
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true,
    } as any);
    tx.caja.count.mockResolvedValue(0);
    tx.sucursal.update.mockResolvedValue({});
  });

  it("con la caja abierta responde 409 (antes 400) y no da de baja", async () => {
    tx.caja.count.mockResolvedValue(1);
    const res = await baja();
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toContain("caja abierta");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("controla la caja abierta de este comercio y sucursal", async () => {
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

  it("toma caja-config y después la caja de la sucursal", async () => {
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

  it("una sucursal de otro comercio da 404", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue(null);
    const res = await baja();
    expect(res.status).toBe(404);
    expect(ordenLocks).toEqual([]);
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

describe("DELETE /api/sucursales/[id] — orden y límites (T5B)", () => {
  const baja = (id = "2") =>
    DELETE(
      new NextRequest(`http://localhost:3000/api/sucursales/${id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id }) },
    );

  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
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

  it("con 409 los locks ya estaban tomados y no se escribe", async () => {
    tx.caja.count.mockImplementation(async () => {
      ordenLocks.push("count");
      return 2;
    });
    const res = await baja();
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

describe("sucursales/[id]: el depósito de pedidos no se desactiva (SPEC-PROV-005 D16)", () => {
  const params = { params: Promise.resolve({ id: "2" }) };
  beforeEach(() => {
    vi.clearAllMocks();
    ordenLocks.length = 0;
    vi.mocked(getAuthContext).mockResolvedValue(auth as any);
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({
      Id: 2n, Nombre: "Norte", EsPrincipal: false, EstaActiva: true, ModalidadCaja: null,
    } as any);
    tx.caja.count.mockResolvedValue(0);
    tx.sucursal.update.mockResolvedValue({});
    vi.mocked(prisma.perfilProveedor.findFirst).mockResolvedValue({ TenantId: 1n } as any);
  });

  it("PATCH estaActiva false: 400 con el mensaje y sin escribir", async () => {
    const res = await PATCH(
      new NextRequest("http://localhost:3000/api/sucursales/2", {
        method: "PATCH",
        body: JSON.stringify({ estaActiva: false }),
      }),
      params,
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("Es el depósito de pedidos: cambialo antes en el perfil");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
    expect(prisma.perfilProveedor.findFirst).toHaveBeenCalledWith({
      where: { TenantId: 1n, DepositoPedidosId: 2n },
      select: { TenantId: true },
    });
  });

  it("DELETE: 400 con el mensaje y sin dar de baja", async () => {
    const res = await DELETE(
      new NextRequest("http://localhost:3000/api/sucursales/2", { method: "DELETE" }),
      params,
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("Es el depósito de pedidos");
    expect(tx.sucursal.update).not.toHaveBeenCalled();
  });

  it("si no es el depósito, la baja sigue como siempre", async () => {
    vi.mocked(prisma.perfilProveedor.findFirst).mockResolvedValue(null);
    const res = await DELETE(
      new NextRequest("http://localhost:3000/api/sucursales/2", { method: "DELETE" }),
      params,
    );
    expect(res.status).toBe(200);
  });
});
