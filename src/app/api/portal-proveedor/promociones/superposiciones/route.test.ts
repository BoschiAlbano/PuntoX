import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import { POST } from "./route";

/* eslint-disable @typescript-eslint/no-explicit-any */

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    promocionProveedor: { findMany: vi.fn() },
    articulo: { count: vi.fn() },
    localidad: { count: vi.fn() },
    zonaReparto: { count: vi.fn() },
    listaPrecio: { count: vi.fn() },
  },
}));

const db = prisma as any;
const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const DATOS = {
  articuloIds: [1, 2],
  fechaDesde: "2026-12-28",
  fechaHasta: "2027-01-03",
  audiencia: "ZONAS",
  audienciaRefIds: [30],
};
const pedir = (o: object = {}) =>
  POST(
    new NextRequest("http://localhost/api/portal-proveedor/promociones/superposiciones", {
      method: "POST",
      body: JSON.stringify({ ...DATOS, ...o }),
    }),
  );
const where = () => db.promocionProveedor.findMany.mock.calls[0][0].where;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T01:00:00Z")); // 26/12 en Argentina
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as any);
  db.articulo.count.mockResolvedValue(2);
  db.zonaReparto.count.mockResolvedValue(1);
  db.promocionProveedor.findMany.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

describe("POST superposiciones", () => {
  it("alcanza con el permiso de lectura, y 403 sin él", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("No", 403));
    expect((await pedir()).status).toBe(403);
    expect(vi.mocked(getAuthContext).mock.calls[0][0]).toMatchObject({
      permission: "comunicados:get",
      tipoComercio: "PROVEEDOR",
    });
  });

  it("devuelve una fila por artículo compartido", async () => {
    db.promocionProveedor.findMany.mockResolvedValue([
      {
        Id: 5n,
        Nombre: "Semana del mate",
        FechaDesde: dia("2026-12-20"),
        FechaHasta: dia("2026-12-30"),
        Articulos: [{ ArticuloId: 1n, Articulo: { Descripcion: "Yerba 1 kg" } }],
      },
    ]);
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      superposiciones: [
        {
          articuloId: 1,
          articulo: "Yerba 1 kg",
          promocionId: 5,
          nombre: "Semana del mate",
          fechaDesde: "2026-12-20",
          fechaHasta: "2026-12-30",
        },
      ],
    });
  });

  it("misma audiencia solo con refs en común; las demás audiencias siempre", async () => {
    await pedir({ excluirId: 5 });
    expect(where()).toEqual({
      TenantId: 7n,
      EstaEliminado: false,
      Id: { not: 5n },
      FechaDesde: { lte: dia("2027-01-03") },
      FechaHasta: { gte: dia("2026-12-28") },
      Articulos: { some: { ArticuloId: { in: [1n, 2n] } } },
      OR: [{ Audiencia: { not: "ZONAS" } }, { AudienciaRefIds: { hasSome: [30n] } }],
    });
  });

  it("para todos los clientes no filtra por audiencia", async () => {
    await pedir({ audiencia: "CLIENTES", audienciaRefIds: [] });
    expect(where()).not.toHaveProperty("OR");
    expect(where()).not.toHaveProperty("Id");
  });

  it("no trae las terminadas aunque la que se edita haya empezado antes", async () => {
    await pedir({ fechaDesde: "2026-12-01" });
    expect(where().FechaHasta).toEqual({ gte: dia("2026-12-26") });
  });

  it("400 con un artículo o una zona ajenos, o con fechas al revés", async () => {
    db.articulo.count.mockResolvedValueOnce(1);
    expect((await pedir()).status).toBe(400);
    db.zonaReparto.count.mockResolvedValueOnce(0);
    expect((await pedir()).status).toBe(400);
    expect((await pedir({ fechaHasta: "2026-12-27" })).status).toBe(400);
    expect(db.promocionProveedor.findMany).not.toHaveBeenCalled();
  });
});
