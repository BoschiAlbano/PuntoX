/**
 * Tests para productoAdapter y productoListAdapter.
 */
import { describe, it, expect } from "vitest";
import { productoAdapter, productoListAdapter } from "./producto.adapter";

describe("productoAdapter", () => {
  it("adapta un objeto de API al formato Producto", () => {
    const apiData = {
      Id: 1,
      MarcaId: 2,
      RubroId: 3,
      UnidadMedidaId: 1,
      IvaId: 1,
      Codigo: 100,
      CodigoBarra: "789123",
      Descripcion: "Producto Test",
      PrecioCosto: "50",
      PreciosLista: [
        { ListaPrecioId: "1", PorcentajeGanancia: "10", PrecioFinal: "100.5" },
      ],
      Stock: 25,
    };
    const result = productoAdapter(apiData);
    expect(result.Id).toBe(1);
    expect(result.Descripcion).toBe("Producto Test");
    expect(result.PrecioCosto).toBe(50);
    expect(result.PreciosLista).toEqual([
      { ListaPrecioId: 1, PorcentajeGanancia: 10, PrecioFinal: 100.5, ListaPrecio: undefined },
    ]);
    expect(result.Stock).toBe(25);
    expect(result.CodigoBarra).toBe("789123");
  });

  it("maneja valores nulos o undefined", () => {
    const result = productoAdapter({ Id: 1 });
    expect(result.CodigoBarra).toBe("");
    expect(result.Descripcion).toBe("");
    expect(result.Stock).toBe(0);
    expect(result.PrecioCosto).toBe(0);
    expect(result.PreciosLista).toEqual([]);
  });
});

describe("productoListAdapter", () => {
  it("adapta un array de productos", () => {
    const apiData = [{ Id: 1, Descripcion: "A" }, { Id: 2, Descripcion: "B" }];
    const result = productoListAdapter(apiData);
    expect(result).toHaveLength(2);
    expect(result[0].Id).toBe(1);
    expect(result[1].Id).toBe(2);
  });

  it("retorna array vacío cuando no es array", () => {
    expect(productoListAdapter(null as any)).toEqual([]);
    expect(productoListAdapter(undefined as any)).toEqual([]);
    expect(productoListAdapter({} as any)).toEqual([]);
  });
});

describe("productoAdapter: reservas (SPEC-PROV-005)", () => {
  it("pasa CantidadReservada y Disponible cuando la API los manda", () => {
    const result = productoAdapter({
      Id: 1,
      Stock: 10,
      CantidadReservada: "3",
      Disponible: 7,
    });
    expect(result.CantidadReservada).toBe(3);
    expect(result.Disponible).toBe(7);
  });

  it("sin esos campos no los agrega (R9)", () => {
    const result = productoAdapter({ Id: 1, Stock: 10 });
    expect("CantidadReservada" in result).toBe(false);
    expect("Disponible" in result).toBe(false);
  });
});
