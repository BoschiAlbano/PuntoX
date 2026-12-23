/**
 * Tests de las zonas de reparto (SPEC-PROV-007, D1, D9, R4, R7, §5.2).
 * Se mockean `getAuthContext` y Prisma; `handleError` es el real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH, DELETE } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    localidad: { count: vi.fn() },
    zonaReparto: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findFirstOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    zonaRepartoLocalidad: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

const BASE = "http://localhost:3000/api/portal-proveedor/reparto/zonas";
const TENANT = 7;

/** Zona tal como la devuelve el `select` de la ruta. */
function zonaDb(extra: Record<string, unknown> = {}) {
  return {
    Id: BigInt(3),
    Nombre: "Centro",
    DiasReparto: [5, 2],
    EstaEliminado: false,
    Localidades: [
      {
        Localidad: {
          Id: BigInt(11),
          Descripcion: "Quilmes",
          Departamento: { Descripcion: "Quilmes", Provincia: { Descripcion: "Buenos Aires" } },
        },
      },
    ],
    ...extra,
  };
}

function req(url: string, method = "GET", body?: unknown) {
  return new NextRequest(url, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** `where` del primer llamado a un mock de Prisma. */
function whereDe(mock: unknown, llamado = 0) {
  return (vi.mocked(mock as (...a: unknown[]) => unknown).mock.calls[llamado][0] as {
    where: Record<string, unknown>;
  }).where;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({
    tenantId: TENANT,
    usuarioId: 1,
    user: {} as never,
    sucursalId: 0,
    isSuperAdmin: false,
    permissions: ["reparto:get", "reparto:set"],
  } as never);
  vi.mocked(prisma.$transaction).mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb(prisma)) as never);
  vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([]);
  vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.localidad.count).mockResolvedValue(1);
});

describe("GET /api/portal-proveedor/reparto/zonas", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(req(BASE));
    expect(res.status).toBe(403);
  });

  it("pide reparto:get y tipo de comercio PROVEEDOR", async () => {
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([]);
    await GET(req(BASE));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.REPARTO, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("lista las zonas activas del comercio con data y pagination", async () => {
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(1);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([zonaDb()] as never);

    const res = await GET(req(`${BASE}?page=1&limit=10`));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.pagination).toMatchObject({ total: 1, page: 1, limit: 10, totalPages: 1 });
    expect(json.data[0]).toEqual({
      id: 3,
      nombre: "Centro",
      diasReparto: [2, 5],
      localidades: [
        { id: 11, nombre: "Quilmes", departamento: "Quilmes", provincia: "Buenos Aires" },
      ],
      cantidadLocalidades: 1,
      estaEliminado: false,
    });
    // Multi-tenant: filtra por el comercio de la sesión, sin las desactivadas
    expect(whereDe(prisma.zonaReparto.findMany)).toMatchObject({
      TenantId: BigInt(TENANT),
      EstaEliminado: false,
    });
    expect(whereDe(prisma.zonaReparto.count)).toMatchObject({ TenantId: BigInt(TENANT) });
  });

  it("con incluirInactivos=true muestra también las desactivadas", async () => {
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([]);
    await GET(req(`${BASE}?incluirInactivos=true`));
    const where = whereDe(prisma.zonaReparto.findMany);
    expect(where.TenantId).toBe(BigInt(TENANT));
    expect(where).not.toHaveProperty("EstaEliminado");
  });

  it("busca por nombre de zona o de localidad", async () => {
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([]);
    await GET(req(`${BASE}?q=quil&sortBy=Nombre&sortOrder=asc`));
    expect(whereDe(prisma.zonaReparto.findMany)).toMatchObject({
      OR: [
        { Nombre: { contains: "quil", mode: "insensitive" } },
        { Localidades: { some: { Localidad: { Descripcion: { contains: "quil", mode: "insensitive" } } } } },
      ],
    });
  });

  it("?Id= devuelve esa zona con sus localidades, filtrando por comercio", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(zonaDb() as never);
    const res = await GET(req(`${BASE}?Id=3`));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.id).toBe(3);
    expect(json.localidades).toHaveLength(1);
    expect(whereDe(prisma.zonaReparto.findFirst)).toEqual({
      Id: BigInt(3),
      TenantId: BigInt(TENANT),
    });
  });

  it("?Id= de una zona ajena es 404", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(null);
    const res = await GET(req(`${BASE}?Id=99`));
    expect(res.status).toBe(404);
  });

  it("?Id= inválido es 400", async () => {
    const res = await GET(req(`${BASE}?Id=abc`));
    expect(res.status).toBe(400);
  });

  it("?localidades=ocupadas devuelve las localidades usadas por las zonas del comercio", async () => {
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([
      { LocalidadId: BigInt(11), ZonaId: BigInt(3), Zona: { Nombre: "Centro" } },
    ] as never);

    const res = await GET(req(`${BASE}?localidades=ocupadas`));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual([{ localidadId: 11, zonaId: 3, zonaNombre: "Centro" }]);
    expect(whereDe(prisma.zonaRepartoLocalidad.findMany)).toEqual({ TenantId: BigInt(TENANT) });
  });

  it("?localidades=ocupadas&excluirZonaId= deja afuera la zona que se edita", async () => {
    await GET(req(`${BASE}?localidades=ocupadas&excluirZonaId=3`));
    expect(whereDe(prisma.zonaRepartoLocalidad.findMany)).toEqual({
      TenantId: BigInt(TENANT),
      ZonaId: { not: BigInt(3) },
    });
  });
});

