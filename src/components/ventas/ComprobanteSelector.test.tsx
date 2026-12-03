/**
 * ComprobanteSelector: la letra de la factura sale de la condición de IVA del
 * comercio y del cliente (RG 5003: un RI le hace Factura A a un monotributista).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/test/render";
import ComprobanteSelector from "./ComprobanteSelector";

const CONDICIONES = [
  { id: 1, descripcion: "Responsable Inscripto" },
  { id: 2, descripcion: "Monotributista" },
  { id: 3, descripcion: "Consumidor Final" },
];

describe("ComprobanteSelector", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => CONDICIONES,
    } as Response);
  });
  afterEach(() => vi.restoreAllMocks());

  it("comercio RI y cliente monotributista: pasa de Factura B a Factura A", async () => {
    const setTipo = vi.fn();
    renderWithQueryClient(
      <ComprobanteSelector
        tipoComprobante={2}
        setTipoComprobante={setTipo}
        clienteCondicionIvaId={2}
        configuracionCondicionIvaId={1}
      />,
    );
    await waitFor(() => expect(setTipo).toHaveBeenCalledWith(1));
  });

  it("comercio RI y consumidor final: pasa de Factura A a Factura B", async () => {
    const setTipo = vi.fn();
    renderWithQueryClient(
      <ComprobanteSelector
        tipoComprobante={1}
        setTipoComprobante={setTipo}
        clienteCondicionIvaId={3}
        configuracionCondicionIvaId={1}
      />,
    );
    await waitFor(() => expect(setTipo).toHaveBeenCalledWith(2));
  });

  it("no toca un presupuesto", async () => {
    const setTipo = vi.fn();
    renderWithQueryClient(
      <ComprobanteSelector
        tipoComprobante={4}
        setTipoComprobante={setTipo}
        clienteCondicionIvaId={2}
        configuracionCondicionIvaId={1}
      />,
    );
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(setTipo).not.toHaveBeenCalled();
  });

  it("comercio monotributista: siempre Factura C", async () => {
    const setTipo = vi.fn();
    renderWithQueryClient(
      <ComprobanteSelector
        tipoComprobante={2}
        setTipoComprobante={setTipo}
        clienteCondicionIvaId={1}
        configuracionCondicionIvaId={2}
      />,
    );
    await waitFor(() => expect(setTipo).toHaveBeenCalledWith(3));
  });
});
