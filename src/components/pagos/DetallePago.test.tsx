/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DetallePago } from "./DetallePago";
import { detalleUtil, lineaParaEnviar } from "./usePagoNuevo";

const catalogos = {
  tarjetas: [{ id: 9, nombre: "Visa" }],
  plataformas: [{ id: 4, nombre: "Payway" }],
};
const montar = (tipoPago: number | null, cambios = {}, onCambio = vi.fn()) => {
  render(<DetallePago tipoPago={tipoPago} detalle={{}} onCambio={onCambio} {...catalogos} {...cambios} />);
  return onCambio;
};

describe("DetallePago", () => {
  it.each([1, 3, 4, null])("con el medio %s no muestra nada", (medio) => {
    montar(medio);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("Transferencia solo ofrece la plataforma, y nada si no hay ninguna", () => {
    montar(5);
    fireEvent.click(screen.getByRole("button", { name: "Agregar plataforma" }));
    expect(screen.getAllByText("Plataforma").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Cupón")).toBeNull();
    expect(screen.queryByRole("group", { name: "Crédito o débito" })).toBeNull();
  });

  it("Transferencia sin plataformas cargadas no muestra nada", () => {
    montar(5, { plataformas: [] });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("las cuotas aparecen solo con crédito", () => {
    montar(2, { detalle: { tipoTarjeta: "DEBITO" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar detalle" }));
    expect(screen.queryByLabelText("Cuotas")).toBeNull();
    expect(screen.getByLabelText("Cupón")).toBeInTheDocument();
  });

  it("conserva lo ya cargado al cambiar un dato", () => {
    const onCambio = montar(2, { detalle: { cuponPago: "A-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Crédito" }));
    expect(onCambio).toHaveBeenCalledWith({ cuponPago: "A-1", tipoTarjeta: "CREDITO" });
  });
});

describe("detalleUtil", () => {
  const todo = {
    tipoTarjeta: "CREDITO" as const,
    tarjetaId: 9,
    cuponPago: " A-1 ",
    cantidadCuotas: 3,
    plataformaPagoId: 4,
  };

  it("deja solo lo que corresponde a cada medio", () => {
    expect(detalleUtil(2, todo)).toEqual({ ...todo, cuponPago: "A-1" });
    expect(detalleUtil(5, todo)).toEqual({ plataformaPagoId: 4 });
    expect(detalleUtil(1, todo)).toEqual({});
  });

  it("no manda campos vacíos ni ajenos a la línea", () => {
    const guardada = { tipoPago: 2, monto: 5, tipoTarjeta: "DEBITO", cuponPago: "", numeroTarjeta: "x" };
    expect(lineaParaEnviar(guardada as never)).toEqual({ tipoPago: 2, monto: 5, tipoTarjeta: "DEBITO" });
  });
});
