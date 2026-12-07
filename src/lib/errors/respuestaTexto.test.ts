/**
 * Tests de respuestaDeErrorTexto (SPEC-VENT-001, D5 / E5): los errores de negocio
 * salen con la forma `{ error: "texto" }` que lee el frontend de ventas y
 * compras; todo lo demás sigue por el `handleError` real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { respuestaDeErrorTexto } from "./respuestaTexto";
import { AppErrorClass, ErrorCode, createError } from "./types";
import { PermisoError } from "@/lib/requirePermiso";

describe("respuestaDeErrorTexto", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("errores de negocio (AppErrorClass)", () => {
    it("sale como { error: message } con el status del error (400)", async () => {
      const res = respuestaDeErrorTexto(createError.validation("No tienes una caja abierta"));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "No tienes una caja abierta" });
    });

    it("sale como { error: message } con el status del error (404)", async () => {
      const res = respuestaDeErrorTexto(createError.notFound("Proveedor no encontrado"));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Proveedor no encontrado" });
    });

    it("respeta cualquier status del AppErrorClass (409 y 503)", async () => {
      const conflicto = respuestaDeErrorTexto(createError.conflict("Ya existe"));
      expect(conflicto.status).toBe(409);
      expect(await conflicto.json()).toEqual({ error: "Ya existe" });

      const caido = respuestaDeErrorTexto(
        new AppErrorClass(ErrorCode.SERVICE_UNAVAILABLE, "Servicio caído", 503),
      );
      expect(caido.status).toBe(503);
      expect(await caido.json()).toEqual({ error: "Servicio caído" });
    });

    it("el cuerpo es solo { error } de texto: no incluye code ni details", async () => {
      const res = respuestaDeErrorTexto(createError.validation("Mal", { campo: "x" }));
      const cuerpo = await res.json();
      expect(Object.keys(cuerpo)).toEqual(["error"]);
      expect(typeof cuerpo.error).toBe("string");
    });
  });

  describe("el resto pasa por handleError", () => {
    it("un PermisoError 401 sale con { error: { code, message } } y status 401", async () => {
      const res = respuestaDeErrorTexto(new PermisoError("No autenticado", 401));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: { code: ErrorCode.UNAUTHORIZED, message: "No autenticado" },
      });
    });

    it("un PermisoError 403 sale con { error: { code, message } } y status 403", async () => {
      const res = respuestaDeErrorTexto(new PermisoError("Permiso denegado", 403));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: { code: ErrorCode.FORBIDDEN, message: "Permiso denegado" },
      });
    });

    it("un Error común sale como 500 'Error interno del servidor' sin filtrar el mensaje original", async () => {
      const res = respuestaDeErrorTexto(new Error("detalle interno secreto"));
      expect(res.status).toBe(500);
      const cuerpo = await res.json();
      expect(cuerpo).toEqual({
        error: { code: ErrorCode.INTERNAL_ERROR, message: "Error interno del servidor" },
      });
      expect(JSON.stringify(cuerpo)).not.toContain("secreto");
    });

    it("un valor que no es Error (string) también sale como 500", async () => {
      const res = respuestaDeErrorTexto("algo raro");
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: { code: ErrorCode.INTERNAL_ERROR, message: "Error interno del servidor" },
      });
    });
  });
});
