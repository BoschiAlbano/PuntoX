/**
 * Campo Cantidad / Peso del POS (SPEC-VENT-002, T05).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CantidadInput from "./CantidadInput";
import { useArticuloEnEspera, type EsperaPos } from "./useArticuloEnEspera";
import type { Producto } from "@/lib/validations/producto.schema";

const unidad = {
  Id: 1,
  Descripcion: "Gaseosa",
  TipoVenta: "UNIDAD",
  PrecioCosto: 100,
  PreciosLista: [{ ListaPrecioId: 7, PrecioFinal: 1000 }],
  PromocionesCantidad: [{ EstaActiva: true, Cantidad: 3, DescuentoPorcentaje: 10 }],
} as unknown as Producto;

const queso = {
  Id: 2,
  Descripcion: "Queso cremoso",
  TipoVenta: "PESO",
  PreciosLista: [{ ListaPrecioId: 7, PrecioFinal: 8500 }],
} as unknown as Producto;

const opciones = {
  onAgregar: vi.fn(() => true),
  onBuscarCodigo: vi.fn(),
  onAviso: vi.fn(),
  onVolverAlBuscador: vi.fn(),
};

function montar() {
  const api = {} as { espera: EsperaPos };
  const onKeyDownPadre = vi.fn();
  function Pantalla() {
    api.espera = useArticuloEnEspera(opciones);
    return (
      <div onKeyDown={onKeyDownPadre}>
        <CantidadInput espera={api.espera} listaPrecios={7} />
      </div>
    );
  }
  render(<Pantalla />);
  const campo = () => screen.getByRole("textbox") as HTMLInputElement;
  const recibir = (producto: Producto, extra = {}) =>
    act(async () => api.espera.recibirArticulo({ producto, ...extra }));
  const resumen = () =>
    screen.getByTestId("articulo-en-espera").textContent?.replace(/\s/g, " ");
  return { api, campo, recibir, resumen, onKeyDownPadre };
}

beforeEach(() => vi.clearAllMocks());

describe("CantidadInput", () => {
  it("sin artículo es de solo lectura, pero no está deshabilitado", () => {
    const { campo } = montar();
    expect(campo()).toHaveAttribute("id", "product-quantity-input");
    expect(campo()).toHaveAttribute("readonly");
    expect(campo()).not.toBeDisabled();
    expect(campo()).toHaveAccessibleName("Cantidad");
  });

  it("al empezar una búsqueda toma el foco y deja escribir", async () => {
    const { api, campo } = montar();
    await act(async () => api.espera.empezarBusqueda());
    expect(campo()).toHaveFocus();
    expect(campo()).not.toHaveAttribute("readonly");
    await userEvent.keyboard("3");
    expect(campo()).toHaveValue("3");
  });

  it("UNIDAD: 1 seleccionado, y escribir lo reemplaza", async () => {
    const { campo, recibir } = montar();
    await recibir(unidad);
    expect(campo()).toHaveAccessibleName("Cantidad");
    expect(campo()).toHaveAttribute("inputmode", "numeric");
    expect(campo()).toHaveFocus();
    expect(campo()).toHaveValue("1");
    expect([campo().selectionStart, campo().selectionEnd]).toEqual([0, 1]);

    await userEvent.keyboard("3{Enter}");
    expect(opciones.onAgregar).toHaveBeenCalledWith(unidad, 3, undefined, undefined);
  });

  it("PESO: vacío, con la etiqueta en kilos", async () => {
    const { campo, recibir, resumen } = montar();
    await recibir(queso);
    expect(campo()).toHaveAccessibleName("Peso (kg)");
    expect(campo()).toHaveAttribute("inputmode", "decimal");
    expect(campo()).toHaveValue("");
    expect(resumen()).toContain("Queso cremoso· $8.500,00 / kg· Total —");

    await userEvent.keyboard("0,355");
    expect(resumen()).toContain("Total $3.017,50");
  });

  it("el total usa la lista de precios y la promoción por cantidad", async () => {
    const { recibir, resumen } = montar();
    await recibir(unidad);
    expect(resumen()).toContain("$1.000,00· Total $1.000,00");
    await userEvent.keyboard("3");
    expect(resumen()).toContain("$900,00· Total $2.700,00");
  });

  it("el total respeta el precio especial", async () => {
    const { recibir, resumen } = montar();
    await recibir(unidad, { precioOverride: 350, origenPrecio: "alternativo" });
    await userEvent.keyboard("4");
    expect(resumen()).toContain("$350,00· Total $1.400,00");
  });

  it.each(["Escape", "F2"])("%s descarta y no llega al resto de la pantalla", async (key) => {
    const { campo, recibir, onKeyDownPadre } = montar();
    await recibir(unidad);
    const evento = fireEvent.keyDown(campo(), { key });
    expect(evento).toBe(false); // preventDefault
    expect(onKeyDownPadre).not.toHaveBeenCalled();
    expect(screen.queryByTestId("articulo-en-espera")).toBeNull();
    expect(opciones.onVolverAlBuscador).toHaveBeenCalled();
    expect(opciones.onAgregar).not.toHaveBeenCalled();
  });

  it("F10 avisa que falta confirmar y no llega al resto de la pantalla", async () => {
    const { campo, recibir, onKeyDownPadre } = montar();
    await recibir(unidad);
    expect(fireEvent.keyDown(campo(), { key: "F10" })).toBe(false);
    expect(onKeyDownPadre).not.toHaveBeenCalled();
    expect(opciones.onAviso).toHaveBeenCalledWith(expect.stringContaining("antes de cobrar"));
    expect(screen.getByTestId("articulo-en-espera")).toBeInTheDocument();
  });

  it("Enter no se propaga y la tecla mantenida no repite", async () => {
    const { campo, recibir, onKeyDownPadre } = montar();
    await recibir(unidad);
    fireEvent.keyDown(campo(), { key: "Enter", repeat: true });
    expect(opciones.onAgregar).not.toHaveBeenCalled();
    fireEvent.keyDown(campo(), { key: "Enter" });
    expect(opciones.onAgregar).toHaveBeenCalledTimes(1);
    expect(onKeyDownPadre).not.toHaveBeenCalled();
  });

  it("la cruz descarta el artículo", async () => {
    const { recibir } = montar();
    await recibir(unidad);
    await userEvent.click(screen.getByRole("button", { name: /descartar/i }));
    expect(screen.queryByTestId("articulo-en-espera")).toBeNull();
    expect(opciones.onAgregar).not.toHaveBeenCalled();
  });

  it("si no pasa las reglas, la cantidad queda seleccionada", async () => {
    opciones.onAgregar.mockReturnValueOnce(false);
    const { campo, recibir } = montar();
    await recibir(unidad);
    await userEvent.keyboard("50{Enter}");
    expect(campo()).toHaveValue("50");
    expect([campo().selectionStart, campo().selectionEnd]).toEqual([0, 2]);
  });

  it("A12: con la búsqueda demorada, 3 y Enter agrega 3", async () => {
    const { api, recibir } = montar();
    await act(async () => api.espera.empezarBusqueda());
    await userEvent.keyboard("3{Enter}");
    await recibir(unidad);
    expect(opciones.onAgregar).toHaveBeenCalledWith(unidad, 3, undefined, undefined);
  });
});
