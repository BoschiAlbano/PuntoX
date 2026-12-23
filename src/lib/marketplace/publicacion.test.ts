/**
 * Reglas de publicación (SPEC-PROV-004: R4, R5, D12, D15).
 */
import { describe, it, expect } from "vitest";
import {
  avisosDePublicacion,
  listaParaCliente,
  motivoNoPublicable,
  validarCantidades,
  type ListaPrecioBase,
} from "./publicacion";

const articulo = { EstaEliminado: false, TipoVenta: "UNIDAD", EsCombo: false };

describe("motivoNoPublicable (R4)", () => {
  it("un artículo activo, por unidad y sin combo se puede publicar", () => {
    expect(motivoNoPublicable(articulo)).toBeNull();
  });

  it("por peso: solo por unidad", () => {
    expect(motivoNoPublicable({ ...articulo, TipoVenta: "PESO" })).toBe(
      "Por ahora solo se publican artículos por unidad",
    );
  });

  it("combo: solo por unidad", () => {
    expect(motivoNoPublicable({ ...articulo, EsCombo: true })).toBe(
      "Por ahora solo se publican artículos por unidad",
    );
  });

  it("dado de baja", () => {
    expect(motivoNoPublicable({ ...articulo, EstaEliminado: true })).toBe(
      "El artículo está dado de baja",
    );
  });

  it("dado de baja gana sobre peso o combo", () => {
    expect(
      motivoNoPublicable({ EstaEliminado: true, TipoVenta: "PESO", EsCombo: true }),
    ).toBe("El artículo está dado de baja");
  });

  it("null o undefined: no existe (también si es de otro comercio)", () => {
    expect(motivoNoPublicable(null)).toBe("El artículo no existe");
    expect(motivoNoPublicable(undefined)).toBe("El artículo no existe");
  });
});

describe("validarCantidades (R5)", () => {
  it("acepta mínimo múltiplo del múltiplo", () => {
    expect(validarCantidades({ cantidadMinima: 2, multiploVenta: 2 })).toBeNull();
    expect(validarCantidades({ cantidadMinima: 6, multiploVenta: 3 })).toBeNull();
    expect(validarCantidades({ cantidadMinima: 1, multiploVenta: 1 })).toBeNull();
  });

  it("mínimo 3 con múltiplo 2 se rechaza", () => {
    expect(validarCantidades({ cantidadMinima: 3, multiploVenta: 2 })).toBe(
      "La cantidad mínima tiene que ser múltiplo de 2",
    );
  });

  it("los bordes 1 y 100.000 son válidos", () => {
    expect(validarCantidades({ cantidadMinima: 100_000, multiploVenta: 100_000 })).toBeNull();
    expect(validarCantidades({ cantidadMinima: 100_000, multiploVenta: 1 })).toBeNull();
  });

  it.each([0, -1, 100_001, 1.5, Number.NaN])("mínimo %s fuera de rango", (minimo) => {
    expect(validarCantidades({ cantidadMinima: minimo, multiploVenta: 1 })).toMatch(
      /cantidad mínima.*entre 1 y 100\.000/,
    );
  });

  it.each([0, -2, 100_001, 2.5])("múltiplo %s fuera de rango", (multiplo) => {
    expect(validarCantidades({ cantidadMinima: 1, multiploVenta: multiplo })).toMatch(
      /múltiplo de venta.*entre 1 y 100\.000/,
    );
  });
});

