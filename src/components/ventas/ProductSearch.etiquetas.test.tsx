/**
 * SPEC-VENT-002 (T01): caracterización de las etiquetas de balanza y del buscador.
 * Usa el parseScaleBarcode real. Se verifican los primeros 5 argumentos de
 * onProductSelect, para tolerar argumentos que se agreguen al final.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { addToast } from "@heroui/react";
import { fetchProductosVentas } from "@/hooks/useProductos";
import { useVentaStore } from "@/store/ventaStore";
import type { Producto } from "@/lib/validations/producto.schema";
import ProductSearch from "./ProductSearch";

const estado = vi.hoisted(() => ({
  configuracion: {} as Record<string, unknown>,
}));

vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ configuracion: estado.configuracion }),
}));
vi.mock("@/hooks/useProductos", () => ({
  fetchProductosVentas: vi.fn(),
}));
vi.mock("@heroui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@heroui/react")>()),
  addToast: vi.fn(),
}));
vi.mock("./CameraScannerModal", () => ({
  default: () => null,
}));

const PREFIJO = "20";

/** EAN-13 con dígito verificador válido (módulo 10). */
function ean13(primeros12: string): string {
  const suma = primeros12
    .split("")
    .reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${primeros12}${(10 - (suma % 10)) % 10}`;
}

/** Etiqueta de balanza: prefijo + PLU (5) + valor (5) + verificador. */
function etiqueta(plu: number, valor: number): string {
  return ean13(
    `${PREFIJO}${String(plu).padStart(5, "0")}${String(valor).padStart(5, "0")}`,
  );
}

function producto(datos: Record<string, unknown> = {}): Producto {
  return {
    Id: 1,
    Codigo: 123,
    Descripcion: "Queso cremoso",
    TipoVenta: "PESO",
    PrecioCosto: 5000,
    PreciosLista: [
      { ListaPrecioId: 1, PorcentajeGanancia: 0, PrecioFinal: 8500 },
      { ListaPrecioId: 2, PorcentajeGanancia: 0, PrecioFinal: 10000 },
    ],
    ...datos,
  } as unknown as Producto;
}

const unidad = (datos: Record<string, unknown> = {}) =>
  producto({ TipoVenta: "UNIDAD", Descripcion: "Alfajor", ...datos });

/** Cada término de búsqueda devuelve sus artículos; el resto, nada. */
function responder(porTermino: Record<string, Producto[]>) {
  vi.mocked(fetchProductosVentas).mockImplementation(async ({ search = "" }) => ({
    data: porTermino[search] ?? [],
    meta: { total: 0, page: 1, limit: 10, totalPages: 0 },
  }));
}

function montar() {
  const onProductSelect = vi.fn();
  const onAmbiguousSearch = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <ProductSearch
        onProductSelect={onProductSelect}
        onAmbiguousSearch={onAmbiguousSearch}
      />
    </QueryClientProvider>,
  );
  const input = container.querySelector<HTMLInputElement>(
    "#product-search-input",
  )!;
  const buscar = (termino: string) => {
    fireEvent.change(input, { target: { value: termino } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
  };
  return { input, buscar, onProductSelect, onAmbiguousSearch };
}

/** Espera la selección y devuelve los primeros 5 argumentos. */
async function seleccion(onProductSelect: ReturnType<typeof vi.fn>) {
  await waitFor(() => expect(onProductSelect).toHaveBeenCalledTimes(1));
  return onProductSelect.mock.calls[0].slice(0, 5);
}

async function aviso(datos: Record<string, unknown>) {
  await waitFor(() =>
    expect(addToast).toHaveBeenCalledWith(expect.objectContaining(datos)),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  estado.configuracion = {
    activarBascula: true,
    codigoBascula: PREFIJO,
    etiquetaPorPeso: true,
    precioDecimales: 0,
  };
  useVentaStore.setState({ listaPrecios: 1 });
  responder({});
});

afterEach(cleanup);

describe("ProductSearch: etiquetas de balanza", () => {
  describe("etiqueta con peso", () => {
    it("un PESO entra con los kilos de la etiqueta, marcado como de balanza", async () => {
      const queso = producto();
      responder({ "00123": [queso] });
      const { buscar, input, onProductSelect, onAmbiguousSearch } = montar();

      buscar(etiqueta(123, 355));

      expect(await seleccion(onProductSelect)).toEqual([
        queso,
        0.355,
        undefined,
        undefined,
        true,
      ]);
      expect(onAmbiguousSearch).not.toHaveBeenCalled();
      expect(addToast).not.toHaveBeenCalled();
      await waitFor(() => expect(input.value).toBe(""));
    });

    it("elige el artículo cuyo código coincide con el PLU, no el primero", async () => {
      const otro = producto({ Id: 2, Codigo: 1234 });
      const queso = producto();
      responder({ "00123": [otro, queso] });
      const { buscar, onProductSelect } = montar();

      buscar(etiqueta(123, 1500));

      const [elegido, cantidad] = await seleccion(onProductSelect);
      expect(elegido).toBe(queso);
      expect(cantidad).toBe(1.5);
    });
  });

  describe("etiqueta con precio", () => {
    beforeEach(() => {
      estado.configuracion.etiquetaPorPeso = false;
    });

    it("$3.017 a $8.500/kg son 0,355 kg (precio / precio por kilo, 3 decimales)", async () => {
      const queso = producto();
      responder({ "00123": [queso] });
      const { buscar, onProductSelect } = montar();

      buscar(etiqueta(123, 3017));

      expect(await seleccion(onProductSelect)).toEqual([
        queso,
        0.355,
        undefined,
        undefined,
        true,
      ]);
    });

    it("usa el precio de la lista elegida", async () => {
      useVentaStore.setState({ listaPrecios: 2 });
      responder({ "00123": [producto()] });
      const { buscar, onProductSelect } = montar();

      buscar(etiqueta(123, 3017));

      // 3017 / 10000 = 0,3017
      expect((await seleccion(onProductSelect))[1]).toBe(0.302);
    });

    it("respeta los decimales de precio configurados en el comercio", async () => {
      estado.configuracion.precioDecimales = 2;
      responder({ "00123": [producto()] });
      const { buscar, onProductSelect } = montar();

      buscar(etiqueta(123, 85000)); // $850,00

      expect((await seleccion(onProductSelect))[1]).toBe(0.1);
    });

    it("sin precio en la lista elegida divide por el precio de costo", async () => {
      useVentaStore.setState({ listaPrecios: 99 });
      responder({ "00123": [producto()] });
      const { buscar, onProductSelect } = montar();

      buscar(etiqueta(123, 2500)); // 2500 / 5000

      expect((await seleccion(onProductSelect))[1]).toBe(0.5);
    });
  });

  describe("etiqueta en un UNIDAD", () => {
    it.each([
      { modo: "con peso", porPeso: true, valor: 3, esperado: 3 },
      { modo: "con precio", porPeso: false, valor: 12, esperado: 12 },
      { modo: "con peso y valor 0", porPeso: true, valor: 0, esperado: 1 },
      { modo: "con precio y valor 0", porPeso: false, valor: 0, esperado: 1 },
    ])(
      "$modo ($valor) agrega $esperado unidades",
      async ({ porPeso, valor, esperado }) => {
        estado.configuracion.etiquetaPorPeso = porPeso;
        const alfajor = unidad();
        responder({ "00123": [alfajor] });
        const { buscar, onProductSelect } = montar();

        buscar(etiqueta(123, valor));

        expect(await seleccion(onProductSelect)).toEqual([
          alfajor,
          esperado,
          undefined,
          undefined,
          true,
        ]);
      },
    );
  });

  describe("avisos sin agregar", () => {
    it("báscula desactivada: avisa y no busca ni agrega", async () => {
      estado.configuracion.activarBascula = false;
      responder({ "00123": [producto()] });
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar(etiqueta(123, 355));

      await aviso({
        title: "Báscula desactivada",
        description:
          "Se detectó un código de báscula, pero la función está desactivada en la configuración.",
        color: "warning",
      });
      expect(fetchProductosVentas).not.toHaveBeenCalled();
      expect(onProductSelect).not.toHaveBeenCalled();
      expect(onAmbiguousSearch).not.toHaveBeenCalled();
    });

    it("dígito verificador inválido: avisa y no busca ni agrega", async () => {
      responder({ "00123": [producto()] });
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();
      const valida = etiqueta(123, 355);
      const invalida = `${valida.slice(0, 12)}${(Number(valida[12]) + 1) % 10}`;

      buscar(invalida);

      await aviso({
        title: "Error al leer código",
        description: "No se pudo leer el código de báscula.",
        color: "danger",
      });
      expect(fetchProductosVentas).not.toHaveBeenCalled();
      expect(onProductSelect).not.toHaveBeenCalled();
      expect(onAmbiguousSearch).not.toHaveBeenCalled();
    });
  });

  describe("código que no existe como etiqueta", () => {
    it("PLU inexistente: sigue con la búsqueda normal del código completo", async () => {
      const codigo = etiqueta(999, 355);
      const articulo = unidad({ Codigo: 5 });
      responder({ [codigo]: [articulo] });
      const { buscar, onProductSelect } = montar();

      buscar(codigo);

      expect(await seleccion(onProductSelect)).toEqual([
        articulo,
        1,
        undefined,
        undefined,
        undefined,
      ]);
    });

    it("sin coincidencias de ningún tipo: muestra el panel vacío y no agrega", async () => {
      const codigo = etiqueta(999, 355);
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar(codigo);

      await waitFor(() =>
        expect(onAmbiguousSearch).toHaveBeenCalledWith([], codigo),
      );
      expect(onProductSelect).not.toHaveBeenCalled();
    });

    it("EAN-13 sin el prefijo de balanza: búsqueda normal, sin marca de balanza", async () => {
      const codigo = ean13("779012345678");
      const articulo = unidad();
      responder({ [codigo]: [articulo] });
      const { buscar, onProductSelect } = montar();

      buscar(codigo);

      expect(await seleccion(onProductSelect)).toEqual([
        articulo,
        1,
        undefined,
        undefined,
        undefined,
      ]);
      expect(addToast).not.toHaveBeenCalled();
    });
  });
});

describe("ProductSearch: búsqueda", () => {
  describe("código*precio", () => {
    it("agrega una unidad con el precio especial", async () => {
      const articulo = unidad({ Codigo: 2 });
      responder({ "2": [unidad({ Id: 9, Codigo: 22 }), articulo] });
      const { buscar, input, onProductSelect } = montar();

      buscar("2*350");

      expect(await seleccion(onProductSelect)).toEqual([
        articulo,
        1,
        350,
        "alternativo",
        undefined,
      ]);
      await waitFor(() => expect(input.value).toBe(""));
    });

    it("acepta precio con punto decimal", async () => {
      responder({ "2": [unidad({ Codigo: 2 })] });
      const { buscar, onProductSelect } = montar();

      buscar("2*350.5");

      expect((await seleccion(onProductSelect))[2]).toBe(350.5);
    });

    it("precio 0: avisa y no busca ni agrega", async () => {
      const { buscar, onProductSelect } = montar();

      buscar("2*0");

      await aviso({ title: "Precio inválido", color: "warning" });
      expect(fetchProductosVentas).not.toHaveBeenCalled();
      expect(onProductSelect).not.toHaveBeenCalled();
    });

    it("sin artículo con ese código exacto: avisa y no agrega", async () => {
      responder({ "2": [unidad({ Codigo: 22 })] });
      const { buscar, onProductSelect } = montar();

      buscar("2*350");

      await aviso({
        title: "Producto no encontrado",
        description: "No se encontró un producto con código 2.",
      });
      expect(onProductSelect).not.toHaveBeenCalled();
    });
  });

  describe("código exacto", () => {
    it("un único resultado entra con cantidad 1", async () => {
      const articulo = unidad();
      responder({ "123": [articulo] });
      const { buscar, input, onProductSelect, onAmbiguousSearch } = montar();

      buscar("123");

      expect(await seleccion(onProductSelect)).toEqual([
        articulo,
        1,
        undefined,
        undefined,
        undefined,
      ]);
      expect(onAmbiguousSearch).not.toHaveBeenCalled();
      await waitFor(() => expect(input.value).toBe(""));
    });

    it("entre varios resultados elige el del código exacto", async () => {
      const exacto = unidad();
      responder({ "123": [unidad({ Id: 2, Codigo: 1230 }), exacto] });
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar("123");

      expect((await seleccion(onProductSelect))[0]).toBe(exacto);
      expect(onAmbiguousSearch).not.toHaveBeenCalled();
    });
  });

  describe("varios resultados", () => {
    it("numérico sin código exacto: van al panel y no se agrega", async () => {
      const resultados = [
        unidad({ Id: 2, Codigo: 1230 }),
        unidad({ Id: 3, Codigo: 1231 }),
      ];
      responder({ "123": resultados });
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar("123");

      await waitFor(() =>
        expect(onAmbiguousSearch).toHaveBeenCalledWith(resultados, "123"),
      );
      expect(onProductSelect).not.toHaveBeenCalled();
    });

    it("búsqueda por nombre: van al panel aunque sea uno solo", async () => {
      const resultados = [producto()];
      responder({ queso: resultados });
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar("queso");

      await waitFor(() =>
        expect(onAmbiguousSearch).toHaveBeenCalledWith(resultados, "queso"),
      );
      expect(onProductSelect).not.toHaveBeenCalled();
    });
  });

  describe("ningún resultado", () => {
    it.each(["123", "inexistente"])(
      "'%s' muestra el panel vacío y no agrega",
      async (termino) => {
        const { buscar, input, onProductSelect, onAmbiguousSearch } = montar();

        buscar(termino);

        await waitFor(() =>
          expect(onAmbiguousSearch).toHaveBeenCalledWith([], termino),
        );
        expect(onProductSelect).not.toHaveBeenCalled();
        await waitFor(() => expect(input.value).toBe(""));
      },
    );

    it("Enter con el buscador vacío abre el panel sin consultar", async () => {
      const { buscar, onProductSelect, onAmbiguousSearch } = montar();

      buscar("");

      await waitFor(() =>
        expect(onAmbiguousSearch).toHaveBeenCalledWith([], ""),
      );
      expect(fetchProductosVentas).not.toHaveBeenCalled();
      expect(onProductSelect).not.toHaveBeenCalled();
    });
  });
});
