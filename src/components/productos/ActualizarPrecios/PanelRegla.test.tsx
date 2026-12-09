/**
 * Tests de los textos de PanelRegla (SPEC-COR-001, A27, D2):
 * sobre listas se modifica el % de ganancia; el monto fijo son puntos.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PanelRegla } from "./PanelRegla";
import type { ReglaActualizacion } from "@/hooks/useActualizarPrecios";

function renderPanel(regla: Partial<ReglaActualizacion> = {}, setRegla = vi.fn()) {
  const completa: ReglaActualizacion = {
    objetivo: "todas_las_listas",
    listaPrecioId: null,
    tipo: "incremento_porcentaje",
    valor: 10,
    redondear: false,
    redondeoTipo: "none",
    ...regla,
  };
  render(
    <PanelRegla
      regla={completa}
      setRegla={setRegla}
      listas={[{ Id: 1, Nombre: "Minorista" }]}
      previewModo={false}
      previewEstaActualizada={false}
      onGenerarPreview={vi.fn()}
      onLimpiarPreview={vi.fn()}
      onAplicar={vi.fn()}
      isApplying={false}
      seleccionadosCount={0}
    />,
  );
  return { setRegla };
}

describe("PanelRegla - textos de A27", () => {
  it("todas las listas: la descripción del objetivo habla del % de ganancia", () => {
    renderPanel({ objetivo: "todas_las_listas" });
    expect(
      screen.getByText(/Modifica el % de ganancia de todas las listas/i),
    ).toBeInTheDocument();
  });

  it("lista específica: la descripción del objetivo habla del % de ganancia de una lista", () => {
    renderPanel({ objetivo: "lista_especifica", listaPrecioId: 1 });
    expect(
      screen.getByText(/Modifica el % de ganancia de una sola lista/i),
    ).toBeInTheDocument();
  });

  it("costo: la descripción habla del costo y del markup, no del % de ganancia", () => {
    renderPanel({ objetivo: "costo" });
    expect(
      screen.getByText(/Modifica el costo y recalcula cada lista con su markup/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/sobre la ganancia actual/i)).not.toBeInTheDocument();
  });

  it("listas + porcentaje: 'sobre la ganancia actual' con el ejemplo 20% -> 22%", () => {
    renderPanel({ objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 });
    const texto = screen.getByText(/sobre la ganancia actual de la lista/i);
    expect(texto).toHaveTextContent("+10%");
    expect(texto).toHaveTextContent("20% de ganancia con +10% pasa a 22%");
    expect(texto).toHaveTextContent("recalcula desde el costo");
  });

  it("listas + descuento porcentual: usa el signo menos", () => {
    renderPanel({ objetivo: "todas_las_listas", tipo: "decremento_porcentaje", valor: 10 });
    expect(screen.getByText(/sobre la ganancia actual de la lista/i)).toHaveTextContent("-10%");
  });

  it("listas + monto fijo: el campo se llama 'Puntos de ganancia' y la descripción habla de puntos", () => {
    renderPanel({ objetivo: "todas_las_listas", tipo: "incremento_fijo", valor: 5 });
    expect(screen.getAllByText("Puntos de ganancia").length).toBeGreaterThan(0);
    const texto = screen.getByText(/puntos de ganancia \(ej:/i);
    expect(texto).toHaveTextContent("+5 puntos de ganancia");
    expect(texto).toHaveTextContent("20% de ganancia con +5 pasa a 25%");
  });

  it("lista específica + monto fijo: también habla de puntos de ganancia", () => {
    renderPanel({ objetivo: "lista_especifica", listaPrecioId: 1, tipo: "decremento_fijo", valor: 5 });
    expect(screen.getByText(/puntos de ganancia \(ej:/i)).toHaveTextContent("-5 puntos de ganancia");
  });

  it("costo + monto fijo: el campo se llama 'Monto' y habla del precio de costo", () => {
    renderPanel({ objetivo: "costo", tipo: "incremento_fijo", valor: 50 });
    expect(screen.getAllByText("Monto").length).toBeGreaterThan(0);
    expect(screen.queryByText("Puntos de ganancia")).not.toBeInTheDocument();
    expect(screen.getByText("Se aplicara +50$ sobre el precio de costo")).toBeInTheDocument();
  });

  it("costo + porcentaje: describe el ajuste sobre el precio de costo", () => {
    renderPanel({ objetivo: "costo", tipo: "incremento_porcentaje", valor: 10 });
    expect(screen.getByText("Se aplicara +10% sobre el precio de costo")).toBeInTheDocument();
  });

  it("cambiar el objetivo resetea la lista elegida", () => {
    const { setRegla } = renderPanel({ objetivo: "lista_especifica", listaPrecioId: 1 });
    fireEvent.click(screen.getByRole("button", { name: /Precio de costo/i }));
    expect(setRegla).toHaveBeenCalledWith(
      expect.objectContaining({ objetivo: "costo", listaPrecioId: null }),
    );
  });
});
