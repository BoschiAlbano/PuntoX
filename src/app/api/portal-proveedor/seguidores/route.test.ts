/** Seguidores del proveedor (SPEC-PROV-012 T07). Mocks: sesión, prisma y avisos; handleError real. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS, SET_PERMISSIONS } from "@/lib/constants/permissions";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { GET, POST } from "./route";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/lib/notificaciones/notificar", () => ({ notificarAdministradores: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    seguimientoProveedor: { count: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    tenant: { findUnique: vi.fn() },
    vinculoComercial: { findMany: vi.fn(), findUnique: vi.fn() },
  },
}));

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const URL_BASE = "http://localhost/api/portal-proveedor/seguidores";
const get = (qs = "") => GET(new NextRequest(`${URL_BASE}${qs}`));
const post = (body: unknown) =>
  POST(new NextRequest(URL_BASE, { method: "POST", body: JSON.stringify(body) }));

const fila = (id: bigint, tienda: bigint, fantasia: string | null) => ({
  Id: id,
  TiendaTenantId: tienda,
  FechaSeguimiento: new Date("2026-12-01T12:00:00Z"),
  FechaSugerenciaCliente: null,
  TiendaTenant: {
    Nombre: "comercio",
    Configuraciones: [
      { NombreFantasia: fantasia, RazonSocial: "Pepe SRL", Localidad: { Descripcion: "Rosario" } },
    ],
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 7 } as never);
  vi.mocked(notificarAdministradores).mockResolvedValue({ creadas: 1, omitidas: 0, fallidas: 0 });
  db.tenant.findUnique.mockResolvedValue({
    Nombre: "norte",
    Tipo: "PROVEEDOR",
    EstaActivo: true,
    EstaEliminado: false,
    FechaVencimiento: null,
    PerfilProveedor: { EstadoVerificacion: "VERIFICADO", MostrarEnDirectorio: true },
    Configuraciones: [{ NombreFantasia: null, RazonSocial: "Norte SA" }],
  });
  db.seguimientoProveedor.count.mockResolvedValueOnce(12).mockResolvedValueOnce(5).mockResolvedValueOnce(2);
  db.seguimientoProveedor.findMany.mockResolvedValue([fila(11n, 40n, "Don Pepe"), fila(12n, 41n, " ")]);
  db.vinculoComercial.findMany.mockResolvedValue([{ TiendaTenantId: 41n, Estado: "APROBADO" }]);
});

describe("GET", () => {
  it("devuelve solo las claves permitidas", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["data", "pagination", "resumen"]);
    for (const item of body.data) {
      expect(Object.keys(item).sort()).toEqual([
        "esCliente",
        "fechaSeguimiento",
        "id",
        "invitadoEl",
        "localidad",
        "nombre",
        "puedeInvitar",
      ]);
    }
    expect(body.data[0]).toMatchObject({
      id: 11,
      nombre: "Don Pepe",
      localidad: "Rosario",
      esCliente: false,
      invitadoEl: null,
      puedeInvitar: true,
    });
    expect(body.data[1]).toMatchObject({ nombre: "Pepe SRL", esCliente: true, puedeInvitar: false });
    expect(body.resumen).toEqual({ total: 12, clientes: 5 });
    expect(body.pagination.total).toBe(12);
  });

  it("no lee de la base datos de contacto ni el CUIT", async () => {
    await get();
    const { select } = db.seguimientoProveedor.findMany.mock.calls[0][0];
    expect(Object.keys(select.TiendaTenant.select.Configuraciones.select).sort()).toEqual([
      "Localidad",
      "NombreFantasia",
      "RazonSocial",
    ]);
  });

  it("pagina y busca en la base, con el proveedor de la sesión y sin N+1", async () => {
    const res = await get("?q=pepe&page=2&limit=10");
    const body = await res.json();
    expect(body.pagination).toMatchObject({ page: 2, limit: 10, total: 2 });
    expect(body.resumen.total).toBe(12);
    const args = db.seguimientoProveedor.findMany.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 10, take: 10, where: { ProveedorTenantId: 7n } });
    expect(args.where.TiendaTenant.is.Configuraciones.some.OR).toEqual([
      { NombreFantasia: { contains: "pepe", mode: "insensitive" } },
      { RazonSocial: { contains: "pepe", mode: "insensitive" } },
    ]);
    expect(db.vinculoComercial.findMany).toHaveBeenCalledTimes(1);
    expect(db.tenant.findUnique).toHaveBeenCalledTimes(1);
  });

  it("pide comunicados:get y comercio proveedor", async () => {
    await get();
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: GET_PERMISSIONS.COMUNICADOS, tipoComercio: "PROVEEDOR" }),
    );
  });
});

describe("POST", () => {
  it("invita y pide comunicados:set", async () => {
    db.seguimientoProveedor.findFirst.mockResolvedValue({ TiendaTenantId: 40n, FechaSugerenciaCliente: null });
    db.vinculoComercial.findUnique.mockResolvedValue(null);
    db.seguimientoProveedor.updateMany.mockResolvedValue({ count: 1 });
    const res = await post({ seguimientoId: 11 });
    expect(res.status).toBe(200);
    expect(Object.keys(await res.json())).toEqual(["invitadoEl"]);
    expect(getAuthContext).toHaveBeenCalledWith(
      expect.objectContaining({ permission: SET_PERMISSIONS.COMUNICADOS, tipoComercio: "PROVEEDOR" }),
    );
    expect(notificarAdministradores).toHaveBeenCalledWith(
      40n,
      expect.objectContaining({ mensaje: "Norte SA te invita a ser su cliente: pedí ser cliente" }),
    );
  });

  it("404 si el seguimiento es de otro proveedor", async () => {
    db.seguimientoProveedor.findFirst.mockResolvedValue(null);
    expect((await post({ seguimientoId: 99 })).status).toBe(404);
  });

  it("409 si ya es cliente", async () => {
    db.seguimientoProveedor.findFirst.mockResolvedValue({ TiendaTenantId: 40n, FechaSugerenciaCliente: null });
    db.vinculoComercial.findUnique.mockResolvedValue({ Estado: "APROBADO" });
    expect((await post({ seguimientoId: 11 })).status).toBe(409);
    expect(notificarAdministradores).not.toHaveBeenCalled();
  });

  it.each([{}, { seguimientoId: "abc" }, { seguimientoId: 0 }, { seguimientoId: 11, tenantId: 8 }])(
    "400 con %j",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(db.seguimientoProveedor.findFirst).not.toHaveBeenCalled();
    },
  );
});