describe("listaParaCliente (D12)", () => {
  const lista = (
    Id: number,
    Nombre: string,
    extra: Partial<ListaPrecioBase> = {},
  ): ListaPrecioBase => ({ Id, Nombre, PorDefecto: false, EstaEliminado: false, ...extra });

  it("usa la lista del cliente si no está eliminada", () => {
    const mayorista = lista(2, "Mayorista");
    const resultado = listaParaCliente({
      listaCliente: mayorista,
      listas: [lista(1, "General", { PorDefecto: true }), mayorista],
    });
    expect(resultado).toBe(mayorista);
  });

  it("si la lista del cliente está eliminada, usa la por defecto", () => {
    const porDefecto = lista(1, "General", { PorDefecto: true });
    const resultado = listaParaCliente({
      listaCliente: lista(2, "Mayorista", { EstaEliminado: true }),
      listas: [porDefecto, lista(2, "Mayorista", { EstaEliminado: true })],
    });
    expect(resultado).toBe(porDefecto);
  });

  it("sin lista del cliente, usa la por defecto", () => {
    const porDefecto = lista(3, "Zeta", { PorDefecto: true });
    expect(listaParaCliente({ listaCliente: null, listas: [lista(1, "Alfa"), porDefecto] })).toBe(
      porDefecto,
    );
  });

  it("ignora una por defecto que está eliminada", () => {
    const alfa = lista(1, "Alfa");
    const resultado = listaParaCliente({
      listaCliente: null,
      listas: [lista(2, "Beta", { PorDefecto: true, EstaEliminado: true }), alfa],
    });
    expect(resultado).toBe(alfa);
  });

  it("sin ninguna por defecto, la primera no eliminada por nombre", () => {
    const alfa = lista(5, "alfa");
    const resultado = listaParaCliente({
      listaCliente: null,
      listas: [lista(1, "Zeta"), lista(2, "Beta"), alfa, lista(3, "Aaa", { EstaEliminado: true })],
    });
    expect(resultado).toBe(alfa);
  });

  it("el orden por nombre no distingue mayúsculas ni tildes", () => {
    const resultado = listaParaCliente({
      listaCliente: null,
      listas: [lista(1, "Minorista"), lista(2, "Ágil"), lista(3, "Beta")],
    });
    expect(resultado?.Nombre).toBe("Ágil");
  });

  it("con el mismo nombre desempata por id (estable)", () => {
    const resultado = listaParaCliente({
      listaCliente: null,
      listas: [lista(10, "Igual"), lista(9, "Igual")],
    });
    expect(resultado?.Id).toBe(9);
  });

  it("sin listas o con todas eliminadas, null", () => {
    expect(listaParaCliente({ listaCliente: null, listas: [] })).toBeNull();
    expect(
      listaParaCliente({
        listaCliente: null,
        listas: [lista(1, "Vieja", { EstaEliminado: true })],
      }),
    ).toBeNull();
  });

  it("no muta la lista que recibe", () => {
    const listas = [lista(1, "Zeta"), lista(2, "Alfa")];
    listaParaCliente({ listaCliente: null, listas });
    expect(listas.map((l) => l.Id)).toEqual([1, 2]);
  });
});

describe("avisosDePublicacion (D12, D15)", () => {
  const mayorista = { Id: 2, Nombre: "Mayorista" };
  const general = { Id: 1, Nombre: "General" };

  it("sin avisos si tiene precio en todas las listas controladas", () => {
    expect(
      avisosDePublicacion({
        articulo,
        listasControladas: [general, mayorista],
        listasConPrecio: [1, 2],
        hayListas: true,
      }),
    ).toEqual([]);
  });

  it("un aviso por cada lista sin precio", () => {
    const avisos = avisosDePublicacion({
      articulo,
      listasControladas: [general, mayorista],
      listasConPrecio: [1],
      hayListas: true,
    });
    expect(avisos).toEqual([
      { tipo: "SIN_PRECIO", texto: "Sin precio en la lista Mayorista", listaId: 2 },
    ]);
  });

  it("varias listas sin precio dan varios avisos", () => {
    const avisos = avisosDePublicacion({
      articulo,
      listasControladas: [general, mayorista],
      listasConPrecio: [],
      hayListas: true,
    });
    expect(avisos.map((a) => a.texto)).toEqual([
      "Sin precio en la lista General",
      "Sin precio en la lista Mayorista",
    ]);
  });

  it("compara los ids como texto (bigint, número o string)", () => {
    const avisos = avisosDePublicacion({
      articulo,
      listasControladas: [{ Id: BigInt(2), Nombre: "Mayorista" }],
      listasConPrecio: new Set(["2"]),
      hayListas: true,
    });
    expect(avisos).toEqual([]);
  });

  it("artículo dado de baja", () => {
    const avisos = avisosDePublicacion({
      articulo: { ...articulo, EstaEliminado: true },
      listasControladas: [],
      listasConPrecio: [],
      hayListas: true,
    });
    expect(avisos).toEqual([{ tipo: "DADO_DE_BAJA", texto: "Artículo dado de baja" }]);
  });

  it("artículo que pasó a ser por peso o combo", () => {
    const peso = avisosDePublicacion({
      articulo: { ...articulo, TipoVenta: "PESO" },
      listasControladas: [],
      listasConPrecio: [],
      hayListas: true,
    });
    const combo = avisosDePublicacion({
      articulo: { ...articulo, EsCombo: true },
      listasControladas: [],
      listasConPrecio: [],
      hayListas: true,
    });
    expect(peso).toEqual([
      { tipo: "NO_PUBLICABLE", texto: "Por ahora solo se publican artículos por unidad" },
    ]);
    expect(combo[0]?.tipo).toBe("NO_PUBLICABLE");
  });

  it("sin listas: solo el aviso de que no tiene listas, no uno por lista", () => {
    const avisos = avisosDePublicacion({
      articulo,
      listasControladas: [general],
      listasConPrecio: [],
      hayListas: false,
    });
    expect(avisos).toEqual([{ tipo: "SIN_LISTAS", texto: "No tenés listas de precios" }]);
  });

  it("junta avisos de distinto tipo", () => {
    const avisos = avisosDePublicacion({
      articulo: { ...articulo, EstaEliminado: true },
      listasControladas: [mayorista],
      listasConPrecio: [],
      hayListas: true,
    });
    expect(avisos.map((a) => a.tipo)).toEqual(["DADO_DE_BAJA", "SIN_PRECIO"]);
  });
});
