/**
 * Medios de pago en el POS (SPEC-PAGO-001, T7), con el store real.
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { addToast } from "@heroui/react";
import VentaFooter from "./VentaFooter";
import { useMediosPago } from "@/hooks/useMediosPago";
import { useVentaStore } from "@/store/ventaStore";
import { mediosDePrueba } from "@/test/mediosPago";

vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: vi.fn() }));
vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: () => ({ configuracion: {} }) }));
vi.mock("@/hooks/useCaja", () => ({
  useCaja: () => ({ cajaActual: { Id: 1 }, abrirCaja: vi.fn(), isLoading: false }),
}));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));
vi.mock("@heroui/react", async () => ({
  ...(await vi.importActual<object>("@heroui/react")),
  addToast: vi.fn(),
}));

const pedido = vi.fn();
const items = [{ Id: 1, Codigo: 1, Descripcion: "Yerba", cantidad: 1, precio: 1000, subtotal: 1000 }];

function montar(cliente: unknown = null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VentaFooter
        subtotal={1000}
        descuento={0}
        setDescuento={vi.fn()}
        total={1000}
        items={items}
        cliente={cliente}
        tipoComprobante={4}
        handleLimpiar={vi.fn()}
      />
    </QueryClientProvider>,
  );
}
const conMedios = (cambios = {}) =>
  vi.mocked(useMediosPago).mockReturnValue(mediosDePrueba(cambios) as never);
/** El `<select>` oculto de HeroUI: mismo valor y mismas opciones que el visible. */
const selector = () => document.querySelector("select") as HTMLSelectElement;
const ofrecidos = () => [...selector().options].map((o) => o.value).filter(Boolean);
const elegir = (medio: number) => fireEvent.change(selector(), { target: { value: String(medio) } });
const agregar = (monto?: string) => {
  if (monto) fireEvent.change(screen.getByLabelText("Monto"), { target: { value: monto } });
  fireEvent.click(screen.getByLabelText("Agregar pago"));
};
const listo = () => fireEvent.click(screen.getByRole("button", { name: "Listo" }));
const pagos = () => useVentaStore.getState().pagos;
const avisos = () => vi.mocked(addToast).mock.calls.map(([t]) => t.description);

beforeEach(() => {
  vi.clearAllMocks();
  useVentaStore.setState({ pagos: [], pedido: null });
  pedido.mockResolvedValue({ ok: false, json: async () => ({ error: "corte" }) });
  vi.stubGlobal("fetch", pedido);
  conMedios();
});

