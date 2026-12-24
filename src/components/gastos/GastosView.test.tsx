/**
 * Medios de pago al cargar y editar un gasto (SPEC-PAGO-001, T8).
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { addToast } from "@heroui/react";
import GastosView from "./GastosView";
import { useMediosPago } from "@/hooks/useMediosPago";
import { mediosDePrueba } from "@/test/mediosPago";

const { agregarGasto, editarGasto, gastos } = vi.hoisted(() => ({
  agregarGasto: vi.fn(),
  editarGasto: vi.fn(),
  gastos: { valor: [] as unknown[] },
}));

vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: vi.fn() }));
vi.mock("@/hooks/useCaja", () => ({
  useCaja: () => ({
    cajaActual: { Id: 1, MontoInicial: 100000, Gasto: gastos.valor },
    isCajaAbierta: true,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useGastos", () => ({
  useGastos: () => ({
    conceptosGasto: [{ Id: 1, Descripcion: "Limpieza" }],
    agregarGasto,
    editarGasto,
    eliminarGasto: vi.fn(),
    agregarConceptoGasto: vi.fn(),
  }),
}));
vi.mock("@/components/caja/ModalAbrirCaja", () => ({ ModalAbrirCaja: () => null }));
vi.mock("@/components/shared/GenericTable", () => ({
  default: ({ data, renderCell, topContentActions, actions, headerActions, ...resto }: any) => (
    <div>
      {data.map((g: any) => (
        <div key={g.Id} data-testid={`gasto-${g.Id}`}>
          {renderCell(g, "formaPago")}
          {renderCell(g, "acciones")}
        </div>
      ))}
      {topContentActions ?? actions ?? headerActions ?? Object.values(resto).filter((v: any) => v?.$$typeof)}
    </div>
  ),
}));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<object>("@heroui/react")),
  addToast: vi.fn(),
}));

const conMedios = (cambios = {}) =>
  vi.mocked(useMediosPago).mockReturnValue(mediosDePrueba(cambios) as never);
const avisos = () => vi.mocked(addToast).mock.calls.map(([t]) => t.description);
const gasto = (FormaPago: unknown[]) => ({
  Id: 7,
  ConceptoGastoId: 1,
  Descripcion: "Lavandina",
  Fecha: "2026-12-23T12:00:00.000Z",
  Monto: 900,
  FormaPago,
});

async function abrirEdicion(FormaPago: unknown[]) {
  gastos.valor = [gasto(FormaPago)];
  render(<GastosView />);
  fireEvent.click(within(screen.getByTestId("gasto-7")).getAllByRole("button")[0]);
  return screen.findByRole("dialog");
}
/** Los `<select>` ocultos de los medios (los que tienen Efectivo o el medio original). */
const medios = (d: HTMLElement) =>
  [...d.querySelectorAll("select")].filter((s) =>
    [...s.options].some((o) => ["Efectivo", "Tarjeta", "Cheque"].includes(o.text)),
  );
const guardar = (d: HTMLElement) =>
  fireEvent.click(within(d).getByRole("button", { name: /Actualizar|Guardar/ }));

const conDetalle = {
  Id: 1,
  TipoPago: 2,
  Monto: "900",
  TipoTarjeta: "CREDITO",
  PlataformaPagoId: 8,
  PlataformaNombre: "Posnet viejo",
  FormaPago_Tarjeta: { TarjetaId: 6, CuponPago: "A-1", CantidadCuotas: 3, Tarjeta: { Descripcion: "Naranja" } },
};

beforeEach(() => {
  vi.clearAllMocks();
  editarGasto.mockResolvedValue({});
  conMedios();
});

