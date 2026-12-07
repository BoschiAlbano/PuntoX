/**
 * Respuesta de error con la forma `{ error: "texto" }` que lee el frontend de
 * ventas y compras (`err.error`). Los errores de negocio (`AppErrorClass`) salen
 * así; cualquier otro (permisos, Prisma, inesperados) sigue por `handleError`.
 */
import { NextResponse } from "next/server";
import { handleError } from "./handler";
import { AppErrorClass } from "./types";

export function respuestaDeErrorTexto(error: unknown): NextResponse {
  if (error instanceof AppErrorClass) {
    return NextResponse.json(
      { error: error.message },
      { status: error.statusCode },
    );
  }
  return handleError(error);
}
