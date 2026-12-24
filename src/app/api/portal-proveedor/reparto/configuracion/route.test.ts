/**
 * Tests de la configuración de reparto (SPEC-PROV-007, D2, D13, R7, §5.2).
 * Se mockean `getAuthContext` y Prisma; `handleError` es el real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    $transaction: vi.fn(),
    perfilProveedor: { findUnique: vi.fn(), update: vi.fn() },
    fechaSinReparto: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    zonaReparto: { count: vi.fn() },
  },
}));

const URL_CONFIG = "http://localhost:3000/api/portal-proveedor/reparto/configuracion";
const TENANT = 7;
/** Jueves 10/12/2026, 11 h en Argentina (14 h UTC). */
const AHORA = new Date("2026-12-10T14:00:00.000Z");
/** Hoy en hora Argentina, como la columna @db.Date (medianoche UTC). */
const HOY_DB = new Date("2026-12-10T00:00:00.000Z");

function req(method = "GET", body?: unknown) {
  return new NextRequest(URL_CONFIG, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const cuerpo = {
  horarioCorte: "18:00",
  diasPreparacion: 2,
  diasEntregaFueraZona: 5,
  fechasSinReparto: [
    { fecha: "2026-12-25", motivo: "Navidad" },
    { fecha: "2026-12-31" },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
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
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.fechaSinReparto.findMany).mockResolvedValue([]);
  vi.mocked(prisma.zonaReparto.count).mockResolvedValue(0);
});

afterEach(() => vi.useRealTimers());

describe("GET /api/portal-proveedor/reparto/configuracion", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(req());
    expect(res.status).toBe(403);
  });

  it("pide reparto:get y tipo de comercio PROVEEDOR", async () => {
    await GET(req());
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.REPARTO, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("sin perfil devuelve los valores por defecto", async () => {
    const res = await GET(req());
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual({
      horarioCorte: null,
      diasPreparacion: 1,
      diasEntregaFueraZona: null,
      fechasSinReparto: [],
      hayZonas: false,
      tienePerfil: false,
    });
  });

  it("devuelve la configuración, las fechas de hoy en adelante y si hay zonas", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      HorarioCorte: "18:00",
      DiasPreparacion: 2,
      DiasEntregaFueraZona: 5,
    } as never);
    vi.mocked(prisma.fechaSinReparto.findMany).mockResolvedValue([
      { Fecha: new Date("2026-12-25T00:00:00.000Z"), Motivo: "Navidad" },
      { Fecha: new Date("2026-12-31T00:00:00.000Z"), Motivo: null },
    ] as never);
    vi.mocked(prisma.zonaReparto.count).mockResolvedValue(2);

    const res = await GET(req());
    const json = await res.json();

    expect(json).toEqual({
      horarioCorte: "18:00",
      diasPreparacion: 2,
      diasEntregaFueraZona: 5,
      fechasSinReparto: [
        { fecha: "2026-12-25", motivo: "Navidad" },
        { fecha: "2026-12-31", motivo: null },
      ],
      hayZonas: true,
      tienePerfil: true,
    });
    // Multi-tenant y "hoy" en hora Argentina; solo zonas activas
    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(TENANT) } }),
    );
    expect(prisma.fechaSinReparto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: BigInt(TENANT), Fecha: { gte: HOY_DB } },
        orderBy: { Fecha: "asc" },
      }),
    );
    expect(prisma.zonaReparto.count).toHaveBeenCalledWith({
      where: { TenantId: BigInt(TENANT), EstaEliminado: false },
    });
  });

  it("'hoy' es el día argentino aunque en UTC ya sea el siguiente", async () => {
    // 23 h del jueves en Argentina = 02 h del viernes en UTC
    vi.setSystemTime(new Date("2026-12-11T02:00:00.000Z"));
    await GET(req());
    expect(prisma.fechaSinReparto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: BigInt(TENANT), Fecha: { gte: HOY_DB } },
      }),
    );
  });
});

