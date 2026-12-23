/**
 * ProductSearch: render, origen del artículo, avisos de búsqueda, búsqueda
 * desde afuera, foco y cámara (SPEC-VENT-002, T04).
 * @vitest-environment jsdom
 */
import React, { createRef } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fetchProductosVentas } from "@/hooks/useProductos";
import type { Producto } from "@/lib/validations/producto.schema";
import ProductSearch, { type ProductSearchHandle } from "./ProductSearch";

const estado = vi.hoisted(() => ({
  configuracion: {} as Record<string, unknown>,
  escanear: null as null | ((codigo: string) => void),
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
  default: (props: {
    isOpen: boolean;
    onClose: () => void;
    onScanSuccess: (codigo: string) => void;
  }) => {
    estado.escanear = props.onScanSuccess;
    return props.isOpen ? (
      <button data-testid="camara" onClick={props.onClose}>
        cerrar cámara
      </button>
    ) : null;
  },
}));

/** Etiqueta con PLU 123 y 0,355 kg (EAN-13 con verificador válido). */
function ean13(primeros12: string): string {
  const suma = primeros12
    .split("")
    .reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${primeros12}${(10 - (suma % 10)) % 10}`;
}
const ETIQUETA = ean13("200012300355");

function producto(datos: Record<string, unknown> = {}): Producto {
  return {
    Id: 1,
    Codigo: 123,
    Descripcion: "Alfajor",
    TipoVenta: "UNIDAD",
    PrecioCosto: 100,
    PreciosLista: [],
    ...datos,
  } as unknown as Producto;
}
const queso = () => producto({ TipoVenta: "PESO", Descripcion: "Queso" });

const pagina = (data: Producto[]) => ({
  data,
  meta: { total: data.length, page: 1, limit: 10, totalPages: 1 },
});

function responder(porTermino: Record<string, Producto[]>) {
  vi.mocked(fetchProductosVentas).mockImplementation(async ({ search = "" }) =>
    pagina(porTermino[search] ?? []),
  );
}

type Props = React.ComponentProps<typeof ProductSearch>;

function montar(props: Partial<Props> = {}) {
  const fns = {
    onProductSelect: vi.fn(),
    onAmbiguousSearch: vi.fn(),
    onSearchStart: vi.fn(),
    onSearchEnd: vi.fn(),
    onScannerClose: vi.fn(),
  };
  const ref = createRef<ProductSearchHandle>();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = (extra: Partial<Props>) => (
    <QueryClientProvider client={queryClient}>
      <ProductSearch ref={ref} {...fns} {...extra} />
      <input data-testid="otro" />
    </QueryClientProvider>
  );
  const { container, rerender } = render(ui(props));
  const input = container.querySelector<HTMLInputElement>(
    "#product-search-input",
  )!;
  const buscar = (termino: string) => {
    fireEvent.change(input, { target: { value: termino } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });
  };
  const abrirCamara = () =>
    fireEvent.click(screen.getByTitle("Escanear con cámara"));
  const camara = (codigo: string) =>
    act(async () => {
      estado.escanear!(codigo);
    });
  const actualizar = (extra: Partial<Props>) =>
    rerender(ui({ ...props, ...extra }));
  return { ...fns, ref, input, buscar, abrirCamara, camara, actualizar };
}

const terminar = (fn: ReturnType<typeof vi.fn>, veces = 1) =>
  waitFor(() => expect(fn).toHaveBeenCalledTimes(veces));

/** Deja correr el requestAnimationFrame del foco. */
const cuadro = () =>
  act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  estado.configuracion = {
    activarBascula: true,
    codigoBascula: "20",
    etiquetaPorPeso: true,
    precioDecimales: 0,
  };
  responder({});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProductSearch", () => {
  it("renderiza sin crash y muestra input de búsqueda", () => {
    montar();
    expect(
      screen.getByPlaceholderText(/escanear|busc|código|barras/i),
    ).toBeInTheDocument();
  });

  describe("origen", () => {
    it.each([
      ["123", "busqueda"],
      ["123*350", "busqueda"],
      [ETIQUETA, "etiqueta"],
    ])("desde el buscador, %s es %s", async (termino, origen) => {
      responder({ "123": [producto()], "00123": [producto()] });
      const { buscar, onProductSelect } = montar();

      buscar(termino);

      await terminar(onProductSelect);
      expect(onProductSelect.mock.calls[0][5]).toBe(origen);
    });

    it.each([
      ["123", "camara"],
      [ETIQUETA, "etiqueta"],
    ])("desde la cámara, %s es %s", async (termino, origen) => {
      responder({ "123": [producto()], "00123": [producto()] });
      const { camara, abrirCamara, onProductSelect, onSearchStart } = montar();
      abrirCamara();

      await camara(termino);

      await terminar(onProductSelect);
      expect(onProductSelect.mock.calls[0][5]).toBe(origen);
      expect(onSearchStart).toHaveBeenCalledWith(true);
    });
  });

  describe("inicio y fin de búsqueda", () => {
    const porTermino = {
      "123": [producto()],
      "00123": [producto()],
      "55": [producto({ Codigo: 550 }), producto({ Id: 2, Codigo: 551 })],
      queso: [queso()],
    };

    it.each([
      ["123", "encontrado"],
      ["123*350", "encontrado"],
      [ETIQUETA, "encontrado"],
      ["55", "varios"],
      ["queso", "varios"],
      ["999", "ninguno"],
      ["nada", "ninguno"],
      ["999*350", "ninguno"],
      ["123*0", "error"],
      [ETIQUETA.slice(0, 12) + ((Number(ETIQUETA[12]) + 1) % 10), "error"],
    ])("%s termina en %s, con un solo aviso", async (termino, resultado) => {
      responder(porTermino);
      const { buscar, onSearchStart, onSearchEnd } = montar();

      buscar(termino);

      expect(onSearchStart).toHaveBeenCalledTimes(1);
      expect(onSearchStart).toHaveBeenCalledWith(false);
      await terminar(onSearchEnd);
      await cuadro();
      expect(onSearchStart).toHaveBeenCalledTimes(1);
      expect(onSearchEnd.mock.calls).toEqual([[resultado]]);
    });

    it("báscula desactivada termina en error", async () => {
      estado.configuracion.activarBascula = false;
      const { buscar, onSearchStart, onSearchEnd } = montar();

      buscar(ETIQUETA);

      await terminar(onSearchEnd);
      expect(onSearchStart).toHaveBeenCalledTimes(1);
      expect(onSearchEnd.mock.calls).toEqual([["error"]]);
    });

    it.each(["123", "123*350", "queso", ETIQUETA])(
      "error de red en %s: avisa el fin una vez",
      async (termino) => {
        vi.mocked(fetchProductosVentas).mockRejectedValue(new Error("red"));
        const { buscar, onSearchStart, onSearchEnd, onProductSelect } =
          montar();

        buscar(termino);

        await terminar(onSearchEnd);
        expect(onSearchStart).toHaveBeenCalledTimes(1);
        expect(onSearchEnd.mock.calls).toEqual([["error"]]);
        expect(onProductSelect).not.toHaveBeenCalled();
      },
    );

    it("el artículo se informa antes del fin", async () => {
      responder(porTermino);
      const { buscar, onProductSelect, onSearchEnd } = montar();

      buscar("123");

      await terminar(onSearchEnd);
      expect(onProductSelect.mock.invocationCallOrder[0]).toBeLessThan(
        onSearchEnd.mock.invocationCallOrder[0],
      );
    });

    it("con el término vacío no avisa", () => {
      const { buscar, onSearchStart, onSearchEnd } = montar();

      buscar("   ");

      expect(onSearchStart).not.toHaveBeenCalled();
      expect(onSearchEnd).not.toHaveBeenCalled();
    });
  });

  describe("desde afuera", () => {
    it("buscar() recorre el mismo camino que Enter", async () => {
      responder({ "123": [producto()] });
      const { ref, onProductSelect, onSearchEnd } = montar();

      await act(() => ref.current!.buscar("123"));

      expect(onProductSelect.mock.calls[0][5]).toBe("busqueda");
      expect(onSearchEnd.mock.calls).toEqual([["encontrado"]]);
    });

    it("se puede encadenar dentro de onSearchEnd", async () => {
      responder({ "1": [producto({ Codigo: 1 })], "2": [producto({ Id: 2 })] });
      const { ref, actualizar, onProductSelect, onSearchStart } = montar();
      const fin = vi.fn();
      actualizar({
        onSearchEnd: (resultado) => {
          fin(resultado);
          if (fin.mock.calls.length === 1) ref.current!.buscar("2");
        },
      });

      await act(() => ref.current!.buscar("1"));

      await terminar(fin, 2);
      expect(onSearchStart).toHaveBeenCalledTimes(2);
      expect(onProductSelect).toHaveBeenCalledTimes(2);
    });

    it("la búsqueda encadenada usa las funciones del último render", async () => {
      responder({ "1": [producto({ Codigo: 1 })], "2": [producto({ Id: 2 })] });
      const { ref, actualizar } = montar();
      const nueva = vi.fn();
      const vieja = vi.fn(() => actualizar({ onProductSelect: nueva }));
      let encadenado = false;
      actualizar({ onProductSelect: vieja });
      const onSearchEnd = () => {
        if (encadenado) return;
        encadenado = true;
        ref.current!.buscar("2");
      };
      actualizar({ onProductSelect: vieja, onSearchEnd });

      await act(() => ref.current!.buscar("1"));

      await terminar(nueva);
      expect(vieja).toHaveBeenCalledTimes(1);
    });
  });

  describe("foco", () => {
    it("sin controlaFoco, al elegir vuelve al buscador", async () => {
      responder({ "123": [producto()] });
      const { ref, input } = montar();
      screen.getByTestId("otro").focus();

      await act(() => ref.current!.buscar("123"));

      expect(input).toHaveFocus();
    });

    it("con controlaFoco no toca el foco", async () => {
      responder({ "123": [producto()] });
      const { ref, input } = montar({ controlaFoco: true });
      await cuadro();
      expect(input).toHaveFocus();
      screen.getByTestId("otro").focus();

      await act(() => ref.current!.buscar("123"));
      await cuadro();

      expect(screen.getByTestId("otro")).toHaveFocus();
    });

    it("enfocar() lleva el foco al buscador", () => {
      const { ref, input } = montar({ controlaFoco: true });
      screen.getByTestId("otro").focus();

      act(() => ref.current!.enfocar());

      expect(input).toHaveFocus();
    });

    it.each([false, true])(
      "al cerrar la cámara con controlaFoco=%s",
      async (controlaFoco) => {
        const { input, abrirCamara, onScannerClose } = montar({ controlaFoco });
        abrirCamara();
        screen.getByTestId("otro").focus();

        fireEvent.click(screen.getByTestId("camara"));
        await cuadro();

        expect(onScannerClose).toHaveBeenCalledTimes(controlaFoco ? 1 : 0);
        expect(document.activeElement === input).toBe(!controlaFoco);
      },
    );
  });

  describe("cámara", () => {
    it.each([
      {
        caso: "PESO con controlaFoco",
        p: queso(),
        controla: true,
        cierra: true,
      },
      {
        caso: "UNIDAD con controlaFoco",
        p: producto(),
        controla: true,
        cierra: false,
      },
      {
        caso: "PESO sin controlaFoco",
        p: queso(),
        controla: false,
        cierra: false,
      },
    ])("$caso: cierra=$cierra", async ({ p, controla, cierra }) => {
      responder({ "123": [p] });
      const { abrirCamara, camara, onProductSelect, onScannerClose } = montar({
        controlaFoco: controla,
      });
      abrirCamara();

      await camara("123");
      await terminar(onProductSelect);
      await cuadro();

      expect(screen.queryByTestId("camara") === null).toBe(cierra);
      expect(onScannerClose).toHaveBeenCalledTimes(cierra ? 1 : 0);
    });

    it("una etiqueta de un PESO no cierra la cámara", async () => {
      responder({ "00123": [queso()] });
      const { abrirCamara, camara, onProductSelect } = montar({
        controlaFoco: true,
      });
      abrirCamara();

      await camara(ETIQUETA);
      await terminar(onProductSelect);

      expect(screen.getByTestId("camara")).toBeInTheDocument();
    });
  });
});
