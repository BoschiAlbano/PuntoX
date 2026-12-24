/**
 * Locks de categorías (SPEC-PROV-011 T06): orden G → T, modos, timeout y mapeo de 55P03.
 * Mocks: prisma ($transaction) y los helpers de lock; el handler de errores es el real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { bloquearClave, bloquearClaveCompartida, configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import {
  bloquearArticulos,
  conLocksDeCategorias,
  CLAVE_LOCK_GLOBAL,
  claveLockTenant,
  OPCIONES_TX_CATEGORIAS,
} from "./categoriasLocks";
import { MENSAJE_CAMBIO_EN_CURSO } from "./categorias";

vi.mock("@/DB/prisma", () => ({ default: { $transaction: vi.fn() } }));
vi.mock("@/lib/db/lock", () => ({
  bloquearClave: vi.fn(),
  bloquearClaveCompartida: vi.fn(),
  configurarTimeoutLocks: vi.fn(),
}));

const TX = { marca: "tx" };
const transaction = vi.mocked(prisma.$transaction) as unknown as ReturnType<typeof vi.fn>;
const orden: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  orden.length = 0;
  transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(TX));
  vi.mocked(configurarTimeoutLocks).mockImplementation(async () => void orden.push("timeout"));
  vi.mocked(bloquearClave).mockImplementation(async (_tx, clave) => void orden.push(`X:${clave}`));
  vi.mocked(bloquearClaveCompartida).mockImplementation(async (_tx, clave) => void orden.push(`S:${clave}`));
});

describe("conLocksDeCategorias", () => {
  it("las claves son las del plan", () => {
    expect(CLAVE_LOCK_GLOBAL).toBe("catmkt:categorias");
    expect(claveLockTenant(7)).toBe("catmkt:tenant:7");
  });

  it("usa las opciones de transacción del plan", async () => {
    await conLocksDeCategorias({ global: "exclusivo" }, async () => 1);
    expect(OPCIONES_TX_CATEGORIAS).toEqual({ timeout: 15_000, maxWait: 10_000 });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 15_000, maxWait: 10_000 });
  });

  it("PUT / baja de rubro: timeout, G compartido y después T exclusivo", async () => {
    const r = await conLocksDeCategorias(
      { global: "compartido", tenant: "exclusivo", tenantId: 7 },
      async (tx) => {
        expect(tx).toBe(TX);
        orden.push("fn");
        return "ok";
      },
    );
    expect(r).toBe("ok");
    expect(orden).toEqual(["timeout", "S:catmkt:categorias", "X:catmkt:tenant:7", "fn"]);
  });

  it("publicar: G compartido y T compartido", async () => {
    await conLocksDeCategorias({ global: "compartido", tenant: "compartido", tenantId: 7n }, async () => 0);
    expect(orden).toEqual(["timeout", "S:catmkt:categorias", "S:catmkt:tenant:7"]);
    expect(bloquearClave).not.toHaveBeenCalled();
  });

  it("superadmin: solo G exclusivo, sin T ni tenantId", async () => {
    await conLocksDeCategorias({ global: "exclusivo" }, async () => 0);
    expect(orden).toEqual(["timeout", "X:catmkt:categorias"]);
  });

  it("solo T (sin G) también se puede pedir", async () => {
    await conLocksDeCategorias({ tenant: "exclusivo", tenantId: 3 }, async () => 0);
    expect(orden).toEqual(["timeout", "X:catmkt:tenant:3"]);
  });

  it("pedir T sin tenantId falla antes de abrir la transacción", async () => {
    await expect(conLocksDeCategorias({ tenant: "compartido" }, async () => 0)).rejects.toThrow(/tenantId/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("55P03 (lock vencido) responde 409 con el mensaje claro", async () => {
    transaction.mockRejectedValue(Object.assign(new Error("lock timeout"), { code: "55P03" }));
    await expect(
      conLocksDeCategorias({ global: "compartido", tenant: "exclusivo", tenantId: 7 }, async () => 0),
    ).rejects.toMatchObject({ statusCode: 409, message: MENSAJE_CAMBIO_EN_CURSO });
  });

  it("P2010 con 55P03 en meta, 40P01 y P2034 también son 409", async () => {
    for (const e of [
      Object.assign(new Error("raw"), { code: "P2010", meta: { code: "55P03" } }),
      Object.assign(new Error("deadlock"), { code: "40P01" }),
      Object.assign(new Error("write conflict"), { code: "P2034" }),
    ]) {
      transaction.mockRejectedValueOnce(e);
      await expect(conLocksDeCategorias({ global: "exclusivo" }, async () => 0)).rejects.toMatchObject({
        statusCode: 409,
        message: MENSAJE_CAMBIO_EN_CURSO,
      });
    }
  });

  it("un error de negocio de fn pasa sin tocarlo", async () => {
    const error = createError.validation("mal");
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(TX));
    await expect(
      conLocksDeCategorias({ global: "exclusivo" }, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  });
});

describe("bloquearArticulos", () => {
  const tx = () => ({ $queryRaw: vi.fn().mockResolvedValue([]) });
  type Sql = { sql: string; values: unknown[] };

  it("pide FOR UPDATE de las filas del comercio, ordenadas por Id y sin repetir", async () => {
    const t = tx();
    await bloquearArticulos(t as never, 7n, [30n, 4, 30n, "12"]);

    expect(t.$queryRaw).toHaveBeenCalledTimes(1);
    const consulta = t.$queryRaw.mock.calls[0][0] as Sql;
    expect(consulta.sql).toMatch(/FROM "Articulo"/);
    expect(consulta.sql).toMatch(/"TenantId" =/);
    expect(consulta.sql).toMatch(/ORDER BY "Id" FOR UPDATE/);
    // ids ordenados ascendentes (evita deadlocks entre transacciones) y después el tenant
    expect(consulta.values).toEqual([4n, 12n, 30n, 7n]);
  });

  it("sin ids no consulta", async () => {
    const t = tx();
    await bloquearArticulos(t as never, 7, []);
    expect(t.$queryRaw).not.toHaveBeenCalled();
  });

  it("un deadlock (40P01) o un lock vencido (55P03) al bloquear filas responde 409 desde el wrapper", async () => {
    for (const code of ["40P01", "55P03"]) {
      const t = { $queryRaw: vi.fn().mockRejectedValue(Object.assign(new Error("raw"), { code })) };
      transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(t));
      await expect(
        conLocksDeCategorias({ global: "compartido", tenant: "compartido", tenantId: 7 }, (tx2) =>
          bloquearArticulos(tx2, 7, [1]),
        ),
      ).rejects.toMatchObject({ statusCode: 409, message: MENSAJE_CAMBIO_EN_CURSO });
    }
  });
});
