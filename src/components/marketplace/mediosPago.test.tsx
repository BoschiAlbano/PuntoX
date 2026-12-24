/**
 * El portal y el Marketplace no ofrecen los medios deshabilitados (SPEC-PAGO-001, T8).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RegistrarPagoModal } from "./pedidos/RegistrarPagoModal";
import { PagoRecepcion } from "./recepcion/PagoRecepcion";
import { useMediosPago } from "@/hooks/useMediosPago";
import { mediosDePrueba } from "@/test/mediosPago";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: vi.fn() }));
vi.mock("@/hooks/useRecepcionTienda", () => ({
  useRegistrarPagoPedido: () => ({ mutate, isPending: false }),
}));

const conMedios = (habilitados: number[]) =>
  vi.mocked(useMediosPago).mockReturnValue(mediosDePrueba({ habilitados }) as never);
const valores = () =>
  [...(document.querySelector("select") as HTMLSelectElement).options].map((o) => o.value).filter(Boolean);
const registrarPago = (tipoPago: number) =>
  render(
    <RegistrarPagoModal
      pedidoId={5}
      proveedor="Norte"
      pago={{ monto: 100, tipoPago } as never}
      onClose={vi.fn()}
    />,
  );

beforeEach(() => vi.clearAllMocks());

describe("RegistrarPagoModal", () => {
  it("ofrece los habilitados más el medio con el que cobró el proveedor", () => {
    conMedios([1]);
    registrarPago(3);
    expect(valores()).toEqual(["1", "3"]);
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(mutate.mock.calls[0][0]).toEqual({ monto: 100, formasPago: [{ tipoPago: 3, monto: 100 }] });
  });

  it("si lo sugerido no se puede usar, hay que elegir", () => {
    conMedios([5]);
    registrarPago(2);
    expect(valores()).toEqual(["5"]);
    expect(screen.getByRole("button", { name: "Registrar pago" })).toBeDisabled();
  });
});

describe("PagoRecepcion", () => {
  it("no ofrece los deshabilitados y agrega el primero libre", () => {
    conMedios([1, 5]);
    const onChange = vi.fn();
    render(
      <PagoRecepcion
        formas={[{ tipoPago: 1, monto: "40" }]}
        total={100}
        validacion={{ suma: 40, diferencia: 60, ok: false, error: null }}
        editable
        onChange={onChange}
      />,
    );
    expect(valores().sort()).toEqual(["1", "5"]);
    fireEvent.click(screen.getByRole("button", { name: /Agregar/ }));
    expect(onChange).toHaveBeenCalledWith([
      { tipoPago: 1, monto: "40" },
      { tipoPago: 5, monto: "60" },
    ]);
  });
});
