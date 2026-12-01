import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import {
  assertDescripcionNoRepetida,
  assertEdicionNoRepetida,
} from "./descripcionRepetida";

vi.mock("@/DB/prisma", () => {
  const modelo = () => ({ findMany: vi.fn(), findUnique: vi.fn() });
  return {
    default: { marca: modelo(), rubro: modelo(), unidadMedida: modelo() },
  };
});

const conflicto = (promesa: Promise<unknown>) =>
  promesa.then(
    () => {
      throw new Error("no falló");
    },
    (e) => ({ status: e.statusCode ?? e.status, message: e.message }),
  );

describe("assertDescripcionNoRepetida", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rubro: rechaza el mismo nombre activo sin distinguir mayúsculas, acentos ni espacios", async () => {
    vi.mocked(prisma.rubro.findMany).mockResolvedValue([
      { Descripcion: "Almacén", EstaEliminado: false },
    ] as any);
    const r = await conflicto(
      assertDescripcionNoRepetida("rubro", 1n, "  ALMACEN  "),
    );
    expect(r).toEqual({ status: 409, message: 'Ya existe el rubro "Almacén"' });
  });

  it("unidad: si la que coincide está desactivada, sugiere reactivarla", async () => {
    vi.mocked(prisma.unidadMedida.findMany).mockResolvedValue([
      { Descripcion: "Kilo", EstaEliminado: true },
    ] as any);
    const r = await conflicto(
      assertDescripcionNoRepetida("unidadMedida", 1n, "kilo", {
        avisarInactivas: true,
      }),
    );
    expect(r.message).toBe(
      'La unidad "Kilo" está desactivada: reactivala desde "Mostrar inactivos".',
    );
  });

  it("rubro desactivado: el aviso concuerda en género", async () => {
    vi.mocked(prisma.rubro.findMany).mockResolvedValue([
      { Descripcion: "Bebidas", EstaEliminado: true },
    ] as any);
    const r = await conflicto(
      assertDescripcionNoRepetida("rubro", 1n, "bebidas", {
        avisarInactivas: true,
      }),
    );
    expect(r.message).toContain("está desactivado: reactivalo");
  });

  it("sin avisarInactivas solo busca activos y excluye el propio registro", async () => {
    vi.mocked(prisma.marca.findMany).mockResolvedValue([]);
    await assertDescripcionNoRepetida("marca", 7n, "Arcor", { excluirId: 3n });
    expect(prisma.marca.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { TenantId: 7n, EstaEliminado: false, Id: { not: 3n } },
      }),
    );
  });

  it("nombres distintos pasan", async () => {
    vi.mocked(prisma.rubro.findMany).mockResolvedValue([
      { Descripcion: "Bebidas", EstaEliminado: false },
    ] as any);
    await expect(
      assertDescripcionNoRepetida("rubro", 1n, "Bebidas sin alcohol"),
    ).resolves.toBeUndefined();
  });
});

describe("assertEdicionNoRepetida", () => {
  beforeEach(() => vi.clearAllMocks());

  it("404 si el registro no existe", async () => {
    vi.mocked(prisma.unidadMedida.findUnique).mockResolvedValue(null);
    const r = await conflicto(
      assertEdicionNoRepetida("unidadMedida", 1n, 9n, { Descripcion: "X" }),
    );
    expect(r).toEqual({ status: 404, message: "La unidad no existe" });
  });

  it("renombrar a uno activo existente falla", async () => {
    vi.mocked(prisma.rubro.findUnique).mockResolvedValue({
      Descripcion: "Bebidas",
      EstaEliminado: false,
    } as any);
    vi.mocked(prisma.rubro.findMany).mockResolvedValue([
      { Descripcion: "Almacén", EstaEliminado: false },
    ] as any);
    const r = await conflicto(
      assertEdicionNoRepetida("rubro", 1n, 2n, { Descripcion: "almacen" }),
    );
    expect(r.status).toBe(409);
  });

  it("reactivar falla si otro activo ya tiene el nombre", async () => {
    vi.mocked(prisma.rubro.findUnique).mockResolvedValue({
      Descripcion: "Bebidas",
      EstaEliminado: true,
    } as any);
    vi.mocked(prisma.rubro.findMany).mockResolvedValue([
      { Descripcion: "BEBIDAS", EstaEliminado: false },
    ] as any);
    const r = await conflicto(
      assertEdicionNoRepetida("rubro", 1n, 2n, { EstaEliminado: false }),
    );
    expect(r.status).toBe(409);
  });

  it("desactivar o cambiar solo mayúsculas no busca repetidos", async () => {
    vi.mocked(prisma.rubro.findUnique).mockResolvedValue({
      Descripcion: "bebidas",
      EstaEliminado: false,
    } as any);
    await assertEdicionNoRepetida("rubro", 1n, 2n, { Descripcion: "Bebidas" });
    await assertEdicionNoRepetida("rubro", 1n, 2n, { EstaEliminado: true });
    expect(prisma.rubro.findMany).not.toHaveBeenCalled();
  });
});
