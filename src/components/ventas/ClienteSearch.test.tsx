/**
 * Tests para ClienteSearch: el cliente elegido tiene que llevar su condición
 * IVA, porque el selector de comprobante decide con ella la letra de la
 * factura (Factura A a monotributistas y RI, B al resto).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ClienteSearch from "./ClienteSearch";

// Deuda del cliente que "devuelve" el modal; cada test la ajusta
const deuda = vi.hoisted(() => ({ saldoActual: 0, vencido: 0, diasAtraso: 0 }));

vi.mock("./ClienteSearchModal", () => ({
  default: ({ handleSelect }: any) => (
    <button
      onClick={() =>
        handleSelect({
          id: 7,
          nombre: "Kiosco",
          apellido: "Monotributista",
          dni: "20123456786",
          mail: null,
          direccion: null,
          telefono: "11 5555-1234",
          activarCtaCte: false,
          tieneLimiteCompra: false,
          montoMaximoCtaCte: 0,
          saldoActual: deuda.saldoActual,
          vencido: deuda.vencido,
          diasAtraso: deuda.diasAtraso,
          margenDisponible: null,
          ListaPrecioId: null,
          condicionIvaId: 3,
        })
      }
    >
      elegir
    </button>
  ),
}));

describe("ClienteSearch", () => {
  it("pasa la condición IVA del cliente elegido", () => {
    const onSelect = vi.fn();
    render(<ClienteSearch selected={{ Id: 0, Nombre: "Consumidor Final" }} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("elegir"));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ Id: 7, CondicionIvaId: 3 }),
    );
  });

  it("pasa el teléfono del cliente elegido como Telefono (WhatsApp de la última venta)", () => {
    const onSelect = vi.fn();
    render(<ClienteSearch selected={{ Id: 0, Nombre: "Consumidor Final" }} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("elegir"));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ Id: 7, Telefono: "11 5555-1234" }),
    );
  });

  it("pasa el saldo, lo vencido y los días de atraso al cliente elegido", () => {
    Object.assign(deuda, { saldoActual: 120000, vencido: 85000, diasAtraso: 12 });
    const onSelect = vi.fn();
    render(<ClienteSearch selected={{ Id: 0, Nombre: "Consumidor Final" }} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("elegir"));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        Persona_Cliente: expect.objectContaining({
          SaldoActual: 120000,
          Vencido: 85000,
          DiasAtraso: 12,
        }),
      }),
    );
  });

  it("si la API no manda vencido ni días de atraso, llegan en cero", () => {
    Object.assign(deuda, { saldoActual: 0, vencido: undefined, diasAtraso: undefined });
    const onSelect = vi.fn();
    render(<ClienteSearch selected={{ Id: 0, Nombre: "Consumidor Final" }} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("elegir"));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        Persona_Cliente: expect.objectContaining({ Vencido: 0, DiasAtraso: 0 }),
      }),
    );
  });

  it("al quitar el cliente vuelve a Consumidor Final sin condición", () => {
    const onSelect = vi.fn();
    render(
      <ClienteSearch
        selected={{ Id: 7, Nombre: "Kiosco", Apellido: "Monotributista", Dni: "20123456786" }}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByLabelText("Quitar cliente"));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ Id: 0, CondicionIvaId: null }),
    );
  });
});
