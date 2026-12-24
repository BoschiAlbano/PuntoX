import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { PermisoError } from "@/lib/requirePermiso";
import * as plataformas from "./route";
import * as tarjetas from "../tarjetas/route";

const modelo = () => ({
  count: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
});
vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({ default: { plataformaPago: {}, tarjeta: {} } }));

const db = prisma as unknown as Record<string, ReturnType<typeof modelo>>;

/** Los dos catálogos siguen las mismas reglas; cambia el campo del nombre. */
describe.each([
  ["plataformas-pago", plataformas, "plataformaPago", "Nombre"],
  ["tarjetas", tarjetas, "tarjeta", "Descripcion"],
] as const)("/api/%s", (ruta, api, nombreModelo, campo) => {
  const req = (method: string, body?: unknown, query = "") =>
    new NextRequest(`http://localhost/api/${ruta}${query}`, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const fila = (extra = {}) => ({ Id: BigInt(7), [campo]: "Payway", EstaEliminado: false, ...extra });
  let m: ReturnType<typeof modelo>;

  beforeEach(() => {
    vi.clearAllMocks();
    m = modelo();
    db[nombreModelo] = m;
    vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1, usuarioId: 1 } as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("sin permiso da 403 y no toca la base", async () => {
    vi.mocked(getAuthContext).mockRejectedValue(new PermisoError("Permiso denegado", 403));
    for (const r of [api.GET(req("GET")), api.POST(req("POST", {})), api.PATCH(req("PATCH", {})), api.DELETE(req("DELETE"))]) {
      expect((await r).status).toBe(403);
    }
    expect(m.create).not.toHaveBeenCalled();
  });

  it("lista solo lo del comercio, paginado", async () => {
    m.count.mockResolvedValue(1);
    m.findMany.mockResolvedValue([fila()]);
    const res = await api.GET(req("GET", undefined, "?incluirInactivos=true"));
    const json = await res.json();
    expect(json.data[0].Id).toBe(7);
    expect(json.pagination.total).toBe(1);
    expect(m.findMany.mock.calls[0][0].where).toEqual({ TenantId: BigInt(1) });
  });

  it("crea con el comercio de la sesión y rechaza repetidos, vacíos y campos de más", async () => {
    m.findFirst.mockResolvedValue(null);
    m.create.mockResolvedValue(fila());
    expect((await api.POST(req("POST", { [campo]: " Payway " }))).status).toBe(201);
    expect(m.create.mock.calls[0][0].data).toMatchObject({ TenantId: BigInt(1), [campo]: "Payway" });

    expect((await api.POST(req("POST", { [campo]: "  " }))).status).toBe(400);
    expect((await api.POST(req("POST", { [campo]: "X", TenantId: 2 }))).status).toBe(400);
    expect((await api.POST(req("POST", { [campo]: "4111 1111 1111 1111" }))).status).toBe(400);
    m.findFirst.mockResolvedValue({ Id: BigInt(9) });
    expect((await api.POST(req("POST", { [campo]: "payway" }))).status).toBe(409);
    expect(m.create).toHaveBeenCalledTimes(1);
  });

  it("no edita ni borra lo de otro comercio", async () => {
    m.findFirst.mockResolvedValue(null);
    expect((await api.PATCH(req("PATCH", { Id: 7, [campo]: "Otra" }))).status).toBe(404);
    expect((await api.DELETE(req("DELETE", undefined, "?Id=7"))).status).toBe(404);
    expect(m.findFirst.mock.calls[0][0].where).toEqual({ Id: BigInt(7), TenantId: BigInt(1) });
    expect(m.update).not.toHaveBeenCalled();
  });

  it("DELETE desactiva y reactiva; reactivar no repite un nombre activo", async () => {
    m.findFirst.mockResolvedValueOnce(fila());
    expect((await api.DELETE(req("DELETE", undefined, "?Id=7"))).status).toBe(200);
    expect(m.update.mock.calls[0][0].data).toEqual({ EstaEliminado: true });
    m.findFirst.mockResolvedValueOnce(fila({ EstaEliminado: true })).mockResolvedValueOnce({ Id: BigInt(9) });
    expect((await api.DELETE(req("DELETE", undefined, "?Id=7"))).status).toBe(409);
  });

  it("borrar: primero desactivar, y con pagos da 409", async () => {
    m.findFirst.mockResolvedValueOnce(fila());
    expect((await api.DELETE(req("DELETE", undefined, "?Id=7&permanente=true"))).status).toBe(400);
    m.findFirst.mockResolvedValueOnce(fila({ EstaEliminado: true }));
    m.delete.mockRejectedValue(new Error("FK"));
    expect((await api.DELETE(req("DELETE", undefined, "?Id=7&permanente=true"))).status).toBe(409);
    expect((await api.DELETE(req("DELETE", undefined, "?Id=abc"))).status).toBe(400);
  });
});