describe("POST /api/portal-proveedor/reparto/zonas", () => {
  const cuerpo = { nombre: "Centro", diasReparto: [5, 2], localidadIds: [11, 12] };

  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await POST(req(BASE, "POST", cuerpo));
    expect(res.status).toBe(403);
    expect(prisma.zonaReparto.create).not.toHaveBeenCalled();
  });

  it("pide reparto:set y tipo de comercio PROVEEDOR", async () => {
    vi.mocked(prisma.zonaReparto.create).mockResolvedValue(zonaDb() as never);
    await POST(req(BASE, "POST", cuerpo));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.REPARTO, tipoComercio: "PROVEEDOR" }),
    );
  });

  it.each([
    ["sin días", { ...cuerpo, diasReparto: [] }],
    ["día fuera de rango", { ...cuerpo, diasReparto: [8] }],
    ["días repetidos", { ...cuerpo, diasReparto: [2, 2] }],
    ["sin nombre", { ...cuerpo, nombre: "  " }],
    ["localidades repetidas", { ...cuerpo, localidadIds: [11, 11] }],
    ["un tenantId en el body", { ...cuerpo, TenantId: 99 }],
  ])("400 con body inválido: %s", async (_caso, body) => {
    const res = await POST(req(BASE, "POST", body));
    expect(res.status).toBe(400);
    expect(prisma.zonaReparto.create).not.toHaveBeenCalled();
  });

  it("crea la zona con el tenant de la sesión y sus localidades", async () => {
    vi.mocked(prisma.zonaReparto.create).mockResolvedValue(zonaDb() as never);
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);

    const res = await POST(req(BASE, "POST", cuerpo));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toMatchObject({ id: 3, nombre: "Centro", diasReparto: [2, 5] });
    const data = vi.mocked(prisma.zonaReparto.create).mock.calls[0][0].data;
    expect(data).toMatchObject({
      TenantId: BigInt(TENANT),
      Nombre: "Centro",
      DiasReparto: [2, 5],
      Localidades: {
        createMany: {
          data: [
            { TenantId: BigInt(TENANT), LocalidadId: BigInt(11) },
            { TenantId: BigInt(TENANT), LocalidadId: BigInt(12) },
          ],
        },
      },
    });
    // El control de localidades ocupadas mira solo las del comercio
    expect(whereDe(prisma.zonaRepartoLocalidad.findMany)).toMatchObject({
      TenantId: BigInt(TENANT),
      LocalidadId: { in: [BigInt(11), BigInt(12)] },
    });
  });

  it("409 'Quilmes ya está en la zona Centro' si la localidad está en otra zona", async () => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([
      { Localidad: { Descripcion: "Quilmes" }, Zona: { Nombre: "Centro" } },
    ] as never);

    const res = await POST(req(BASE, "POST", { ...cuerpo, nombre: "Sur" }));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Quilmes ya está en la zona Centro");
    expect(prisma.zonaReparto.create).not.toHaveBeenCalled();
  });

  it("409 nombra las primeras localidades y cuenta el resto si hay varias", async () => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue(
      ["Quilmes", "Bernal", "Ezpeleta", "Berazategui", "Hudson"].map((n) => ({
        Localidad: { Descripcion: n },
        Zona: { Nombre: "Centro" },
      })) as never,
    );

    const res = await POST(req(BASE, "POST", { ...cuerpo, nombre: "Sur" }));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.message).toBe(
      "Quilmes ya está en la zona Centro; Bernal ya está en la zona Centro; Ezpeleta ya está en la zona Centro; y 2 más",
    );
  });

  it("400 si alguna localidad no existe en el catálogo", async () => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(1); // se pidieron 2
    const res = await POST(req(BASE, "POST", cuerpo));
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.message).toBe("Alguna de las localidades no existe");
    expect(prisma.zonaReparto.create).not.toHaveBeenCalled();
  });

  it("409 si ya hay una zona activa con ese nombre", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue({ Id: BigInt(9) } as never);
    const res = await POST(req(BASE, "POST", cuerpo));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Ya hay una zona con ese nombre");
    expect(whereDe(prisma.zonaReparto.findFirst)).toMatchObject({
      TenantId: BigInt(TENANT),
      EstaEliminado: false,
    });
  });

  it("traduce el P2002 del índice único al mismo 409 con los nombres reales", async () => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);
    // 1ª lectura (dentro de la transacción): libres; 2ª (al traducir): otra operación la ocupó
    vi.mocked(prisma.zonaRepartoLocalidad.findMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { Localidad: { Descripcion: "Bernal" }, Zona: { Nombre: "Sur" } },
      ] as never);
    vi.mocked(prisma.zonaReparto.create).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    const res = await POST(req(BASE, "POST", cuerpo));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Bernal ya está en la zona Sur");
  });

  it("si no puede nombrar la zona, el P2002 sigue siendo un 409", async () => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);
    vi.mocked(prisma.zonaReparto.create).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );
    const res = await POST(req(BASE, "POST", cuerpo));
    expect(res.status).toBe(409);
  });
});

