/**
 * Estados del artículo en espera (SPEC-VENT-002, T05).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useArticuloEnEspera } from "./useArticuloEnEspera";
import type { Producto } from "@/lib/validations/producto.schema";

const unidad = { Id: 1, Descripcion: "Gaseosa", TipoVenta: "UNIDAD" } as Producto;
const otro = { Id: 2, Descripcion: "Galletas", TipoVenta: "UNIDAD" } as Producto;
const peso = { Id: 3, Descripcion: "Queso", TipoVenta: "PESO" } as Producto;

const C1 = "7790000000011";
const C2 = "7790000000028";

const opciones = {
  onAgregar: vi.fn(() => true),
  onBuscarCodigo: vi.fn(),
  onAviso: vi.fn(),
  onVolverAlBuscador: vi.fn(),
};

function montar() {
  const { result } = renderHook(() => useArticuloEnEspera(opciones));
  /** Ejecuta las acciones y deja correr lo diferido. */
  const hacer = async (fn: (e: typeof result.current) => void) => {
    await act(async () => fn(result.current));
  };
  /** Escribe en el campo y presiona Enter. */
  const enter = (texto?: string) =>
    hacer((e) => {
      if (texto !== undefined) e.setTexto(texto);
      e.confirmar();
    });
  const recibir = (producto: Producto, extra = {}) =>
    hacer((e) => e.recibirArticulo({ producto, ...extra }));
  return { result, hacer, enter, recibir };
}

const agregados = () =>
  opciones.onAgregar.mock.calls.map((c: unknown[]) => [(c[0] as Producto).Id, c[1]]);

beforeEach(() => {
  vi.clearAllMocks();
  opciones.onAgregar.mockReturnValue(true);
});