describe("GastosView: medios de pago", () => {
  it("la tabla muestra el detalle, y los anteriores como sin especificar", () => {
    gastos.valor = [gasto([conDetalle, { Id: 2, TipoPago: 2, Monto: "10" }])];
    render(<GastosView />);
    expect(screen.getByTestId("gasto-7")).toHaveTextContent(
      "Tarjeta de crédito · Naranja · 3 cuotas · Cupón A-1 · Posnet viejo",
    );
    expect(screen.getByTestId("gasto-7")).toHaveTextContent("Tarjeta (sin especificar)");
  });

  it("editar conserva el detalle aunque la tarjeta y la plataforma ya no estén activas", async () => {
    const d = await abrirEdicion([conDetalle]);
    expect(within(d).getByRole("button", { name: "Crédito" })).toHaveAttribute("aria-pressed", "true");
    guardar(d);
    await waitFor(() => expect(editarGasto).toHaveBeenCalled());
    expect(editarGasto.mock.calls[0][0].pagos).toEqual([
      {
        tipoPago: 2,
        monto: 900,
        tipoTarjeta: "CREDITO",
        tarjetaId: 6,
        cuponPago: "A-1",
        cantidadCuotas: 3,
        plataformaPagoId: 8,
      },
    ]);
  });

  it("un gasto anterior con tarjeta sin especificar se puede guardar como estaba", async () => {
    const d = await abrirEdicion([{ Id: 2, TipoPago: 2, Monto: "900" }]);
    guardar(d);
    await waitFor(() => expect(editarGasto).toHaveBeenCalled());
    expect(editarGasto.mock.calls[0][0].pagos).toEqual([{ tipoPago: 2, monto: 900 }]);
  });

  it("al pasar un pago a Tarjeta pide crédito o débito, y al dejarla no manda su detalle", async () => {
    const d = await abrirEdicion([{ Id: 2, TipoPago: 1, Monto: "900" }]);
    fireEvent.change(medios(d)[0], { target: { value: "2" } });
    guardar(d);
    expect(editarGasto).not.toHaveBeenCalled();
    expect(avisos()).toEqual(["Indicá si la tarjeta es de crédito o de débito"]);
    fireEvent.click(within(d).getByRole("button", { name: "Débito" }));
    fireEvent.change(medios(d)[0], { target: { value: "5" } });
    guardar(d);
    await waitFor(() => expect(editarGasto).toHaveBeenCalled());
    expect(editarGasto.mock.calls[0][0].pagos).toEqual([{ tipoPago: 5, monto: 900 }]);
  });

  it("no ofrece los deshabilitados ni la cuenta corriente, salvo el que el pago ya tenía", async () => {
    conMedios({ habilitados: [1, 2, 4] });
    const d = await abrirEdicion([{ Id: 2, TipoPago: 3, Monto: "900" }]);
    const valores = (s: HTMLSelectElement) => [...s.options].map((o) => o.value).filter(Boolean);
    expect(valores(medios(d)[0])).toEqual(["1", "2", "3"]);
    fireEvent.click(within(d).getByRole("button", { name: /Agregar Pago/i }));
    expect(valores(medios(d)[1])).toEqual(["1", "2"]);
  });

  it("sin medios para un gasto lo explica y no deja agregar pagos", async () => {
    conMedios({ habilitados: [4] });
    const d = await abrirEdicion([]);
    expect(within(d).getByRole("alert")).toHaveTextContent(/Ningún medio de pago habilitado/);
    expect(within(d).getByRole("button", { name: /Agregar Pago/i })).toBeDisabled();
  });

  it("si el servidor lo rechaza, vuelve a pedir los medios", async () => {
    const m = mediosDePrueba();
    vi.mocked(useMediosPago).mockReturnValue(m as never);
    editarGasto.mockRejectedValue(new Error("Cheque está deshabilitado"));
    guardar(await abrirEdicion([{ Id: 2, TipoPago: 1, Monto: "900" }]));
    await waitFor(() => expect(m.refrescar).toHaveBeenCalled());
    expect(avisos()).toEqual(["Cheque está deshabilitado"]);
  });
});
