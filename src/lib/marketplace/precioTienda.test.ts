import { describe, expect, it, vi } from "vitest";
import { precioDeFila, preciosDeLista, resolverListaCliente, type DbPrecioTienda } from "./precioTienda";

const lista = (Id: number, Nombre: string, extra: Record<string, boolean> = {}) => ({
  Id,
  Nombre,
  PorDefecto: false,
  EstaEliminado: false,
  ...extra,
});

describe("resolverListaCliente", () => {
  it("usa la lista del cliente si no está dada de baja", () => {
    const r = resolverListaCliente({
      listaCliente: lista(5, "Mayorista"),
      listas: [lista(1, "General", { PorDefecto: true }), lista(5, "Mayorista")],
    });
    expect(r).toEqual({ Id: 5, Nombre: "Mayorista" });
  });

  it("si la del cliente está dada de baja, usa la por defecto", () => {
    const r = resolverListaCliente({
      listaCliente: lista(5, "Mayorista", { EstaEliminado: true }),
      listas: [lista(1, "General", { PorDefecto: true })],
    });
    expect(r).toEqual({ Id: 1, Nombre: "General" });
  });

  it("sin listas devuelve null", () => {
    expect(resolverListaCliente({ listaCliente: null, listas: [] })).toBeNull();
  });

  it("convierte los ids a número", () => {
    const r = resolverListaCliente({ listaCliente: null, listas: [lista(3, "Única")] });
    expect(typeof r?.Id).toBe("number");
  });
});

describe("precioDeFila", () => {
  it("convierte el Decimal de Prisma y redondea a 2 decimales", () => {
    expect(precioDeFila({ PrecioFinal: "10500.00" })).toBe(10500);
    expect(precioDeFila({ PrecioFinal: 1.005 })).toBe(1.01);
  });
});

describe("preciosDeLista", () => {
  it("filtra por comercio y lista y devuelve un mapa por artículo", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { ArticuloId: 10n, PrecioFinal: "10500.00" },
      { ArticuloId: 11n, PrecioFinal: "200" },
    ]);
    const db = { precioLista: { findMany } } as unknown as DbPrecioTienda;

    const precios = await preciosDeLista(db, {
      proveedorTenantId: 7,
      listaId: 2,
      articuloIds: [10, 11, 10, 12],
    });

    expect(precios.get(10)).toBe(10500);
    expect(precios.get(11)).toBe(200);
    expect(precios.has(12)).toBe(false);
    expect(findMany.mock.calls[0][0].where).toEqual({
      TenantId: 7n,
      ListaPrecioId: 2n,
      ArticuloId: { in: [10n, 11n, 12n] },
    });
  });

  it("sin artículos no consulta", async () => {
    const findMany = vi.fn();
    const db = { precioLista: { findMany } } as unknown as DbPrecioTienda;
    expect((await preciosDeLista(db, { proveedorTenantId: 7, listaId: 2, articuloIds: [] })).size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});
