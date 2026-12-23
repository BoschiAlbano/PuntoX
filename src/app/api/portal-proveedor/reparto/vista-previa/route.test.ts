/**
 * Tests de la vista previa de la fecha de entrega (SPEC-PROV-007, D9, R1, R2, R7).
 * Se mockean `getAuthContext` y Prisma; `handleError` y `calcularFechaEntrega()` son los reales.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import prisma from "@/DB/prisma";
import { PermisoError } from "@/lib/requirePermiso";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    localidad: { findFirst: vi.fn() },
    zonaReparto: { findMany: vi.fn() },
    perfilProveedor: { findUnique: vi.fn() },
    fechaSinReparto: { findMany: vi.fn() },
  },
}));

const BASE = "http://localhost:3000/api/portal-proveedor/reparto/vista-previa";
const TENANT = 7;
/** Jueves 10/12/2026, 11 h en Argentina (14 h UTC). */
const AHORA = new Date("2026-12-10T14:00:00.000Z");

function req(query = "") {
  return new NextRequest(`${BASE}${query}`);
}

/** Zona "Centro": martes y viernes, con Quilmes (11) y Bernal (12). */
const ZONA_CENTRO = {
  Id: BigInt(3),
  Nombre: "Centro",
  DiasReparto: [5, 2],
  Localidades: [{ LocalidadId: BigInt(11) }, { LocalidadId: BigInt(12) }],
};

