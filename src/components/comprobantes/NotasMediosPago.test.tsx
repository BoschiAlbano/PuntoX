/**
 * Medios de pago en las notas (SPEC-PAGO-001, T8, PD9): la de crédito ofrece también los
 * deshabilitados, porque devuelve plata ya cobrada; la de débito, no.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NotaCreditoModal from "./NotaCreditoModal";
import NotaDebitoModal from "./NotaDebitoModal";
import { useMediosPago } from "@/hooks/useMediosPago";
import { mediosDePrueba } from "@/test/mediosPago";

vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: vi.fn() }));
// La política tiene su propio test (NotasPolitica.test.tsx): acá, un comercio automático
vi.mock("@/hooks/usePoliticaAutorizacion", () => ({
  usePoliticaAutorizacion: () => ({
    cargando: false, ofrecer: false, solicitarArca: undefined, plazoReferencia: null,
    elegir: vi.fn(), actualizar: vi.fn(), limpiar: vi.fn(),
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const pedido = vi.fn();
const conMedios = (habilitados: number[]) =>
  vi.mocked(useMediosPago).mockReturnValue(mediosDePrueba({ habilitados }) as never);
const montar = (nodo: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{nodo}</QueryClientProvider>);

const factura = {
  id: 120,
  numero: 120,
  tipoComprobante: 2,
  subtotal: 500,
  descuento: 0,
  lineas: [
    { detalleId: 7, articuloId: 3, codigo: "A1", descripcion: "Coca Cola", cantidad: 5, precio: 100, subtotal: 500, iva: 21, costo: 250 },
  ],
};
const notaCredito = () =>
  montar(
    <NotaCreditoModal
      isOpen
      onClose={vi.fn()}
      factura={factura}
      disponibles={{ 7: 3 }}
      clienteNombre="Kiosco López"
      clienteEsConsumidorFinal={false}
      cobradaEnCtaCte={false}
    />,
  );
const notaDebito = (clienteCtaCteHabilitada = false) =>
  montar(
    <NotaDebitoModal
      isOpen
      onClose={vi.fn()}
      factura={{ id: 120, numero: 120, letra: "B" }}
      clienteNombre="Kiosco López"
      clienteCtaCteHabilitada={clienteCtaCteHabilitada}
    />,
  );
const opciones = () => screen.queryAllByRole("radio").map((r) => (r as HTMLInputElement).value);

beforeEach(() => {
  pedido.mockReset().mockResolvedValue({ ok: false, json: async () => ({ error: "corte" }) });
  vi.stubGlobal("fetch", pedido);
});
afterEach(() => vi.unstubAllGlobals());

describe("Nota de Crédito", () => {
  it("con tarjeta pide el subtipo y lo manda", async () => {
    conMedios([1]);
    notaCredito();
    // Transferencia y Tarjeta siguen aunque estén deshabilitadas
    expect(opciones()).toEqual(expect.arrayContaining(["1", "2", "5"]));
    fireEvent.click(screen.getByRole("radio", { name: /Tarjeta/ }));
    const emitir = screen.getByRole("button", { name: /^Emitir/ });
    expect(emitir).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Débito" }));
    expect(emitir).toBeEnabled();
    fireEvent.click(emitir);
    await waitFor(() => expect(pedido).toHaveBeenCalled());
    expect(JSON.parse(pedido.mock.calls[0][1].body)).toMatchObject({ tipoPago: 2, tipoTarjeta: "DEBITO" });
  });

  it("con otro medio no manda subtipo", async () => {
    conMedios([1, 2]);
    notaCredito();
    fireEvent.click(screen.getByRole("radio", { name: /Tarjeta/ }));
    fireEvent.click(screen.getByRole("button", { name: "Débito" }));
    fireEvent.click(screen.getByRole("radio", { name: /Efectivo/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Emitir/ }));
    await waitFor(() => expect(pedido).toHaveBeenCalled());
    expect(JSON.parse(pedido.mock.calls[0][1].body)).not.toHaveProperty("tipoTarjeta");
  });
});

describe("Nota de Débito", () => {
  it("ofrece solo los habilitados", () => {
    conMedios([1, 2]);
    notaDebito(true);
    expect(opciones()).toEqual(["1"]);
  });

  it("si el medio de siempre está deshabilitado, hay que elegir otro", () => {
    conMedios([5]);
    notaDebito();
    const emitir = screen.getByRole("button", { name: /^Emitir/ });
    expect(emitir).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Transferencia" }));
    expect(emitir).toBeEnabled();
  });

  it("sin ninguno habilitado, lo explica", () => {
    conMedios([2]);
    notaDebito();
    expect(opciones()).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent(/Ningún medio de pago habilitado/);
  });
});
