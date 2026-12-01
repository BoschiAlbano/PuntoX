import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import { sucursalDeAnaliticas } from "./filtroSucursal";

vi.mock("@/DB/prisma", () => ({
  default: {
    sucursal: { findFirst: vi.fn() },
    usuarioSucursal: { findFirst: vi.fn() },
  },
}));

const pedido = (q = "") =>
  new NextRequest(`http://localhost:3000/api/analiticas/kpis${q}`);
const admin = { tenantId: 1, usuarioId: 2, isAdministrador: true, isSuperAdmin: false };
const empleado = { ...admin, isAdministrador: false };

describe("sucursalDeAnaliticas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValue({ Id: 5n } as any);
  });

  it("sin parámetro o con 'todas' analiza todo el comercio", async () => {
    expect(await sucursalDeAnaliticas(pedido(), admin)).toBeUndefined();
    expect(await sucursalDeAnaliticas(pedido("?sucursal=todas"), admin)).toBeUndefined();
    expect(prisma.sucursal.findFirst).not.toHaveBeenCalled();
  });

  it("un administrador puede elegir cualquier sucursal del comercio", async () => {
    expect(await sucursalDeAnaliticas(pedido("?sucursal=5"), admin)).toBe(5n);
    expect(prisma.sucursal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { Id: 5n, TenantId: 1n, EstaEliminado: false },
      }),
    );
    expect(prisma.usuarioSucursal.findFirst).not.toHaveBeenCalled();
  });

  it("un empleado solo las sucursales que tiene asignadas", async () => {
    vi.mocked(prisma.usuarioSucursal.findFirst).mockResolvedValueOnce(null);
    await expect(
      sucursalDeAnaliticas(pedido("?sucursal=5"), empleado),
    ).rejects.toMatchObject({ statusCode: 403 });
    vi.mocked(prisma.usuarioSucursal.findFirst).mockResolvedValueOnce({ SucursalId: 5n } as any);
    expect(await sucursalDeAnaliticas(pedido("?sucursal=5"), empleado)).toBe(5n);
  });

  it("rechaza sucursales de otro comercio o inválidas", async () => {
    vi.mocked(prisma.sucursal.findFirst).mockResolvedValueOnce(null);
    await expect(
      sucursalDeAnaliticas(pedido("?sucursal=9"), admin),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      sucursalDeAnaliticas(pedido("?sucursal=abc"), admin),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