describe("VentaFooter: medios de pago", () => {
  it("con Efectivo no hay pasos nuevos", () => {
    montar();
    expect(screen.queryByRole("group", { name: "Crédito o débito" })).toBeNull();
    agregar();
    expect(pagos()).toEqual([{ tipoPago: 1, monto: 1000 }]);
    // Con el total cubierto tampoco aparece el detalle del medio que se propone
    expect(screen.queryByRole("group", { name: "Crédito o débito" })).toBeNull();
    expect(screen.getByRole("button", { name: "Confirmar venta" })).toBeEnabled();
  });

  it("Tarjeta no se agrega sin elegir Crédito o Débito, y ninguno viene marcado", () => {
    montar();
    elegir(2);
    const credito = screen.getByRole("button", { name: "Crédito" });
    expect(credito).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Débito" })).toHaveAttribute("aria-pressed", "false");
    agregar();
    expect(pagos()).toEqual([]);
    expect(avisos()).toEqual(["Indicá si la tarjeta es de crédito o de débito"]);
    fireEvent.click(credito);
    agregar();
    expect(pagos()).toEqual([{ tipoPago: 2, monto: 1000, tipoTarjeta: "CREDITO" }]);
    expect(screen.getByText("Tarjeta de crédito")).toBeInTheDocument();
  });

  it("agrega cuotas y cupón, y al pasar a Débito las cuotas no viajan", () => {
    montar();
    elegir(2);
    fireEvent.click(screen.getByRole("button", { name: "Crédito" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar detalle" }));
    fireEvent.change(screen.getByLabelText("Cuotas"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Cupón"), { target: { value: "A-12" } });
    listo();
    agregar("400");
    elegir(2);
    fireEvent.click(screen.getByRole("button", { name: "Crédito" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar detalle" }));
    fireEvent.change(screen.getByLabelText("Cuotas"), { target: { value: "6" } });
    listo();
    fireEvent.click(screen.getByRole("button", { name: "Débito" }));
    expect(screen.queryByLabelText("Cuotas")).toBeNull();
    agregar("600");
    expect(pagos()).toEqual([
      { tipoPago: 2, monto: 400, tipoTarjeta: "CREDITO", cuponPago: "A-12", cantidadCuotas: 3 },
      { tipoPago: 2, monto: 600, tipoTarjeta: "DEBITO" },
    ]);
  });

  it("un cupón con un número de tarjeta no se agrega ni se repite en el aviso", () => {
    montar();
    elegir(2);
    fireEvent.click(screen.getByRole("button", { name: "Crédito" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar detalle" }));
    fireEvent.change(screen.getByLabelText("Cupón"), { target: { value: "4242 4242 4242 4242" } });
    listo();
    agregar();
    expect(pagos()).toEqual([]);
    expect(avisos()).toEqual(["El cupón no puede contener un número de tarjeta"]);
  });

  it("dos transferencias se agregan por separado y quitar una no afecta a la otra", () => {
    montar();
    elegir(5);
    agregar("300");
    elegir(5);
    agregar("700");
    expect(pagos().map((p) => p.monto)).toEqual([300, 700]);
    fireEvent.click(screen.getAllByRole("button", { name: "Eliminar pago Transferencia" })[0]);
    expect(pagos()).toEqual([{ tipoPago: 5, monto: 700 }]);
  });

  it("después de un pago propone el primer medio sin usar y sigue ofreciendo los usados", () => {
    montar();
    agregar("300");
    expect(selector().value).toBe("2");
    expect(ofrecidos()).toEqual(["1", "2", "5", "3"]);
  });

  it("no ofrece los deshabilitados, y un medio por defecto deshabilitado queda vacío", () => {
    conMedios({ habilitados: [1, 2, 3], porDefecto: { venta: 5, compra: 1 } });
    montar();
    expect(ofrecidos()).toEqual(["1", "2", "3"]);
    expect(selector().value).toBe("");
    agregar();
    expect(pagos()).toEqual([]);
    expect(avisos()).toEqual(["Elegí el medio de pago"]);
  });

  it("sin ningún medio para este cliente, explica por qué", () => {
    conMedios({ habilitados: [4], porDefecto: { venta: 4, compra: 1 } });
    montar();
    expect(screen.getByRole("alert")).toHaveTextContent(/Ningún medio de pago habilitado/);
  });

  it("un carrito guardado con tarjeta sin especificar pide elegir antes de confirmar", async () => {
    useVentaStore.setState({ pagos: [{ tipoPago: 2, monto: 1000 }] });
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar venta" }));
    expect(pedido).not.toHaveBeenCalled();
    expect(avisos()).toEqual(["Indicá si la tarjeta es de crédito o de débito"]);
    fireEvent.click(screen.getByRole("button", { name: "Débito" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar venta" }));
    await waitFor(() => expect(pedido).toHaveBeenCalledTimes(1));
    expect(JSON.parse(pedido.mock.calls[0][1].body).formasPago).toEqual([
      { tipoPago: 2, monto: 1000, tipoTarjeta: "DEBITO" },
    ]);
  });

  it("si el servidor rechaza la venta, vuelve a pedir los medios", async () => {
    const medios = mediosDePrueba();
    vi.mocked(useMediosPago).mockReturnValue(medios as never);
    montar();
    agregar();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar venta" }));
    await waitFor(() => expect(medios.refrescar).toHaveBeenCalled());
    expect(pagos()).toHaveLength(1);
  });
});
