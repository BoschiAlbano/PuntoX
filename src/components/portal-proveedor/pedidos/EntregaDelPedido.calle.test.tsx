/**
 * La entrega marcada desde el teléfono, en el detalle del pedido (SPEC-CALLE-003 D6).
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { EntregaDelPedido } from "./EntregaDelPedido";

const eventos = [
  { id: 1, fecha: "2026-12-29T12:00:00.000Z", accion: "ENTREGAR", usuario: "Pedro", detalle: null, repartoId: 15 },
] as never;

describe("EntregaDelPedido", () => {
  it("dice quién la marcó desde la calle y muestra la foto o la firma", () => {
    render(
      <EntregaDelPedido
        eventos={eventos}
        pendientes={[]}
        enLaCalle={{ por: "Pedro", fecha: "2026-12-29T12:00:00.000Z", foto: "https://fotos.example/f" }}
      />,
    );
    expect(screen.getByTestId("entrega-resultado")).toHaveTextContent("Marcada por Pedro desde la calle");
    expect(screen.getByRole("link", { name: "Ver foto o firma" })).toHaveAttribute("href", "https://fotos.example/f");
  });

  it("una marcada en la oficina no dice nada", () => {
    render(<EntregaDelPedido eventos={eventos} pendientes={[]} />);
    expect(screen.queryByText(/desde la calle/)).toBeNull();
  });
});
