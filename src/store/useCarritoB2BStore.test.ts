/**
 * Carrito de la tienda en el navegador (SPEC-PROV-005, D3, D26).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  CANTIDAD_MAXIMA_CARRITO,
  claveCuenta,
  useCarritoB2BStore,
} from "./useCarritoB2BStore";

const cuenta = "1:7";
const estado = () => useCarritoB2BStore.getState();

describe("claveCuenta", () => {
  it("junta comercio y usuario", () => {
    expect(claveCuenta(1, 7)).toBe("1:7");
    expect(claveCuenta("1", "7")).toBe("1:7");
  });

  it("sin comercio o sin usuario no hay cuenta", () => {
    expect(claveCuenta(undefined, 7)).toBeNull();
    expect(claveCuenta(1, undefined)).toBeNull();
    expect(claveCuenta(null, null)).toBeNull();
    expect(claveCuenta("", 7)).toBeNull();
  });
});

describe("useCarritoB2BStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useCarritoB2BStore.setState({ porCuenta: {}, avisosRepetir: null });
  });

  it("agregar crea el renglón y suma si el artículo ya estaba", () => {
    estado().agregar(cuenta, 100, 5, 2);
    estado().agregar(cuenta, 100, 5, 3);
    estado().agregar(cuenta, 100, 6, 1);
    expect(estado().porCuenta[cuenta]).toEqual([
      { proveedorId: 100, articuloId: 5, cantidad: 5 },
      { proveedorId: 100, articuloId: 6, cantidad: 1 },
    ]);
  });

  it("guarda solo proveedor, artículo y cantidad (D26)", () => {
    estado().agregar(cuenta, 100, 5, 2);
    expect(Object.keys(estado().porCuenta[cuenta][0]).sort()).toEqual([
      "articuloId",
      "cantidad",
      "proveedorId",
    ]);
  });

  it("un carrito por proveedor: el mismo artículo de dos proveedores no se mezcla", () => {
    estado().agregar(cuenta, 100, 5, 1);
    estado().agregar(cuenta, 200, 5, 4);
    expect(estado().porCuenta[cuenta]).toHaveLength(2);
    estado().vaciarProveedor(cuenta, 100);
    expect(estado().porCuenta[cuenta]).toEqual([{ proveedorId: 200, articuloId: 5, cantidad: 4 }]);
  });

  it("cada cuenta (comercio y usuario) tiene su carrito", () => {
    estado().agregar("1:7", 100, 5, 1);
    estado().agregar("1:8", 100, 5, 9);
    expect(estado().porCuenta["1:7"][0].cantidad).toBe(1);
    expect(estado().porCuenta["1:8"][0].cantidad).toBe(9);
  });

  it("fijarCantidad pisa la cantidad y quitar saca el renglón", () => {
    estado().agregar(cuenta, 100, 5, 2);
    estado().fijarCantidad(cuenta, 100, 5, 12);
    expect(estado().porCuenta[cuenta][0].cantidad).toBe(12);
    estado().quitar(cuenta, 100, 5);
    expect(estado().porCuenta[cuenta]).toEqual([]);
  });

  it("no acepta cantidades que no son enteros positivos y respeta el tope", () => {
    estado().agregar(cuenta, 100, 5, 0);
    estado().agregar(cuenta, 100, 5, -3);
    estado().agregar(cuenta, 100, 5, Number.NaN);
    expect(estado().porCuenta[cuenta] ?? []).toEqual([]);
    estado().agregar(cuenta, 100, 5, 2.9);
    expect(estado().porCuenta[cuenta][0].cantidad).toBe(2);
    estado().fijarCantidad(cuenta, 100, 5, CANTIDAD_MAXIMA_CARRITO + 50);
    expect(estado().porCuenta[cuenta][0].cantidad).toBe(CANTIDAD_MAXIMA_CARRITO);
  });

  it("reemplazarProveedor cambia solo el carrito de ese proveedor", () => {
    estado().agregar(cuenta, 100, 5, 1);
    estado().agregar(cuenta, 200, 9, 2);
    estado().reemplazarProveedor(cuenta, 100, [
      { articuloId: 6, cantidad: 3 },
      { articuloId: 7, cantidad: 0 },
    ]);
    expect(estado().porCuenta[cuenta]).toEqual([
      { proveedorId: 200, articuloId: 9, cantidad: 2 },
      { proveedorId: 100, articuloId: 6, cantidad: 3 },
    ]);
  });

  it("se guarda en localStorage, pero los avisos de repetir no", () => {
    estado().agregar(cuenta, 100, 5, 2);
    estado().setAvisosRepetir({ cuenta, proveedorId: 100, ajustes: ["x"], noDisponibles: [] });
    const guardado = JSON.parse(localStorage.getItem("puntox-carrito-b2b") ?? "{}");
    expect(guardado.state.porCuenta[cuenta]).toEqual([{ proveedorId: 100, articuloId: 5, cantidad: 2 }]);
    expect(guardado.state.avisosRepetir).toBeUndefined();
  });
});
