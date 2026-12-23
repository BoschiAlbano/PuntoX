/**
 * Mensajes de error de la API y permiso de publicar (SPEC-PROV-004, T07).
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useUserStore } from "@/store/useUserStore";
import { errorDeRespuesta, usePermisoPublicar } from "./usePublicaciones";

const respuesta = (cuerpo: unknown) => ({ json: async () => cuerpo }) as Response;

describe("errorDeRespuesta", () => {
  it("en un 400 de Zod usa el mensaje de la primera validación", async () => {
    const error = await errorDeRespuesta(
      respuesta({
        error: {
          code: "VALIDATION_ERROR",
          message: "Datos inválidos",
          details: { issues: [{ field: "cantidadMinima", message: "La cantidad mínima tiene que ser múltiplo de 2" }] },
        },
      }),
      "No se pudo",
    );
    expect(error.message).toBe("La cantidad mínima tiene que ser múltiplo de 2");
  });

  it("sin detalle usa el mensaje del error y, si tampoco hay, el de respaldo", async () => {
    expect((await errorDeRespuesta(respuesta({ error: { code: "X", message: "No encontrada" } }), "No se pudo")).message).toBe(
      "No encontrada",
    );
    expect((await errorDeRespuesta({ json: async () => Promise.reject(new Error("x")) } as Response, "No se pudo")).message).toBe(
      "No se pudo",
    );
  });
});

describe("usePermisoPublicar", () => {
  afterEach(() => useUserStore.getState().reset());

  it("es proveedor con el permiso suelto", () => {
    useUserStore.setState({ tenant: { Tipo: "PROVEEDOR" }, permissions: ["publicaciones:set"], roles: [] });
    expect(renderHook(() => usePermisoPublicar()).result.current).toEqual({
      esProveedor: true,
      puedePublicar: true,
    });
  });

  it("administrador y superadmin pueden sin el permiso suelto", () => {
    for (const Tipo of ["ADMINISTRADOR", "SUPERADMIN"] as const) {
      useUserStore.setState({
        tenant: { Tipo: "PROVEEDOR" },
        permissions: [],
        roles: [{ Id: "1", Descripcion: Tipo, Tipo }],
      });
      expect(renderHook(() => usePermisoPublicar()).result.current.puedePublicar).toBe(true);
    }
  });

  it("una tienda o un tipo desconocido no es proveedor; sin permiso no puede publicar", () => {
    useUserStore.setState({ tenant: { Tipo: "TIENDA" }, permissions: ["publicaciones:get"], roles: [] });
    expect(renderHook(() => usePermisoPublicar()).result.current).toEqual({
      esProveedor: false,
      puedePublicar: false,
    });
    useUserStore.setState({ tenant: null });
    expect(renderHook(() => usePermisoPublicar()).result.current.esProveedor).toBe(false);
  });
});