/** Perfil con corte a las 18 h y 1 día de preparación. */
const PERFIL = {
  HorarioCorte: "18:00",
  DiasPreparacion: 1,
  DiasEntregaFueraZona: null,
  DepositoPedidos: { Nombre: "Casa Central" },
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
    permissions: ["reparto:get"],
  } as never);
  vi.mocked(prisma.localidad.findFirst).mockResolvedValue({
    Id: BigInt(11),
    Descripcion: "Quilmes",
  } as never);
  vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([ZONA_CENTRO] as never);
  vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(PERFIL as never);
  vi.mocked(prisma.fechaSinReparto.findMany).mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("GET /api/portal-proveedor/reparto/vista-previa", () => {
  it("403 sin permiso", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    const res = await GET(req("?localidadId=11"));
    expect(res.status).toBe(403);
  });

  it("pide reparto:get y tipo de comercio PROVEEDOR", async () => {
    await GET(req("?localidadId=11"));
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.REPARTO, tipoComercio: "PROVEEDOR" }),
    );
  });

  it("400 sin localidad cuando es reparto", async () => {
    const res = await GET(req());
    expect(res.status).toBe(400);
  });

  it("400 con un momento sin zona horaria o inválido", async () => {
    expect((await GET(req("?localidadId=11&momento=2026-12-10T19:00:00"))).status).toBe(400);
    expect((await GET(req("?localidadId=11&momento=ayer"))).status).toBe(400);
  });

  it("400 con una forma de entrega inválida", async () => {
    const res = await GET(req("?localidadId=11&formaEntrega=DRON"));
    expect(res.status).toBe(400);
  });

  it("400 si la localidad no existe en el catálogo", async () => {
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue(null);
    const res = await GET(req("?localidadId=999"));
    expect(res.status).toBe(400);
  });

  it("antes del corte: 'Si pedís antes de las 18 h, te llega el viernes 11/12' (D7)", async () => {
    // Jueves 10/12 a las 11 h: sin zona los martes y viernes, 1 día de preparación → viernes
    const res = await GET(req("?localidadId=11"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({
      fecha: "2026-12-11",
      tipo: "ZONA",
      zona: { id: 3, nombre: "Centro" },
      corte: "18:00",
      diasReparto: [2, 5],
      antesDelCorte: true,
      texto: "Si pedís antes de las 18 h, te llega el viernes 11/12",
      frase: "Un pedido de Quilmes que entra hoy a las 11 h llega el viernes 11/12",
      localidad: { id: 11, nombre: "Quilmes" },
      formaEntrega: "REPARTO",
    });
  });

  it("después del corte (19 h): llega el martes 15/12 (frase de D9)", async () => {
    // 19 h en Argentina = 22 h UTC
    const res = await GET(req("?localidadId=11&momento=2026-12-10T22:00:00.000Z"));
    const json = await res.json();
    expect(json.fecha).toBe("2026-12-15");
    expect(json.antesDelCorte).toBe(false);
    expect(json.texto).toBe("Te llega el martes 15/12");
    expect(json.frase).toBe("Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12");
  });

  it("el corte es estricto: a las 18:00 en punto ya es después", async () => {
    const res = await GET(req("?localidadId=11&momento=2026-12-10T18:00:00-03:00"));
    const json = await res.json();
    expect(json.fecha).toBe("2026-12-15");
  });

  it("un momento de otro día lo nombra en la frase", async () => {
    const res = await GET(req("?localidadId=11&momento=2026-12-14T10:30:00-03:00"));
    const json = await res.json();
    expect(json.frase).toBe(
      "Un pedido de Quilmes que entra el lunes 14/12 a las 10:30 h llega el martes 15/12",
    );
  });

  it("saltea las fechas sin reparto", async () => {
    vi.mocked(prisma.fechaSinReparto.findMany).mockResolvedValue([
      { Fecha: new Date("2026-12-11T00:00:00.000Z") },
    ] as never);
    const res = await GET(req("?localidadId=11"));
    const json = await res.json();
    expect(json.fecha).toBe("2026-12-15");
  });

  it("lee solo los datos del comercio de la sesión (R7)", async () => {
    await GET(req("?localidadId=11"));
    expect(prisma.zonaReparto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(TENANT), EstaEliminado: false } }),
    );
    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: BigInt(TENANT) } }),
    );
    expect(prisma.fechaSinReparto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: BigInt(TENANT), Fecha: { gte: new Date("2026-12-10T00:00:00.000Z") } },
      }),
    );
  });

  it("fuera de zona sin días estimados: consultá con el proveedor", async () => {
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({
      Id: BigInt(50),
      Descripcion: "Lanús",
    } as never);
    const res = await GET(req("?localidadId=50"));
    const json = await res.json();
    expect(json).toMatchObject({
      fecha: null,
      tipo: "SIN_FECHA",
      zona: null,
      texto: "Fuera de las zonas de reparto: consultá con el proveedor",
    });
    expect(json.frase).toContain("está fuera de tus zonas de reparto y no cargaste días fuera de zona");
  });

  it("fuera de zona con días estimados: fecha aproximada", async () => {
    vi.mocked(prisma.localidad.findFirst).mockResolvedValue({
      Id: BigInt(50),
      Descripcion: "Lanús",
    } as never);
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({
      ...PERFIL,
      DiasEntregaFueraZona: 5,
    } as never);
    const res = await GET(req("?localidadId=50"));
    const json = await res.json();
    // Antes del corte el día base es hoy (jueves 10/12) + 5 días
    expect(json).toMatchObject({ fecha: "2026-12-15", tipo: "FUERA_DE_ZONA", zona: null });
    expect(json.texto).toBe("Fuera de las zonas de reparto: fecha aproximada, martes 15/12");
    expect(json.frase).toBe(
      "Un pedido de Lanús que entra hoy a las 11 h llega aproximadamente el martes 15/12 (fuera de tus zonas de reparto)",
    );
  });

  it("sin zonas no hay fecha de reparto y avisa que cargue una (D13)", async () => {
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([]);
    const res = await GET(req("?localidadId=11"));
    const json = await res.json();
    expect(json).toMatchObject({ fecha: null, tipo: "SIN_ZONAS", texto: null });
    expect(json.frase).toBe("Cargá al menos una zona para que tus clientes vean la fecha");
  });

  it("retiro: base más preparación, con el nombre del depósito y sin pedir localidad", async () => {
    // Jueves 11 h, antes del corte: hoy + 1 día = viernes 11/12 (D11, no mira zonas)
    const res = await GET(req("?formaEntrega=RETIRO"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({
      fecha: "2026-12-11",
      tipo: "RETIRO",
      zona: null,
      localidad: null,
      formaEntrega: "RETIRO",
      texto: "Listo para retirar en Casa Central desde el viernes 11/12",
      frase: "Un pedido para retirar que entra hoy a las 11 h está listo para retirar desde el viernes 11/12",
    });
    expect(prisma.localidad.findFirst).not.toHaveBeenCalled();
  });

  it("retiro sin zonas igual tiene fecha (D11)", async () => {
    vi.mocked(prisma.zonaReparto.findMany).mockResolvedValue([]);
    const res = await GET(req("?formaEntrega=RETIRO"));
    const json = await res.json();
    expect(json.tipo).toBe("RETIRO");
    expect(json.fecha).toBe("2026-12-11");
  });

  it("sin perfil usa los valores por defecto (sin corte, 1 día de preparación)", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(null);
    const res = await GET(req("?localidadId=11"));
    const json = await res.json();
    // Sin corte: base hoy (jueves) + 1 día → viernes, que reparte
    expect(json).toMatchObject({ fecha: "2026-12-11", corte: null, texto: "Te llega el viernes 11/12" });
  });
});
