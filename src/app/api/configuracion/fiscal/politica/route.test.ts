/** Política de autorización en ARCA: lectura y guardado (SPEC-FISC-005 T3). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "./route";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";

vi.mock("@/lib/auth/getAuthUser", () => ({ getAuthContext: vi.fn() }));
vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    sucursal: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
const db = prisma as any;
const url = "http://localhost/api/configuracion/fiscal/politica";
const put = (body: unknown) => PUT(new NextRequest(url, { method: "PUT", body: JSON.stringify(body) }));
const DELEGADA = { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: true };
const DESPUES = { modalidad: "DELEGADA_CONTROLADA", solicitarAlConfirmar: false };
let tx: any;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthContext).mockResolvedValue({ tenantId: 1 } as never);
  db.configuracion.findFirst.mockResolvedValue({ PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: true });
  db.sucursal.findMany.mockResolvedValue([
    { Id: 5n, Nombre: "Norte", PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: false },
    { Id: 6n, Nombre: "Sur", PoliticaAutorizacion: null, SolicitarArcaAlConfirmar: null },
  ]);
  tx = {
    configuracion: { findFirst: vi.fn().mockResolvedValue({ Id: 40n }), update: vi.fn() },
    sucursal: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  db.$transaction.mockImplementation(async (fn: any) => fn(tx));
});

it("GET: comercio, Norte con la propia y Sur heredada", async () => {
  const { politica } = await (await GET(new NextRequest(url))).json();
  expect(politica).toEqual({
    comercio: DELEGADA,
    sucursales: [
      { sucursalId: 5, nombre: "Norte", propia: DESPUES },
      { sucursalId: 6, nombre: "Sur", propia: null },
    ],
  });
  expect(db.sucursal.findMany.mock.calls[0][0].where.TenantId).toBe(1n);
});

it("GET sin configuración: automática", async () => {
  db.configuracion.findFirst.mockResolvedValue(null);
  const { politica } = await (await GET(new NextRequest(url))).json();
  expect(politica.comercio).toEqual({ modalidad: "AUTOMATICA", solicitarAlConfirmar: true });
});

describe("PUT", () => {
  it("guarda el comercio y cada sucursal; volver a heredar limpia lo propio", async () => {
    const res = await put({
      comercio: DELEGADA,
      sucursales: [{ sucursalId: 5, propia: DESPUES }, { sucursalId: 6, propia: null }],
    });
    expect(res.status).toBe(200);
    expect(tx.configuracion.update.mock.calls[0][0]).toMatchObject({
      where: { Id: 40n, TenantId: 1n },
      data: { PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: true },
    });
    expect(tx.sucursal.updateMany.mock.calls.map((c: any) => [c[0].where, c[0].data])).toEqual([
      [{ Id: 5n, TenantId: 1n, EstaEliminado: false }, { PoliticaAutorizacion: "DELEGADA_CONTROLADA", SolicitarArcaAlConfirmar: false }],
      [{ Id: 6n, TenantId: 1n, EstaEliminado: false }, { PoliticaAutorizacion: null, SolicitarArcaAlConfirmar: null }],
    ]);
  });

  it("una sucursal de otro comercio corta la transacción con 400", async () => {
    tx.sucursal.updateMany.mockResolvedValue({ count: 0 });
    expect((await put({ comercio: DELEGADA, sucursales: [{ sucursalId: 99, propia: null }] })).status).toBe(400);
    await expect(db.$transaction.mock.results[0].value).rejects.toThrow(/Sucursal inválida/);
  });

  it("404 si el comercio no tiene configuración", async () => {
    tx.configuracion.findFirst.mockResolvedValue(null);
    expect((await put({ comercio: DELEGADA, sucursales: [] })).status).toBe(404);
  });

  it.each([
    ["modalidad desconocida", { comercio: { modalidad: "OTRA", solicitarAlConfirmar: true }, sucursales: [] }],
    ["sin preferencia", { comercio: { modalidad: "AUTOMATICA" }, sucursales: [] }],
    ["sucursal repetida", { comercio: DELEGADA, sucursales: [{ sucursalId: 5, propia: null }, { sucursalId: 5, propia: DESPUES }] }],
  ])("%s: 400 sin escribir", async (_n, body) => {
    expect((await put(body)).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
