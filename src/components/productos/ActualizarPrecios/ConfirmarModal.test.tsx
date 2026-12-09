/**
 * Tests de los textos de ConfirmarModal (SPEC-COR-001, A27, D2).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConfirmarModal } from "./ConfirmarModal";
import type { ReglaActualizacion } from "@/hooks/useActualizarPrecios";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual("@heroui/react");
  return {
    ...actual,
    Modal: ({ children, isOpen }: any) =>
      isOpen ? <div data-testid="modal">{children}</div> : null,
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

function renderModal(
  regla: Partial<ReglaActualizacion> = {},
  extra: { onConfirm?: () => void; onClose?: () => void; count?: number } = {},
) {
  const completa: ReglaActualizacion = {
    objetivo: "todas_las_listas",
    listaPrecioId: null,
    tipo: "incremento_porcentaje",
    valor: 10,
    redondear: false,
    redondeoTipo: "none",
    ...regla,
  };
  const onConfirm = extra.onConfirm ?? vi.fn();
  const onClose = extra.onClose ?? vi.fn();
  render(
    <ConfirmarModal
      isOpen
      onClose={onClose}
      onConfirm={onConfirm}
      regla={completa}
      count={extra.count ?? 3}
      isApplying={false}
    />,
  );
  return { onConfirm, onClose };
}

describe("ConfirmarModal - textos de A27", () => {
  it("muestra la cantidad de artículos", () => {
    renderModal({}, { count: 7 });
    expect(screen.getByText("7 artículos")).toBeInTheDocument();
  });

  it("listas: dice que se modifica el % de ganancia de todas las listas y que se omiten los artículos sin costo", () => {
    renderModal({ objetivo: "todas_las_listas" });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el % de ganancia de todas sus listas de precio activas");
    expect(p).toHaveTextContent("el precio final se recalcula desde el costo");
    expect(p).toHaveTextContent("Los artículos sin precio de costo se omiten.");
  });

  it("lista específica: habla del % de ganancia de la lista elegida y omite los artículos sin costo", () => {
    renderModal({ objetivo: "lista_especifica", listaPrecioId: 1 });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el % de ganancia de la lista elegida");
    expect(p).toHaveTextContent("Los artículos sin precio de costo se omiten.");
  });

  it("costo: habla del precio de costo y NO dice que se omiten artículos sin costo", () => {
    renderModal({ objetivo: "costo" });
    const p = screen.getByText(/Estás por actualizar/i);
    expect(p).toHaveTextContent("el precio de costo");
    expect(p).toHaveTextContent("con su markup");
    expect(p).not.toHaveTextContent("sin precio de costo se omiten");
    expect(p).not.toHaveTextContent("% de ganancia");
  });

  it("listas + porcentaje: tipo 'incremento en % sobre la ganancia actual' y valor en %", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "incremento_porcentaje", valor: 10 });
    expect(screen.getByText("incremento en % sobre la ganancia actual")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
  });

  it("listas + descuento porcentual: 'descuento en % sobre la ganancia actual'", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "decremento_porcentaje", valor: 10 });
    expect(screen.getByText("descuento en % sobre la ganancia actual")).toBeInTheDocument();
  });

  it("listas + monto fijo: 'suma de puntos de ganancia' y valor en puntos", () => {
    renderModal({ objetivo: "todas_las_listas", tipo: "incremento_fijo", valor: 5 });
    expect(screen.getByText("suma de puntos de ganancia")).toBeInTheDocument();
    expect(screen.getByText("5 pts")).toBeInTheDocument();
  });

  it("listas + descuento fijo: 'resta de puntos de ganancia'", () => {
    renderModal({ objetivo: "lista_especifica", listaPrecioId: 1, tipo: "decremento_fijo", valor: 5 });
    expect(screen.getByText("resta de puntos de ganancia")).toBeInTheDocument();
    expect(screen.getByText("5 pts")).toBeInTheDocument();
  });

  it("costo + monto fijo: 'incremento fijo' y valor en pesos", () => {
    renderModal({ objetivo: "costo", tipo: "incremento_fijo", valor: 50 });
    expect(screen.getByText("incremento fijo")).toBeInTheDocument();
    expect(screen.getByText("$50")).toBeInTheDocument();
    expect(screen.queryByText(/puntos de ganancia/i)).not.toBeInTheDocument();
  });

  it("costo + porcentaje: 'incremento en porcentaje' (sin hablar de ganancia)", () => {
    renderModal({ objetivo: "costo", tipo: "incremento_porcentaje", valor: 10 });
    expect(screen.getByText("incremento en porcentaje")).toBeInTheDocument();
    expect(screen.queryByText(/sobre la ganancia actual/i)).not.toBeInTheDocument();
  });

  it("muestra el redondeo solo cuando está activo", () => {
    renderModal({ redondear: true, redondeoTipo: "ceil_99" });
    expect(screen.getByText(/Ceil \$99/)).toBeInTheDocument();
  });

  it("no muestra la fila de redondeo si está desactivado", () => {
    renderModal({ redondear: false });
    expect(screen.queryByText("Redondeo:")).not.toBeInTheDocument();
  });

  it("los botones llaman a onConfirm y onClose", () => {
    const { onConfirm, onClose } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar y Aplicar/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