describe("PUT /api/portal-proveedor/reparto/configuracion", () => {
  beforeEach(() => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      TenantId: BigInt(TENANT),
      HorarioCorte: "18:00",
      DiasPreparacion: 2,
      DiasEntregaFueraZona: 5,
    } as never);
  });

  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await PUT(req("PUT", cuerpo));
    expect(res.status).toBe(403);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("pide reparto:set y tipo de comercio PROVEEDOR", async () => {
    await PUT(req("PUT", cuerpo));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.REPARTO, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("409 'Completá primero tu perfil comercial' si no hay perfil", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    const res = await PUT(req("PUT", cuerpo));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.message).toBe("Completá primero tu perfil comercial");
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
    expect(prisma.fechaSinReparto.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["corte con formato inválido", { ...cuerpo, horarioCorte: "25:00" }],
    ["corte sin dos dígitos", { ...cuerpo, horarioCorte: "9:00" }],
    ["preparación negativa", { ...cuerpo, diasPreparacion: -1 }],
    ["preparación mayor a 30", { ...cuerpo, diasPreparacion: 31 }],
    ["preparación decimal", { ...cuerpo, diasPreparacion: 1.5 }],
    ["fuera de zona negativo", { ...cuerpo, diasEntregaFueraZona: -1 }],
    ["fuera de zona mayor a 60", { ...cuerpo, diasEntregaFueraZona: 61 }],
    ["fecha con formato inválido", { ...cuerpo, fechasSinReparto: [{ fecha: "25/12/2026" }] }],
    ["fecha inexistente", { ...cuerpo, fechasSinReparto: [{ fecha: "2026-02-30" }] }],
    [
      "motivo de más de 100 caracteres",
      { ...cuerpo, fechasSinReparto: [{ fecha: "2026-12-25", motivo: "x".repeat(101) }] },
    ],
    ["un tenantId en el body", { ...cuerpo, TenantId: 99 }],
    ["sin la lista de fechas", { horarioCorte: "18:00", diasPreparacion: 1 }],
  ])("400 con body inválido: %s", async (_caso, body) => {
    const res = await PUT(req("PUT", body));
    expect(res.status).toBe(400);
    expect(prisma.perfilProveedor.update).not.toHaveBeenCalled();
  });

  it("400 con fechas sin reparto repetidas", async () => {
    const res = await PUT(
      req("PUT", {
        ...cuerpo,
        fechasSinReparto: [{ fecha: "2026-12-25" }, { fecha: "2026-12-25", motivo: "Otra" }],
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(JSON.stringify(json)).toContain("2026-12-25");
    expect(prisma.fechaSinReparto.deleteMany).not.toHaveBeenCalled();
  });

  it("guarda el perfil y reemplaza solo las fechas de hoy en adelante", async () => {
    vi.mocked(prisma.fechaSinReparto.findMany).mockResolvedValue([
      { Fecha: new Date("2026-12-25T00:00:00.000Z"), Motivo: "Navidad" },
    ] as never);

    const res = await PUT(req("PUT", cuerpo));

    expect(res.status).toBe(200);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith({
      where: { TenantId: BigInt(TENANT) },
      data: { HorarioCorte: "18:00", DiasPreparacion: 2, DiasEntregaFueraZona: 5 },
    });
    // No borra las pasadas: solo de hoy (AR) en adelante, del comercio de la sesión
    expect(prisma.fechaSinReparto.deleteMany).toHaveBeenCalledWith({
      where: { TenantId: BigInt(TENANT), Fecha: { gte: HOY_DB } },
    });
    // @db.Date: medianoche UTC; el motivo vacío queda null
    expect(prisma.fechaSinReparto.createMany).toHaveBeenCalledWith({
      data: [
        { TenantId: BigInt(TENANT), Fecha: new Date("2026-12-25T00:00:00.000Z"), Motivo: "Navidad" },
        { TenantId: BigInt(TENANT), Fecha: new Date("2026-12-31T00:00:00.000Z"), Motivo: null },
      ],
    });
    const json = await res.json();
    expect(json.fechasSinReparto).toEqual([{ fecha: "2026-12-25", motivo: "Navidad" }]);
  });

  it("ignora las fechas que vienen en el pasado", async () => {
    await PUT(
      req("PUT", {
        ...cuerpo,
        fechasSinReparto: [{ fecha: "2026-12-09", motivo: "Ayer" }, { fecha: "2026-12-10" }],
      }),
    );
    expect(prisma.fechaSinReparto.createMany).toHaveBeenCalledWith({
      data: [{ TenantId: BigInt(TENANT), Fecha: HOY_DB, Motivo: null }],
    });
  });

  it("sin corte ni días fuera de zona guarda null; con lista vacía solo borra las futuras", async () => {
    await PUT(
      req("PUT", {
        horarioCorte: "",
        diasPreparacion: 0,
        diasEntregaFueraZona: null,
        fechasSinReparto: [],
      }),
    );
    expect(prisma.perfilProveedor.update).toHaveBeenCalledWith({
      where: { TenantId: BigInt(TENANT) },
      data: { HorarioCorte: null, DiasPreparacion: 0, DiasEntregaFueraZona: null },
    });
    expect(prisma.fechaSinReparto.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.fechaSinReparto.createMany).not.toHaveBeenCalled();
  });

  it("409 si dos guardados a la vez chocan en el índice de fechas", async () => {
    vi.mocked(prisma.fechaSinReparto.createMany).mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );
    const res = await PUT(req("PUT", cuerpo));
    expect(res.status).toBe(409);
  });
});
