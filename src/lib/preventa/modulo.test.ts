import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { MENSAJE_PREVENTA_APAGADA, exigirModuloPreventa } from "./modulo";

vi.mock("@/DB/prisma", () => ({ default: { perfilProveedor: { findUnique: vi.fn() } } }));

describe("exigirModuloPreventa (R1)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deja pasar con el módulo prendido y consulta el comercio pedido", async () => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue({ ModuloPreventaActivo: true } as never);
    await expect(exigirModuloPreventa(3)).resolves.toBeUndefined();
    expect(prisma.perfilProveedor.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { TenantId: 3n } }),
    );
  });

  it.each([null, { ModuloPreventaActivo: false }])("403 con %o", async (perfil) => {
    vi.mocked(prisma.perfilProveedor.findUnique).mockResolvedValue(perfil as never);
    await expect(exigirModuloPreventa(3)).rejects.toMatchObject({
      statusCode: 403,
      message: MENSAJE_PREVENTA_APAGADA,
    });
  });
});
