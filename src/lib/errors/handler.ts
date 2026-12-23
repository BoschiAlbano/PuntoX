/**
 * Helper para manejo consistente de errores en API Routes
 */
import { NextResponse } from "next/server";
import { AppErrorClass, createError } from "./types";
import {
  PrismaClientKnownRequestError,
  PrismaClientValidationError,
} from "@prisma/client/runtime/library";
import { PermisoError } from "@/lib/requirePermiso";
import { ZodError } from "zod";

/**
 * Detecta si un error es de conexión a la base de datos
 */
export function isDatabaseConnectionError(error: unknown): boolean {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: string }).code;
    return (
      code === "P1001" || // Can't reach database server
      code === "P1002" || // Database timeout
      code === "P1003" || // Database does not exist
      code === "ECONNREFUSED" || // Connection refused
      code === "ETIMEDOUT" // Timeout
    );
  }
  return false;
}

/** Códigos de Postgres de lock vencido (55P03), deadlock (40P01) y serialización (40001). */
const CODIGOS_PG_CONCURRENCIA = new Set(["55P03", "40P01", "40001"]);
const MENSAJE_PG_CONCURRENCIA =
  /\b(55P03|40P01|40001)\b|lock timeout|deadlock detected|could not serialize access/i;

/**
 * Detecta una colisión de concurrencia que se resuelve volviendo a mirar el
 * estado y reintentando a mano (nunca automático):
 * - Prisma `P2034` (conflicto de escritura o deadlock en la transacción).
 * - Postgres `55P03` / `40P01` / `40001`, ya sea con `code` directo o dentro de
 *   un `P2010` (consulta cruda) en `meta.code`.
 */
export function isConcurrencyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (code === "P2034") return true;
  if (typeof code === "string" && CODIGOS_PG_CONCURRENCIA.has(code)) return true;
  if (code === "P2010") {
    const metaCode = (error as { meta?: { code?: unknown } }).meta?.code;
    return typeof metaCode === "string" && CODIGOS_PG_CONCURRENCIA.has(metaCode);
  }
  // Una consulta del ORM (no cruda) que vence el lock_timeout esperando una
  // fila llega como PrismaClientUnknownRequestError sin `code`: el código de
  // Postgres sólo aparece en el mensaje. Se compara por `name` porque el
  // cliente generado (prisma/generated) trae su propia copia de la clase y
  // `instanceof` contra @prisma/client/runtime no la reconoce.
  if (
    error instanceof Error &&
    error.name === "PrismaClientUnknownRequestError"
  ) {
    return MENSAJE_PG_CONCURRENCIA.test(error.message);
  }
  return false;
}

/** 409 estándar de concurrencia: sin escrituras parciales, se recarga y se reintenta. */
function conflictoDeConcurrencia(): AppErrorClass {
  return createError.conflict(
    "Otra operación está en curso sobre estos datos; recargá y probá de nuevo",
    { motivo: "CONCURRENCIA" },
  );
}

/**
 * Convierte un error de Prisma a AppError
 */
export function handlePrismaError(error: unknown): AppErrorClass {
  if (isConcurrencyError(error)) return conflictoDeConcurrencia();

  if (error instanceof PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return createError.conflict(
          "Ya existe un recurso con estos valores únicos",
          {
            field: error.meta?.target,
          },
        );
      case "P2025":
        return createError.notFound(
          "El recurso que intentas actualizar no existe",
        );
      case "P2003":
        return createError.validation("Referencia inválida a otro recurso", {
          field: error.meta?.field_name,
        });
      default:
        if (isDatabaseConnectionError(error)) {
          return createError.serviceUnavailable(
            "No se pudo conectar a la base de datos",
          );
        }
        return createError.database("Error en la base de datos", {
          code: error.code,
        });
    }
  }

  if (error instanceof PrismaClientValidationError) {
    return createError.validation("Error de validación en los datos", {
      message: error.message,
    });
  }

  if (isDatabaseConnectionError(error)) {
    return createError.serviceUnavailable(
      "No se pudo conectar a la base de datos",
    );
  }

  return createError.internal("Error inesperado");
}

/**
 * Maneja errores y retorna una respuesta NextResponse apropiada
 */
export function handleError(error: unknown): NextResponse {
  // Si ya es un AppErrorClass, usarlo directamente
  if (error instanceof AppErrorClass) {
    const errorResponse: {
      code: string;
      message: string;
      details?: unknown;
    } = {
      code: error.code,
      message: error.message,
    };
    if (error.details) {
      errorResponse.details = error.details;
    }
    // Límite de pedidos: indicar cuándo reintentar
    const reintentar = (error.details as { reintentarEnSeg?: number } | undefined)
      ?.reintentarEnSeg;
    return NextResponse.json(
      {
        error: errorResponse,
      },
      {
        status: error.statusCode,
        ...(error.statusCode === 429 && reintentar
          ? { headers: { "Retry-After": String(reintentar) } }
          : {}),
      },
    );
  }

  // Si es un error de permisos/autorizacion, convertirlo al formato estandar
  if (error instanceof PermisoError) {
    const appError =
      error.status === 401
        ? createError.unauthorized(error.message)
        : createError.forbidden(error.message);

    return NextResponse.json(
      {
        error: {
          code: appError.code,
          message: appError.message,
        },
      },
      { status: appError.statusCode },
    );
  }

  // Si es un error de validacion de Zod, convertirlo al formato estandar
  if (error instanceof ZodError) {
    const appError = createError.validation("Datos inválidos", {
      issues: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });

    return NextResponse.json(
      {
        error: {
          code: appError.code,
          message: appError.message,
          details: appError.details,
        },
      },
      { status: appError.statusCode },
    );
  }

  // Si es un error de Prisma, convertirlo
  if (
    error instanceof PrismaClientKnownRequestError ||
    error instanceof PrismaClientValidationError
  ) {
    const appError = handlePrismaError(error);
    const errorResponse: {
      code: string;
      message: string;
      details?: unknown;
    } = {
      code: appError.code,
      message: appError.message,
    };
    if (appError.details) {
      errorResponse.details = appError.details;
    }
    return NextResponse.json(
      {
        error: errorResponse,
      },
      { status: appError.statusCode },
    );
  }

  // Colisión de concurrencia que no llegó como error de Prisma (ej. error crudo
  // del driver con `code` de Postgres): también es un 409.
  if (isConcurrencyError(error)) {
    const appError = conflictoDeConcurrencia();
    return NextResponse.json(
      {
        error: {
          code: appError.code,
          message: appError.message,
          details: appError.details,
        },
      },
      { status: appError.statusCode },
    );
  }

  // Si es un error de conexión a la BD
  if (isDatabaseConnectionError(error)) {
    const appError = createError.serviceUnavailable(
      "No se pudo conectar a la base de datos",
    );
    return NextResponse.json(
      {
        error: {
          code: appError.code,
          message: appError.message,
        },
      },
      { status: 503 },
    );
  }

  // Error genérico
  console.error("Error no manejado:", error);
  const appError = createError.internal("Error interno del servidor");
  return NextResponse.json(
    {
      error: {
        code: appError.code,
        message: appError.message,
      },
    },
    { status: 500 },
  );
}

/**
 * Wrapper para manejar errores en funciones async de API Routes
 */
export function withErrorHandler<
  T extends (...args: unknown[]) => Promise<NextResponse>,
>(handler: T): T {
  return (async (...args: Parameters<T>) => {
    try {
      return await handler(...args);
    } catch (error) {
      return handleError(error);
    }
  }) as T;
}
