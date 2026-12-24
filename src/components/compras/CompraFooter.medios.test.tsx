/**
 * Medios de pago en la compra (SPEC-PAGO-001, T8), con el store real.
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { addToast } from "@heroui/react";
import CompraFooter from "./CompraFooter";
import { useMediosPago } from "@/hooks/useMediosPago";
import { useCompraStore } from "@/store/useCompraStore";
import { mediosDePrueba } from "@/test/mediosPago";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: vi.fn() }));
vi.mock("@/hooks/useRealizarCompra", () => ({ useRealizarCompra: () => ({ mutate, isPending: false }) }));
vi.mock("@/hooks/useCaja", () => ({
  useCaja: () => ({ cajaActual: { Id: 1, MontoInicial: 100000 }, abrirCaja: vi.fn(), isLoading: false }),
}));
vi.mock("./ProveedorSearchModal", () => ({ default: () => null }));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<object>("@heroui/react")),
  addToast: vi.fn(),
}));

const items = [{ Id: 1, Codigo: 1, Descripcion: "Yerba", cantidad: 1, precio: 1000, costo: 1000, subtotal: 1000 }];
const montar = () =>
  render(<CompraFooter subtotal={1000} total={1000} items={items} handleLimpiar={vi.fn()} />);
const conMedios = (cambios = {}) =>
  vi.mocked(useMediosPago).mockReturnValue(mediosDePrueba(cambios) as never);
const selector = () => document.querySelector("select") as HTMLSelectElement;
const ofrecidos = () => [...selector().options].map((o) => o.value).filter(Boolean);
const elegir = (m: number) => fireEvent.change(selector(), { target: { value: String(m) } });
const agregar = (monto?: string) => {
  if (monto) fireEvent.change(screen.getByLabelText("Monto"), { target: { value: monto } });
  fireEvent.click(screen.getByLabelText("Agregar pago"));
};
const pagos = () => useCompraStore.getState().pagos;
const avisos = () => vi.mocked(addToast).mock.calls.map(([t]) => t.description);

beforeEach(() => {
  vi.clearAllMocks();
  useCompraStore.setState({ pagos: [], proveedor: { Id: 3, RazonSocial: "Norte" } as never });
  conMedios();
});

describe("CompraFooter: medios de pago", () => {
  it("Tarjeta pide crédito o débito", () => {
    montar();
    elegir(2);
    agregar();
    expect(pagos()).toEqual([]);
    expect(avisos()).toEqual(["Indicá si la tarjeta es de crédito o de débito"]);
    fireEvent.click(screen.getByRole("button", { name: "Débito" }));
    agregar();
    expect(pagos()).toEqual([{ tipoPago: 2, monto: 1000, tipoTarjeta: "DEBITO" }]);
  });

  it("propone el medio por defecto de compras y admite repetirlo", () => {
    conMedios({ porDefecto: { venta: 1, compra: 5 } });
    montar();
    expect(selector().value).toBe("5");
    agregar("300");
    elegir(5);
    agregar("700");
    expect(pagos().map((p) => [p.tipoPago, p.monto])).toEqual([[5, 300], [5, 700]]);
  });

  it("no ofrece los deshabilitados", () => {
    conMedios({ habilitados: [1, 2, 4] });
    montar();
    expect(ofrecidos()).toEqual(["1", "2", "4"]);
  });

  it("sin proveedor no ofrece la cuenta corriente", () => {
    useCompraStore.setState({ proveedor: null });
    montar();
    expect(ofrecidos()).toEqual(["1", "2", "5", "3"]);
  });

  it("un pago guardado con tarjeta sin especificar se completa antes de confirmar", () => {
    useCompraStore.setState({ pagos: [{ tipoPago: 2, monto: 1000 }] });
    montar();
    const confirmar = screen.getByRole("button", { name: /confirmar|registrar|finalizar/i });
    fireEvent.click(confirmar);
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Crédito" }));
    fireEvent.click(confirmar);
    expect(mutate.mock.calls[0][0].formasPago).toEqual([
      { tipoPago: 2, monto: 1000, tipoTarjeta: "CREDITO" },
    ]);
  });
});
