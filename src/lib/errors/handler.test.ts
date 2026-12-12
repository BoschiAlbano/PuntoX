/**
 * Tests unitarios para lib/errors/handler
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  isDatabaseConnectionError,
  isConcurrencyError,
  handlePrismaError,
  handleError,
} from "./handler";
import { AppErrorClass, createError, ErrorCode } from "./types";
import {
  PrismaClientKnownRequestError,
  PrismaClientUnknownRequestError,
  PrismaClientValidationError,
} from "@prisma/client/runtime/library";

describe("isDatabaseConnectionError", () => {
  it("retorna true para P1001", () => {
    expect(isDatabaseConnectionError({ code: "P1001" })).toBe(true);
  });
  it("retorna true para P1002", () => {
    expect(isDatabaseConnectionError({ code: "P1002" })).toBe(true);
  });
  it("retorna true para P1003", () => {
    expect(isDatabaseConnectionError({ code: "P1003" })).toBe(true);
  });
  it("retorna true para ECONNREFUSED", () => {
    expect(isDatabaseConnectionError({ code: "ECONNREFUSED" })).toBe(true);
  });
  it("retorna true para ETIMEDOUT", () => {
    expect(isDatabaseConnectionError({ code: "ETIMEDOUT" })).toBe(true);
  });
  it("retorna false para objeto sin code", () => {
    expect(isDatabaseConnectionError({})).toBe(false);
  });
  it("retorna false para código no de conexión", () => {
    expect(isDatabaseConnectionError({ code: "P2002" })).toBe(false);
  });
  it("retorna false para null/undefined", () => {
    expect(isDatabaseConnectionError(null)).toBe(false);
    expect(isDatabaseConnectionError(undefined)).toBe(false);
  });
});

describe("handlePrismaError", () => {
  it("convierte P2002 en error de conflicto (409)", () => {
    const err = new PrismaClientKnownRequestError("Unique constraint", {
      code: "P2002",
      clientVersion: "x",
      meta: { target: ["email"] },
    });
    const appError = handlePrismaError(err);
    expect(appError.statusCode).toBe(409);
    expect(appError.code).toBe(ErrorCode.CONFLICT);
    expect(appError.message).toContain("existe");
  });
  it("convierte P2025 en notFound (404)", () => {
    const err = new PrismaClientKnownRequestError("Record not found", {
      code: "P2025",
      clientVersion: "x",
    });
    const appError = handlePrismaError(err);
    expect(appError.statusCode).toBe(404);
    expect(appError.code).toBe(ErrorCode.NOT_FOUND);
  });
  it("convierte P2003 en validación (400)", () => {
    const err = new PrismaClientKnownRequestError("Foreign key", {
      code: "P2003",
      clientVersion: "x",
      meta: { field_name: "ClienteId" },
    });
    const appError = handlePrismaError(err);
    expect(appError.statusCode).toBe(400);
    expect(appError.code).toBe(ErrorCode.VALIDATION_ERROR);
  });
  it("convierte PrismaClientValidationError en validación (400)", () => {
    const err = new PrismaClientValidationError("Invalid value", { clientVersion: "x" });
    const appError = handlePrismaError(err);
    expect(appError.statusCode).toBe(400);
    expect(appError.code).toBe(ErrorCode.VALIDATION_ERROR);
  });
  it("convierte error desconocido en internal (500)", () => {
    const appError = handlePrismaError(new Error("generic"));
    expect(appError.statusCode).toBe(500);
    expect(appError.code).toBe(ErrorCode.INTERNAL_ERROR);
  });
});

describe("handleError", () => {
  it("retorna respuesta con status y body para AppErrorClass", async () => {
    const appError = createError.forbidden("Sin permiso");
    const res = handleError(appError);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBeDefined();
    expect(data.error.message).toBe("Sin permiso");
    expect(data.error.code).toBe(ErrorCode.FORBIDDEN);
  });
  it("retorna 409 para error de conflicto Prisma P2002", async () => {
    const err = new PrismaClientKnownRequestError("Unique", {
      code: "P2002",
      clientVersion: "x",
    });
    const res = handleError(err);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error.message).toContain("existe");
  });
  it("retorna 404 para P2025", async () => {
    const err = new PrismaClientKnownRequestError("Not found", {
      code: "P2025",
      clientVersion: "x",
    });
    const res = handleError(err);
    expect(res.status).toBe(404);
  });
  it("retorna 503 para error de conexión a BD", async () => {
    const res = handleError({ code: "P1001" });
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.error.message).toContain("conectar");
  });
  it("retorna 500 para error genérico", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = handleError(new Error("Algo falló"));
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error.code).toBe(ErrorCode.INTERNAL_ERROR);
    consoleSpy.mockRestore();
  });
});

describe("handleError - límite de pedidos", () => {
  it("un 429 incluye Retry-After y el mensaje", async () => {
    const res = handleError(
      createError.tooManyRequests("Demasiados pedidos. Probá de nuevo en 20 segundos.", 20),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("20");
    expect((await res.json()).error.message).toContain("Demasiados pedidos");
  });

  it("otros errores no llevan Retry-After", () => {
    const res = handleError(createError.forbidden("No"));
    expect(res.status).toBe(403);
    expect(res.headers.get("Retry-After")).toBeNull();
  });
});

describe("handleError - concurrencia de caja (CAJA-001 T06)", () => {
  const MENSAJE = "Otra operación está en curso sobre estos datos; recargá y probá de nuevo";

  const prismaError = (code: string, meta?: Record<string, unknown>) =>
    new PrismaClientKnownRequestError("falló", { code, clientVersion: "x", meta });

  const casos: Array<[string, unknown]> = [
    ["Prisma P2034 (conflicto de escritura o deadlock)", prismaError("P2034")],
    ["P2010 con meta.code 55P03 (lock_timeout)", prismaError("P2010", { code: "55P03" })],
    ["P2010 con meta.code 40P01 (deadlock)", prismaError("P2010", { code: "40P01" })],
    ["P2010 con meta.code 40001 (serialización)", prismaError("P2010", { code: "40001" })],
    ["error con code 55P03 directo", Object.assign(new Error("lock timeout"), { code: "55P03" })],
    ["error con code 40P01 directo", Object.assign(new Error("deadlock"), { code: "40P01" })],
    ["error con code 40001 directo", Object.assign(new Error("serialization"), { code: "40001" })],
    ["PrismaClientKnownRequestError con code 55P03 directo", prismaError("55P03")],
  ];

  it.each(casos)("%s responde 409 con mensaje claro y código CONFLICT", async (_nombre, error) => {
    const res = handleError(error);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error.code).toBe(ErrorCode.CONFLICT);
    expect(data.error.message).toBe(MENSAJE);
    expect(data.error.details).toEqual({ motivo: "CONCURRENCIA" });
  });

  it.each(casos)("%s: handlePrismaError devuelve el mismo conflicto", (_nombre, error) => {
    const appError = handlePrismaError(error);
    expect(appError.statusCode).toBe(409);
    expect(appError.code).toBe(ErrorCode.CONFLICT);
  });

  it("no reintenta ni consume el error: una sola respuesta y sin log de error inesperado", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    handleError(prismaError("P2034"));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("un P2010 con otro código de Postgres sigue siendo error de base de datos (500)", async () => {
    const res = handleError(prismaError("P2010", { code: "23505" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe(ErrorCode.DATABASE_ERROR);
  });

  it("P2010 sin meta no es concurrencia", () => {
    expect(isConcurrencyError(prismaError("P2010"))).toBe(false);
  });

  it("no rompe los mapeos existentes: P2002 → 409 único, P2025 → 404, P2003 → 400, P1001 → 503", async () => {
    expect(handleError(prismaError("P2002")).status).toBe(409);
    expect(handleError(prismaError("P2025")).status).toBe(404);
    expect(handleError(prismaError("P2003")).status).toBe(400);
    expect(handleError({ code: "P1001" }).status).toBe(503);
    expect((await handleError(prismaError("P2002")).json()).error.message).toContain("existe");
  });

  it("lock_timeout de una consulta del ORM (UnknownRequestError sin code, 55P03 en el mensaje) → 409 CONCURRENCIA", async () => {
    const err = new PrismaClientUnknownRequestError(
      'Error occurred during query execution: ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "55P03", message: "canceling statement due to lock timeout" }) })',
      { clientVersion: "6.19.3" },
    );
    expect(isConcurrencyError(err)).toBe(true);
    const res = handleError(err);
    expect(res.status).toBe(409);
    expect((await res.json()).error.details).toEqual({ motivo: "CONCURRENCIA" });
  });

  it("deadlock en una consulta del ORM (40P01 en el mensaje) → concurrencia", () => {
    const err = new PrismaClientUnknownRequestError("deadlock detected (40P01)", { clientVersion: "6.19.3" });
    expect(isConcurrencyError(err)).toBe(true);
  });

  it("un UnknownRequestError sin código de concurrencia sigue siendo 500", () => {
    const err = new PrismaClientUnknownRequestError("syntax error at or near", { clientVersion: "6.19.3" });
    expect(isConcurrencyError(err)).toBe(false);
    expect(handleError(err).status).toBe(500);
  });

  it("isConcurrencyError ignora valores que no son errores con código de concurrencia", () => {
    for (const valor of [null, undefined, "55P03", 40001, {}, { code: "P2002" }, { code: 55 }]) {
      expect(isConcurrencyError(valor)).toBe(false);
    }
  });

  it("los AppError (ej. un 409 propio) siguen saliendo tal cual", async () => {
    const res = handleError(createError.conflict("La caja ya fue cerrada"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe("La caja ya fue cerrada");
  });
});
