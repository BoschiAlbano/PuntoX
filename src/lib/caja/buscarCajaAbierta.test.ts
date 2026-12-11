/**
 * Tests de buscarCajaAbierta() (SPEC-VENT-001, tarea 6: D8, R10, CAJA-3).
 *
 * El helper es el único lugar que decide qué caja usa una venta o una compra:
 * busca la caja abierta del usuario en la sucursal de la operación y, si no hay,
 * avisa si la tiene abierta en otra sucursal. Prisma va mockeado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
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

// ---------------------------------------------------------------------------
// CAJA-001 T01: caracterización con una "base" en memoria. El fake evalúa el
// where como lo haría la base (igualdad, `null`, `not`), para fijar QUÉ cajas
// ve el helper hoy y no solo con qué argumentos las pide.
// ---------------------------------------------------------------------------

type FilaCaja = {
  Id: bigint;
  TenantId: bigint;
  UsuarioAperturaId: bigint;
  UsuarioCierreId: bigint | null;
  FechaCierre: Date | null;
  EstaEliminado: boolean;
  SucursalId: bigint;
  Sucursal: { Nombre: string };
};

function fila(overrides: Partial<FilaCaja> = {}): FilaCaja {
  return {
    Id: 1n,
    TenantId: TENANT_ID,
    UsuarioAperturaId: USUARIO_ID,
    UsuarioCierreId: null,
    FechaCierre: null,
    EstaEliminado: false,
    SucursalId: CENTRO,
    Sucursal: { Nombre: "Centro" },
    ...overrides,
  };
}

function baseEnMemoria(filas: FilaCaja[]) {
  const coincide = (f: FilaCaja, where: Record<string, unknown>) =>
    Object.entries(where).every(([campo, esperado]) => {
      const valor = (f as unknown as Record<string, unknown>)[campo];
      if (esperado && typeof esperado === "object" && "not" in (esperado as object)) {
        return valor !== (esperado as { not: unknown }).not;
      }
      return valor === esperado;
    });
  return {
    caja: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        filas.find((f) => coincide(f, where)) ?? null,
      ),
    },
  };
}

describe("buscarCajaAbierta — qué cajas ve hoy (CAJA-001 T01)", () => {
  // Caracterización CAJA-001 T01: comportamiento actual
  it("solo ve la caja abierta POR el usuario: una caja abierta por otro usuario en la misma sucursal no cuenta", async () => {
    const db = baseEnMemoria([fila({ UsuarioAperturaId: 99n })]);

    await expect(buscarCajaAbierta(params(), db as never)).resolves.toBeNull();
  });

  it("no ve cajas cerradas (con FechaCierre o con UsuarioCierreId), ni eliminadas, ni de otro comercio", async () => {
    const db = baseEnMemoria([
      fila({ Id: 1n, FechaCierre: new Date("2026-12-09T20:00:00Z") }),
      fila({ Id: 2n, UsuarioCierreId: 8n }),
      fila({ Id: 3n, EstaEliminado: true }),
      fila({ Id: 4n, TenantId: 2n }),
    ]);

    await expect(buscarCajaAbierta(params(), db as never)).resolves.toBeNull();
  });

  it("devuelve la fila de la sucursal pedida aunque haya otra caja propia abierta en otra sucursal", async () => {
    const enCentro = fila({ Id: 1n, SucursalId: CENTRO });
    const enNorte = fila({ Id: 2n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } });
    const db = baseEnMemoria([enNorte, enCentro]);

    await expect(buscarCajaAbierta(params(), db as never)).resolves.toBe(enCentro);
  });

  it("con la caja propia solo en Norte y la operación en Centro: error con el nombre de Norte y no la devuelve", async () => {
    const db = baseEnMemoria([
      fila({ Id: 2n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } }),
    ]);

    const e = await rechazo(params(), db as never);

    expect(e).toBeInstanceOf(AppErrorClass);
    expect((e as AppErrorClass).message).toBe(MSG_NORTE);
    expect((e as AppErrorClass).statusCode).toBe(400);
  });

  it("la misma caja propia pedida desde su sucursal se devuelve (no hay error)", async () => {
    const enNorte = fila({ Id: 2n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } });
    const db = baseEnMemoria([enNorte]);

    await expect(buscarCajaAbierta(params({ sucursalId: NORTE }), db as never)).resolves.toBe(
      enNorte,
    );
    expect(db.caja.findFirst).toHaveBeenCalledTimes(1);
  });

  it("las dos búsquedas son secuenciales: la de otras sucursales solo corre si la primera dio null", async () => {
    const db = baseEnMemoria([]);

    await buscarCajaAbierta(params(), db as never);

    const [primera, segunda] = db.caja.findFirst.mock.invocationCallOrder;
    expect(primera).toBeLessThan(segunda);
    expect(db.caja.findFirst).toHaveBeenCalledTimes(2);
  });
});

describe("buscarCajaAbierta — sin transacción ni lock propio (CAJA-001 T01)", () => {
  // Caracterización CAJA-001 T01: comportamiento actual
  it("solo lee: no abre una transacción, no toma locks y no escribe (el cliente recibido solo tiene caja.findFirst)", async () => {
    const db = { caja: { findFirst: vi.fn().mockResolvedValue(null) } };

    await buscarCajaAbierta(params(), db as never);

    expect(Object.keys(db)).toEqual(["caja"]);
    expect(Object.keys(db.caja)).toEqual(["findFirst"]);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("sin segundo argumento usa el prisma global (fuera de cualquier transacción)", async () => {
    findFirst().mockResolvedValueOnce({ Id: CAJA_ID } as never);

    await buscarCajaAbierta(params());

    expect(findFirst()).toHaveBeenCalledTimes(1);
  });

  it("no cachea: dos llamadas seguidas consultan dos veces", async () => {
    findFirst().mockResolvedValue({ Id: CAJA_ID } as never);

    await buscarCajaAbierta(params());
    await buscarCajaAbierta(params());

    expect(findFirst()).toHaveBeenCalledTimes(2);
  });
});

describe("buscarCajaAbierta — sucursal NULL y adapter (CAJA-001 T06)", () => {
  /**
   * Base falsa con la semántica de SQL: `{ not: x }` es `<> x`, que con NULL da
   * desconocido y por lo tanto NO devuelve la fila (a diferencia de `!==` en JS).
   */
  function baseSql(filas: Array<Record<string, unknown>>) {
    const coincide = (f: Record<string, unknown>, where: Record<string, unknown>) =>
      Object.entries(where).every(([campo, esperado]) => {
        const valor = f[campo];
        if (esperado && typeof esperado === "object" && "not" in (esperado as object)) {
          return valor !== null && valor !== (esperado as { not: unknown }).not;
        }
        return valor === esperado;
      });
    return {
      caja: {
        findFirst: vi.fn(
          async ({ where }: { where: Record<string, unknown> }) =>
            filas.find((f) => coincide(f, where)) ?? null,
        ),
      },
    };
  }

  // Caracterización CAJA-001 T06 (duda #16): comportamiento actual, no se cambia acá
  it("duda #16: la segunda búsqueda usa SucursalId { not: x }, que excluye las cajas con sucursal NULL", async () => {
    const db = baseSql([fila({ Id: 9n, SucursalId: null as unknown as bigint })]);

    await expect(buscarCajaAbierta(params(), db as never)).resolves.toBeNull();

    expect(db.caja.findFirst).toHaveBeenCalledTimes(2);
    const where2 = (db.caja.findFirst.mock.calls[1][0] as { where: Record<string, unknown> }).where;
    expect(where2.SucursalId).toEqual({ not: CENTRO });
  });

  it("duda #16: con la caja propia en otra sucursal CON id sí avisa (solo la NULL queda afuera)", async () => {
    const db = baseSql([fila({ Id: 2n, SucursalId: NORTE, Sucursal: { Nombre: "Norte" } })]);

    const e = await rechazo(params(), db as never);

    expect((e as AppErrorClass).message).toBe(MSG_NORTE);
  });

  it("adapter: acepta el tx de la transacción y usa solo ese cliente (no el prisma global)", async () => {
    const tx = { caja: { findFirst: vi.fn().mockResolvedValue({ Id: CAJA_ID }) } };

    await expect(buscarCajaAbierta(params(), tx as never)).resolves.toEqual({ Id: CAJA_ID });

    expect(tx.caja.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.caja.findFirst).not.toHaveBeenCalled();
  });

  it("adapter: sigue filtrando por el usuario que abrió (la caja de la sucursal la resuelve sesionCaja)", async () => {
    findFirst().mockResolvedValueOnce({ Id: CAJA_ID } as never);

    await buscarCajaAbierta(params());

    const where = (findFirst().mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.UsuarioAperturaId).toBe(USUARIO_ID);
    expect(where.SucursalId).toBe(CENTRO);
  });
});