describe("PATCH /api/portal-proveedor/reparto/zonas", () => {
  const cuerpo = { id: 3, nombre: "Centro 2", diasReparto: [1, 4], localidadIds: [11, 13] };

  beforeEach(() => {
    vi.mocked(prisma.localidad.count).mockResolvedValue(2);
  });

  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    expect(res.status).toBe(403);
  });

  it("400 sin id", async () => {
    const { id: _id, ...sinId } = cuerpo;
    void _id;
    const res = await PATCH(req(BASE, "PATCH", sinId));
    expect(res.status).toBe(400);
  });

  it("404 si la zona no es del comercio", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValueOnce(null);
    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    expect(res.status).toBe(404);
    expect(whereDe(prisma.zonaReparto.findFirst)).toEqual({
      Id: BigInt(3),
      TenantId: BigInt(TENANT),
    });
    expect(prisma.zonaRepartoLocalidad.deleteMany).not.toHaveBeenCalled();
  });

  it("409 si la zona está desactivada", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValueOnce({
      Id: BigInt(3),
      EstaEliminado: true,
    } as never);
    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    expect(res.status).toBe(409);
    expect(prisma.zonaReparto.update).not.toHaveBeenCalled();
  });

  it("reemplaza las localidades (borra y vuelve a crear) en una transacción", async () => {
    vi.mocked(prisma.zonaReparto.findFirst)
      .mockResolvedValueOnce({ Id: BigInt(3), EstaEliminado: false } as never) // la zona
      .mockResolvedValueOnce(null); // nombre libre
    vi.mocked(prisma.zonaReparto.findFirstOrThrow).mockResolvedValue(
      zonaDb({ Nombre: "Centro 2", DiasReparto: [1, 4] }) as never,
    );

    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ id: 3, nombre: "Centro 2", diasReparto: [1, 4] });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.zonaReparto.update).toHaveBeenCalledWith({
      where: { Id: BigInt(3) },
      data: { Nombre: "Centro 2", DiasReparto: [1, 4] },
    });
    expect(prisma.zonaRepartoLocalidad.deleteMany).toHaveBeenCalledWith({
      where: { ZonaId: BigInt(3), TenantId: BigInt(TENANT) },
    });
    expect(prisma.zonaRepartoLocalidad.createMany).toHaveBeenCalledWith({
      data: [
        { TenantId: BigInt(TENANT), ZonaId: BigInt(3), LocalidadId: BigInt(11) },
        { TenantId: BigInt(TENANT), ZonaId: BigInt(3), LocalidadId: BigInt(13) },
      ],
    });
    // Para decidir si una localidad está ocupada no cuenta la propia zona
    expect(whereDe(prisma.zonaRepartoLocalidad.findMany)).toMatchObject({
      TenantId: BigInt(TENANT),
      ZonaId: { not: BigInt(3) },
    });
  });

  it("409 'Quilmes ya está en la zona Sur' si la localidad es de otra zona", async () => {
    vi.mocked(prisma.zonaReparto.findFirst)
      .mockResolvedValueOnce({ Id: BigInt(3), EstaEliminado: false } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.zonaRepartoLocalidad.findMany).mockResolvedValue([
      { Localidad: { Descripcion: "Quilmes" }, Zona: { Nombre: "Sur" } },
    ] as never);

    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Quilmes ya está en la zona Sur");
    expect(prisma.zonaRepartoLocalidad.deleteMany).not.toHaveBeenCalled();
  });

  it("traduce el P2002 al guardar las localidades", async () => {
    vi.mocked(prisma.zonaReparto.findFirst)
      .mockResolvedValueOnce({ Id: BigInt(3), EstaEliminado: false } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.zonaRepartoLocalidad.findMany)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { Localidad: { Descripcion: "Bernal" }, Zona: { Nombre: "Sur" } },
      ] as never);
    vi.mocked(prisma.zonaRepartoLocalidad.createMany).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    const res = await PATCH(req(BASE, "PATCH", cuerpo));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Bernal ya está en la zona Sur");
  });
});