describe("useArticuloEnEspera", () => {
  it("UNIDAD: espera con 1; Enter agrega, limpia y vuelve al buscador (A1)", async () => {
    const { result, enter, recibir } = montar();
    await recibir(unidad);
    expect(result.current.fase).toBe("en_espera");
    expect(result.current.texto).toBe("1");
    expect(result.current.foco.seleccionar).toBe(true);
    expect(opciones.onAgregar).not.toHaveBeenCalled();

    await enter();
    expect(agregados()).toEqual([[1, 1]]);
    expect(result.current.fase).toBe("vacio");
    expect(result.current.texto).toBe("");
    expect(opciones.onVolverAlBuscador).toHaveBeenCalled();
  });

  it("PESO: espera vacío y acepta coma o punto (A3)", async () => {
    for (const texto of ["0,355", "0.355"]) {
      vi.clearAllMocks();
      const { result, enter, recibir } = montar();
      await recibir(peso);
      expect(result.current.texto).toBe("");
      await enter(texto);
      expect(agregados()).toEqual([[3, 0.355]]);
    }
  });

  it("conserva el precio especial (A6)", async () => {
    const { enter, recibir } = montar();
    await recibir(unidad, { precioOverride: 350, origenPrecio: "alternativo" });
    await enter("4");
    expect(opciones.onAgregar).toHaveBeenCalledWith(unidad, 4, 350, "alternativo");
  });

  it("cantidad inválida: avisa y sigue en espera (A4)", async () => {
    const casos: [Producto, string][] = [
      [unidad, "1,5"],
      [peso, "0"],
      [peso, ""],
      [peso, "1,2345"],
    ];
    for (const [producto, texto] of casos) {
      vi.clearAllMocks();
      const { result, enter, recibir } = montar();
      await recibir(producto);
      await enter(texto);
      expect(opciones.onAgregar).not.toHaveBeenCalled();
      expect(opciones.onAviso).toHaveBeenCalledTimes(1);
      expect(result.current.fase).toBe("en_espera");
    }
  });

  it("si no pasa las reglas, sigue en espera con la cantidad seleccionada (A10)", async () => {
    opciones.onAgregar.mockReturnValue(false);
    const { result, enter, recibir } = montar();
    await recibir(unidad);
    const antes = result.current.foco.n;
    await enter("50");
    expect(result.current.fase).toBe("en_espera");
    expect(result.current.texto).toBe("50");
    expect(result.current.foco).toEqual({ n: antes + 1, seleccionar: true });
  });

  it("dos Enter seguidos no agregan dos veces", async () => {
    const { hacer, recibir } = montar();
    await recibir(unidad);
    await hacer((e) => {
      e.confirmar();
      e.confirmar();
    });
    expect(opciones.onAgregar).toHaveBeenCalledTimes(1);
  });

  describe("Enter anticipado (A12)", () => {
    it("aplica la cantidad escrita cuando llega el artículo", async () => {
      const { result, hacer, enter, recibir } = montar();
      await hacer((e) => e.empezarBusqueda());
      expect(result.current.fase).toBe("buscando");
      await enter("3");
      await enter(); // un Enter de más no suma otra
      expect(opciones.onAgregar).not.toHaveBeenCalled();

      await recibir(unidad);
      await hacer((e) => e.terminarBusqueda("directo")); // fin tardío: no hace nada
      expect(agregados()).toEqual([[1, 3]]);
      expect(result.current.fase).toBe("vacio");
    });

    it("lo escrito sin Enter queda en el campo, sin seleccionar", async () => {
      const { result, hacer, recibir } = montar();
      await hacer((e) => {
        e.empezarBusqueda();
        e.setTexto("3");
      });
      await recibir(unidad);
      expect(result.current.texto).toBe("3");
      expect(result.current.foco.seleccionar).toBe(false);
    });

    it("con un Enter vacío agrega 1", async () => {
      const { hacer, enter, recibir } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter();
      await recibir(unidad);
      expect(agregados()).toEqual([[1, 1]]);
    });

    it.each(["varios", "ninguno", "error"] as const)(
      "con resultado %s descarta la cantidad y vuelve al buscador (R6)",
      async (resultado) => {
        const { result, hacer, enter } = montar();
        await hacer((e) => e.empezarBusqueda());
        await enter("3");
        await hacer((e) => e.terminarBusqueda(resultado));
        expect(result.current.fase).toBe("vacio");
        expect(result.current.texto).toBe("");
        expect(opciones.onAgregar).not.toHaveBeenCalled();
        expect(opciones.onVolverAlBuscador).toHaveBeenCalled();
      },
    );
  });

  describe("escaneo en cadena (R4)", () => {
    it("UNIDAD en espera: agrega 1 y busca el código (A7)", async () => {
      const { result, enter, recibir } = montar();
      await recibir(unidad);
      await enter(C1);
      expect(agregados()).toEqual([[1, 1]]);
      expect(opciones.onBuscarCodigo).toHaveBeenCalledWith(C1);
      expect(result.current.fase).toBe("buscando");

      await recibir(otro);
      await enter();
      expect(agregados()).toEqual([[1, 1], [2, 1]]);
    });

    it("los códigos leídos durante una búsqueda se procesan en orden", async () => {
      const { result, hacer, enter, recibir } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter(C1);
      await enter(C2);

      await recibir(unidad);
      expect(agregados()).toEqual([[1, 1]]);
      expect(opciones.onBuscarCodigo.mock.calls).toEqual([[C1]]);

      await recibir(otro);
      await recibir(unidad);
      expect(agregados()).toEqual([[1, 1], [2, 1]]);
      expect(opciones.onBuscarCodigo.mock.calls).toEqual([[C1], [C2]]);
      expect(result.current.fase).toBe("en_espera");
    });

    it("el código no se busca antes de que el buscador termine", async () => {
      const { hacer, enter } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter(C1);
      await hacer((e) => {
        e.recibirArticulo({ producto: unidad });
        expect(opciones.onBuscarCodigo).not.toHaveBeenCalled();
        e.terminarBusqueda("directo");
      });
      expect(opciones.onBuscarCodigo.mock.calls).toEqual([[C1]]);
    });

    it("PESO en espera: avisa que falta el peso y no agrega (A8)", async () => {
      const { result, enter, recibir } = montar();
      await recibir(peso);
      await enter(C1);
      expect(opciones.onAgregar).not.toHaveBeenCalled();
      expect(opciones.onBuscarCodigo).not.toHaveBeenCalled();
      expect(opciones.onAviso).toHaveBeenCalledWith(
        expect.stringContaining("Falta el peso"),
      );
      expect(result.current.articulo?.producto).toBe(peso);
      expect(result.current.texto).toBe("");
    });

    it("si aparece un PESO, vacía la cola y avisa los códigos", async () => {
      const { hacer, enter, recibir } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter(C1);
      await enter(C2);
      await recibir(peso);
      expect(opciones.onBuscarCodigo).not.toHaveBeenCalled();
      expect(opciones.onAviso).toHaveBeenCalledWith(
        expect.stringContaining(`${C1}, ${C2}`),
      );
    });

    it("si falla el stock no busca el código y lo avisa", async () => {
      opciones.onAgregar.mockReturnValue(false);
      const { result, enter, recibir } = montar();
      await recibir(unidad);
      await enter(C1);
      expect(opciones.onBuscarCodigo).not.toHaveBeenCalled();
      expect(opciones.onAviso).toHaveBeenCalledWith(expect.stringContaining(C1));
      expect(result.current.fase).toBe("en_espera");
      expect(result.current.texto).toBe("1");
    });

    it("sin resultado, avisa los códigos que quedaban", async () => {
      const { hacer, enter } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter(C1);
      await hacer((e) => e.terminarBusqueda("ninguno"));
      expect(opciones.onBuscarCodigo).not.toHaveBeenCalled();
      expect(opciones.onAviso).toHaveBeenCalledWith(expect.stringContaining(C1));
    });

    it("una etiqueta que entra directo sigue con la cola", async () => {
      const { result, hacer, enter } = montar();
      await hacer((e) => e.empezarBusqueda());
      await enter(C1);
      await hacer((e) => e.terminarBusqueda("directo"));
      expect(opciones.onBuscarCodigo).toHaveBeenCalledWith(C1);
      expect(result.current.fase).toBe("buscando");
    });

    it("no pierde un código a medio leer cuando entra una etiqueta", async () => {
      const { result, hacer, enter } = montar();
      await hacer((e) => {
        e.empezarBusqueda();
        e.setTexto("77900");
      });
      await hacer((e) => e.terminarBusqueda("directo"));
      expect(result.current.texto).toBe("77900");
      expect(opciones.onVolverAlBuscador).not.toHaveBeenCalled();
      await enter(C1);
      expect(opciones.onBuscarCodigo).toHaveBeenCalledWith(C1);
    });
  });

  describe("búsqueda desde el buscador con uno en espera", () => {
    it("otro artículo lo reemplaza y avisa cuál se descartó (R11)", async () => {
      const { result, hacer, recibir } = montar();
      await recibir(unidad);
      await hacer((e) => e.empezarBusqueda());
      await recibir(otro);
      expect(result.current.articulo?.producto).toBe(otro);
      expect(opciones.onAviso).toHaveBeenCalledWith('Se descartó "Gaseosa".');
      expect(opciones.onAgregar).not.toHaveBeenCalled();
    });

    it.each(["directo", "varios", "ninguno", "error"] as const)(
      "con resultado %s el que esperaba sigue, con su cantidad",
      async (resultado) => {
        const { result, hacer, recibir } = montar();
        await recibir(unidad);
        await hacer((e) => {
          e.setTexto("5");
          e.empezarBusqueda();
        });
        await hacer((e) => e.terminarBusqueda(resultado));
        expect(result.current.fase).toBe("en_espera");
        expect(result.current.articulo?.producto).toBe(unidad);
        expect(result.current.texto).toBe("5");
      },
    );
  });

  it("descartar limpia y vuelve al buscador (A11)", async () => {
    const { result, hacer, recibir } = montar();
    await recibir(unidad);
    await hacer((e) => e.descartar());
    expect(result.current.fase).toBe("vacio");
    expect(opciones.onVolverAlBuscador).toHaveBeenCalled();
    expect(opciones.onAgregar).not.toHaveBeenCalled();
  });

  it("descartar durante una búsqueda ignora la respuesta", async () => {
    const { result, hacer, recibir } = montar();
    await hacer((e) => e.empezarBusqueda());
    await hacer((e) => e.descartar());
    await recibir(unidad);
    await hacer((e) => e.terminarBusqueda("directo"));
    expect(result.current.fase).toBe("vacio");

    await recibir(otro); // la siguiente selección ya entra
    expect(result.current.fase).toBe("en_espera");
  });
});