describe("buscarCajaAbierta — quién la llama hoy (CAJA-001 T01)", () => {
  const SRC = fileURLToPath(new URL("../../", import.meta.url));

  function archivosFuente(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) return archivosFuente(ruta);
      return /\.(ts|tsx)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name) ? [ruta] : [];
    });
  }

  // Caracterización CAJA-001 T01: comportamiento actual
  it("los escritores financieros que resuelven la caja con este helper (ninguno le pasa el tx de su transacción)", () => {
    const usos = archivosFuente(SRC)
      .map((f) => ({ f: relative(SRC, f).split("\\").join("/"), txt: readFileSync(f, "utf8") }))
      .filter(({ f, txt }) => f !== "lib/caja/buscarCajaAbierta.ts" && /\bbuscarCajaAbierta\(/.test(txt));

    expect(usos.map((u) => u.f).sort()).toEqual([
    ]);

    // Ninguna llamada pasa un segundo argumento: la caja se resuelve con el prisma global
    for (const { f, txt } of usos) {
      const llamadas = txt.match(/buscarCajaAbierta\(\s*\{[\s\S]*?\}\s*(,\s*\w+\s*)?\)/g) ?? [];
      expect(llamadas.length, f).toBeGreaterThan(0);
      for (const l of llamadas) {
        expect(l, f).not.toMatch(/\}\s*,\s*\w+\s*\)$/);
      }
    }
  });
});