describe("DELETE /api/portal-proveedor/reparto/zonas", () => {
  const activa = { Id: BigInt(3), Nombre: "Centro", EstaEliminado: false };
  const desactivada = { ...activa, EstaEliminado: true };

  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await DELETE(req(`${BASE}?Id=3`, "DELETE"));
    expect(res.status).toBe(403);
  });

  it("400 sin Id", async () => {
    const res = await DELETE(req(BASE, "DELETE"));
    expect(res.status).toBe(400);
  });

  it("404 si la zona no es del comercio", async () => {
    const res = await DELETE(req(`${BASE}?Id=99`, "DELETE"));
    expect(res.status).toBe(404);
    expect(whereDe(prisma.zonaReparto.findFirst)).toEqual({
      Id: BigInt(99),
      TenantId: BigInt(TENANT),
    });
  });

  it("desactiva la zona y libera sus localidades", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(activa as never);
    vi.mocked(prisma.zonaReparto.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.zonaRepartoLocalidad.deleteMany).mockResolvedValue({ count: 4 });

    const res = await DELETE(req(`${BASE}?Id=3`, "DELETE"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ success: true, id: 3, estaEliminado: true, localidadesLiberadas: 4 });
    expect(prisma.zonaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: BigInt(3), TenantId: BigInt(TENANT), EstaEliminado: false },
      data: { EstaEliminado: true },
    });
    expect(prisma.zonaRepartoLocalidad.deleteMany).toHaveBeenCalledWith({
      where: { ZonaId: BigInt(3), TenantId: BigInt(TENANT) },
    });
  });

  it("reactiva la zona sin localidades y lo avisa", async () => {
    vi.mocked(prisma.zonaReparto.findFirst)
      .mockResolvedValueOnce(desactivada as never) // la zona
      .mockResolvedValueOnce(null); // nombre libre
    vi.mocked(prisma.zonaReparto.updateMany).mockResolvedValue({ count: 1 });

    const res = await DELETE(req(`${BASE}?Id=3`, "DELETE"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ success: true, id: 3, estaEliminado: false, sinLocalidades: true });
    expect(prisma.zonaReparto.updateMany).toHaveBeenCalledWith({
      where: { Id: BigInt(3), TenantId: BigInt(TENANT), EstaEliminado: true },
      data: { EstaEliminado: false },
    });
    expect(prisma.zonaRepartoLocalidad.deleteMany).not.toHaveBeenCalled();
  });

  it("409 al reactivar si ya hay otra zona activa con ese nombre", async () => {
    vi.mocked(prisma.zonaReparto.findFirst)
      .mockResolvedValueOnce(desactivada as never)
      .mockResolvedValueOnce({ Id: BigInt(8) } as never);
    const res = await DELETE(req(`${BASE}?Id=3`, "DELETE"));
    expect(res.status).toBe(409);
    expect(prisma.zonaReparto.updateMany).not.toHaveBeenCalled();
  });

  it("409 si otra operación cambió el estado de la zona entre medio", async () => {
    vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(activa as never);
    vi.mocked(prisma.zonaReparto.updateMany).mockResolvedValue({ count: 0 });
    const res = await DELETE(req(`${BASE}?Id=3`, "DELETE"));
    expect(res.status).toBe(409);
    expect(prisma.zonaRepartoLocalidad.deleteMany).not.toHaveBeenCalled();
  });

  describe("borrado permanente", () => {
    let consoleError: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => consoleError.mockRestore());

    it("400 si la zona todavía está activa", async () => {
      vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(activa as never);
      const res = await DELETE(req(`${BASE}?Id=3&permanente=true`, "DELETE"));
      expect(res.status).toBe(400);
      expect(prisma.zonaReparto.deleteMany).not.toHaveBeenCalled();
    });

    it("borra una zona desactivada, solo del comercio de la sesión", async () => {
      vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(desactivada as never);
      vi.mocked(prisma.zonaReparto.deleteMany).mockResolvedValue({ count: 1 });

      const res = await DELETE(req(`${BASE}?Id=3&permanente=true`, "DELETE"));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toEqual({ success: true, id: 3 });
      expect(prisma.zonaReparto.deleteMany).toHaveBeenCalledWith({
        where: { Id: BigInt(3), TenantId: BigInt(TENANT) },
      });
    });

    it("409 con un mensaje claro si hay pedidos que usan la zona", async () => {
      vi.mocked(prisma.zonaReparto.findFirst).mockResolvedValue(desactivada as never);
      vi.mocked(prisma.zonaReparto.deleteMany).mockRejectedValue(
        Object.assign(new Error("Foreign key constraint failed"), { code: "P2003" }),
      );

      const res = await DELETE(req(`${BASE}?Id=3&permanente=true`, "DELETE"));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.message).toBe(
        "No se puede eliminar definitivamente: hay pedidos que usan esta zona.",
      );
    });
  });
});
