import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { assertCodigosLibres } from "./codigos";

vi.mock("@/DB/prisma", () => ({
  default: { articulo: { findFirst: vi.fn() } },
}));

const findFirst = vi.mocked(prisma.articulo.findFirst);

describe("assertCodigosLibres", () => {
  beforeEach(() => vi.clearAllMocks());

  it("pasa si ningún artículo activo usa los códigos", async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      assertCodigosLibres(1n, { codigo: 10, codigoBarra: "779" }),
    ).resolves.toBeUndefined();
    expect(findFirst).toHaveBeenCalledTimes(2);
  });

  it("busca solo entre los activos del comercio y excluye al propio artículo", async () => {
    findFirst.mockResolvedValue(null);
    await assertCodigosLibres(1n, { codigoBarra: "779" }, 5n);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        TenantId: 1n,
        EstaEliminado: false,
        Id: { not: 5n },
        CodigoBarra: "779",
      },
      select: { Descripcion: true },
    });
  });

  it("409 con el nombre del producto que ya usa el código de barras", async () => {
    findFirst.mockResolvedValue({ Descripcion: "Yerba 1kg" } as any);
    await expect(
      assertCodigosLibres(1n, { codigoBarra: "779" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: 'El código de barras 779 ya está en uso por "Yerba 1kg"',
      details: { field: "CodigoBarra" },
    });
  });

  it("409 si el código interno ya está en uso", async () => {
    findFirst.mockResolvedValueOnce({ Descripcion: "Azúcar" } as any);
    await expect(
      assertCodigosLibres(1n, { codigo: 10, codigoBarra: "779" }),
    ).rejects.toMatchObject({ statusCode: 409, details: { field: "Codigo" } });
  });

  it("no consulta lo que no se pide verificar", async () => {
    await assertCodigosLibres(1n, {});
    expect(findFirst).not.toHaveBeenCalled();
  });
});
