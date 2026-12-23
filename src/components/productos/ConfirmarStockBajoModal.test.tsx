/**
 * Aviso D15 (SPEC-PROV-005): stock por debajo de lo reservado, con "Confirmar".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ConfirmarStockBajoModal, {
  leerStockBajoComprometido,
} from "./ConfirmarStockBajoModal";

describe("leerStockBajoComprometido", () => {
  it("reconoce el 400 STOCK_BAJO_COMPROMETIDO del servidor", () => {
    expect(
      leerStockBajoComprometido({
        error: {
          code: "STOCK_BAJO_COMPROMETIDO",
          message: "Hay 8 reservadas para pedidos: el stock quedaría por debajo",
          details: { reservado: 8 },
        },
      }),
    ).toEqual({
      reservado: 8,
      mensaje: "Hay 8 reservadas para pedidos: el stock quedaría por debajo",
    });
  });

  it("ignora otros errores", () => {
    expect(leerStockBajoComprometido({ error: { code: "VALIDATION_ERROR", message: "x" } })).toBeNull();
    expect(leerStockBajoComprometido({ error: "texto" })).toBeNull();
    expect(leerStockBajoComprometido(null)).toBeNull();
    expect(leerStockBajoComprometido(new Error("boom"))).toBeNull();
  });
});

describe("ConfirmarStockBajoModal", () => {
  const aviso = {
    reservado: 8,
    mensaje: "Hay 8 reservadas para pedidos: el stock quedaría por debajo",
  };

  it("muestra el mensaje del servidor y confirma", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmarStockBajoModal isOpen aviso={aviso} onConfirm={onConfirm} onClose={vi.fn()} />,
    );
    expect(screen.getByText(aviso.mensaje)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("Cancelar cierra sin confirmar", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmarStockBajoModal isOpen aviso={aviso} onConfirm={onConfirm} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("cerrado no muestra nada", () => {
    render(
      <ConfirmarStockBajoModal isOpen={false} aviso={null} onConfirm={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
  });
});
