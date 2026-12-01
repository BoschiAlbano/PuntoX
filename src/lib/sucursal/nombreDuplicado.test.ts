import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { avisoNombreDuplicado } from "./nombreDuplicado";

vi.mock("@/DB/prisma", () => ({ default: { sucursal: { findFirst: vi.fn() } } }));
const findFirst = vi.mocked(prisma.sucursal.findFirst);

describe("avisoNombreDuplicado", () => {
  beforeEach(() => vi.clearAllMocks());

  it("busca entre todas las sucursales del comercio, sin distinguir mayúsculas", async () => {
    findFirst.mockResolvedValue(null);
    expect(await avisoNombreDuplicado(1n, " Norte ", 5n)).toBeNull();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          TenantId: 1n,
          Nombre: { equals: "Norte", mode: "insensitive" },
          Id: { not: 5n },
        },
      }),
    );
  });

  it("explica si la otra está inactiva o eliminada", async () => {
    findFirst.mockResolvedValueOnce({ EstaActiva: false, EstaEliminado: false } as any);
    expect(await avisoNombreDuplicado(1n, "Norte")).toContain("reactivala");
    findFirst.mockResolvedValueOnce({ EstaActiva: false, EstaEliminado: true } as any);
    expect(await avisoNombreDuplicado(1n, "Norte")).toContain("eliminada");
    findFirst.mockResolvedValueOnce({ EstaActiva: true, EstaEliminado: false } as any);
    expect(await avisoNombreDuplicado(1n, "Norte")).toBe("Ya existe una sucursal con ese nombre");
  });
});
