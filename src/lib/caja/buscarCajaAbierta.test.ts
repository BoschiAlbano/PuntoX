/**
 * Tests de buscarCajaAbierta() (SPEC-VENT-001, tarea 6: D8, R10, CAJA-3).
 *
 * El helper es el único lugar que decide qué caja usa una venta o una compra:
 * busca la caja abierta del usuario en la sucursal de la operación y, si no hay,
 * avisa si la tiene abierta en otra sucursal. Prisma va mockeado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { buscarCajaAbierta } from "./buscarCajaAbierta";
import prisma from "@/DB/prisma";
import { handleError } from "@/lib/errors/handler";
import { AppErrorClass, ErrorCode } from "@/lib/errors/types";

vi.mock("@/DB/prisma", () => ({
  default: {
    caja: { findFirst: vi.fn() },
  },
}));

const TENANT_ID = 1n;
const USUARIO_ID = 7n;
const CENTRO = 42n;
const NORTE = 43n;
const CAJA_ID = 20n;

const MSG_NORTE = "Tu caja está abierta en Norte: cambiá a esa sucursal";

function params(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    usuarioId: USUARIO_ID,
    sucursalId: CENTRO,
    ...overrides,
  } as Parameters<typeof buscarCajaAbierta>[0];
}

/** Ejecuta y devuelve el error rechazado (falla el test si no rechaza). */
async function rechazo(p: Parameters<typeof buscarCajaAbierta>[0], db?: never) {
  try {
    await buscarCajaAbierta(p, db);
  } catch (e) {
    return e;
  }
  throw new Error("buscarCajaAbierta debía rechazar y resolvió");
}

const findFirst = () => vi.mocked(prisma.caja.findFirst);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("buscarCajaAbierta — caja en la sucursal", () => {
  it("devuelve la caja abierta de la sucursal", async () => {
    const caja = { Id: CAJA_ID, SucursalId: CENTRO };
    findFirst().mockResolvedValueOnce(caja as never);

    await expect(buscarCajaAbierta(params())).resolves.toBe(caja);
  });

  it("la busca con tenant, usuario, sin cierre, no eliminada y en la sucursal", async () => {
    findFirst().mockResolvedValueOnce({ Id: CAJA_ID } as never);

    await buscarCajaAbierta(params());

    expect(findFirst()).toHaveBeenCalledTimes(1);
    expect(findFirst()).toHaveBeenCalledWith({
      where: {
        TenantId: TENANT_ID,
        UsuarioAperturaId: USUARIO_ID,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
        SucursalId: CENTRO,
      },
    });
  });

  it("con una en la sucursal y otra en otra, devuelve la de la sucursal y no hace la segunda búsqueda", async () => {
    const enLaSucursal = { Id: CAJA_ID, SucursalId: CENTRO };
    findFirst()
      .mockResolvedValueOnce(enLaSucursal as never)
      .mockResolvedValueOnce({ Id: 21n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } } as never);

    const caja = await buscarCajaAbierta(params());

    expect(caja).toBe(enLaSucursal);
    expect(findFirst()).toHaveBeenCalledTimes(1);
  });
});

describe("buscarCajaAbierta — sin caja", () => {
  it("si no tiene ninguna abierta devuelve null, tras dos búsquedas", async () => {
    findFirst().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(buscarCajaAbierta(params())).resolves.toBeNull();
    expect(findFirst()).toHaveBeenCalledTimes(2);
  });

  it("la segunda búsqueda mira las otras sucursales con el mismo filtro y trae el nombre", async () => {
    findFirst().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await buscarCajaAbierta(params());

    expect(findFirst()).toHaveBeenNthCalledWith(2, {
      where: {
        TenantId: TENANT_ID,
        UsuarioAperturaId: USUARIO_ID,
        FechaCierre: null,
        UsuarioCierreId: null,
        EstaEliminado: false,
        SucursalId: { not: CENTRO },
      },
      include: { Sucursal: { select: { Nombre: true } } },
    });
  });
});

describe("buscarCajaAbierta — abierta en otra sucursal (D8)", () => {
  it("lanza AppErrorClass 400 con el nombre de la sucursal donde está abierta", async () => {
    findFirst()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } } as never);

    const e = await rechazo(params());

    expect(e).toBeInstanceOf(AppErrorClass);
    expect(e).toMatchObject({
      message: MSG_NORTE,
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });
  });

  it("con handleError real responde 400 con ese mensaje", async () => {
    findFirst()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } } as never);

    const e = await rechazo(params());
    const res = handleError(e);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: ErrorCode.VALIDATION_ERROR, message: MSG_NORTE },
    });
  });

  it("sin nombre de sucursal dice 'otra sucursal'", async () => {
    findFirst()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, SucursalId: NORTE, Sucursal: null } as never);

    const e = await rechazo(params());

    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).message).toBe(
      "Tu caja está abierta en otra sucursal: cambiá a esa sucursal",
    );
  });

  it("si la relación Sucursal ni viene en el resultado, también dice 'otra sucursal'", async () => {
    findFirst()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ Id: 21n, SucursalId: NORTE } as never);

    const e = await rechazo(params());

    expect((e as AppErrorClass).message).toContain("otra sucursal");
  });
});

describe("buscarCajaAbierta — multi-tenant (R4)", () => {
  it("filtra por TenantId en las dos búsquedas", async () => {
    findFirst().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await buscarCajaAbierta(params({ tenantId: 77n }));

    for (const [arg] of findFirst().mock.calls) {
      expect((arg as { where: { TenantId: bigint } }).where.TenantId).toBe(77n);
    }
  });

  it("acepta tenantId como number y lo usa como bigint", async () => {
    findFirst().mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await buscarCajaAbierta(params({ tenantId: 5 }));

    expect(findFirst()).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: expect.objectContaining({ TenantId: 5n }) }),
    );
    expect(findFirst()).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: expect.objectContaining({ TenantId: 5n }) }),
    );
  });

  it("acepta tenantId como bigint", async () => {
    findFirst().mockResolvedValueOnce({ Id: CAJA_ID } as never);

    await buscarCajaAbierta(params({ tenantId: 5n }));

    expect(findFirst()).toHaveBeenCalledWith({
      where: expect.objectContaining({ TenantId: 5n }),
    });
  });
});

describe("buscarCajaAbierta — cliente o transacción como segundo argumento", () => {
  it("usa el cliente recibido y no el prisma global", async () => {
    const caja = { Id: CAJA_ID };
    const db = { caja: { findFirst: vi.fn().mockResolvedValueOnce(caja) } };

    const r = await buscarCajaAbierta(params(), db as never);

    expect(r).toBe(caja);
    expect(db.caja.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("con el cliente recibido hace las dos búsquedas y devuelve null, sin tocar el prisma global", async () => {
    const db = { caja: { findFirst: vi.fn().mockResolvedValue(null) } };

    await expect(buscarCajaAbierta(params(), db as never)).resolves.toBeNull();

    expect(db.caja.findFirst).toHaveBeenCalledTimes(2);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("con el cliente recibido también lanza el error de otra sucursal", async () => {
    const db = {
      caja: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ Id: 21n, Sucursal: { Nombre: "Norte" } }),
      },
    };

    const e = await rechazo(params(), db as never);

    expect((e as AppErrorClass).message).toBe(MSG_NORTE);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });
});
