/**
 * Cuenta corriente del proveedor: las compras del Marketplace con su marca y link, y la nota de
 * crédito de proveedor en el haber (SPEC-PROV-009, D9, §5.4, decisión del 21/12/2026).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import CuentasCorrientesProveedorCRUD from "./CuentasCorrientesProveedorCRUD";
import { mediosDePrueba } from "@/test/mediosPago";
import type { MovimientoCtaCteProveedor } from "@/hooks/useCtaCteProveedor";

const { movimientos } = vi.hoisted(() => ({
  movimientos: { valor: [] as MovimientoCtaCteProveedor[] },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams("proveedorId=31&nombre=Distribuidora%20Norte%20S.R.L.&cuit=30712345678"),
}));
vi.mock("@/hooks/useMediosPago", () => ({ useMediosPago: () => mediosDePrueba() }));
vi.mock("@/hooks/useCtaCteProveedor", () => ({
  useCtaCteProveedor: () => ({
    useBuscarProveedores: () => ({ data: [], refetch: vi.fn(), isLoading: false }),
    useMovimientosProveedor: () => ({
      data: movimientos.valor,
      isLoading: false,
      refetch: vi.fn(),
    }),
    registrarPago: vi.fn(),
    isRegistrandoPago: false,
  }),
}));
// Tabla de prueba: una fila por movimiento con sus celdas y los encabezados
vi.mock("@/components/shared/GenericTable", () => ({
  default: (props: any) => (
    <div data-testid="generic-table">
      <div data-testid="encabezados">{props.columns.map((c: any) => c.name).join("|")}</div>
      {props.data.map((item: any) => (
        <div key={item.Id} data-testid={`fila-${item.Id}`}>
          {props.columns.map((c: any) => (
            <div key={c.uid} data-testid={`celda-${item.Id}-${c.uid}`}>
              {props.renderCell(item, c.uid)}
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
}));

const compra: MovimientoCtaCteProveedor = {
  id: 900,
  fecha: "2026-12-05T15:00:00.000Z",
  tipo: "Compra",
  detalles: "Compra #12 - Factura A 0003-00004567 de Distribuidora Norte",
  debe: 36000,
  haber: 0,
  saldo: 36000,
  pedidoB2BId: 5,
};
const notaCredito: MovimientoCtaCteProveedor = {
  id: 901,
  fecha: "2026-12-06T15:00:00.000Z",
  tipo: "Nota de crédito",
  detalles: "Nota de crédito #3 - NC 0003-00000890 de Distribuidora Norte [nc:77]",
  debe: 0,
  haber: 12000,
  saldo: 24000,
  pedidoB2BId: 5,
};
const compraManual: MovimientoCtaCteProveedor = {
  id: 902,
  fecha: "2026-12-01T15:00:00.000Z",
  tipo: "Compra",
  detalles: "Compra #10",
  debe: 5000,
  haber: 0,
  saldo: 5000,
};

describe("CuentasCorrientesProveedorCRUD", () => {
  it("la compra del Marketplace muestra la marca con el link al pedido", () => {
    movimientos.valor = [compra, compraManual];
    render(<CuentasCorrientesProveedorCRUD />);

    const fila = screen.getByTestId("fila-900");
    expect(within(fila).getByText("Compra")).toBeInTheDocument();
    expect(within(fila).getByTestId("celda-900-debe")).toHaveTextContent("36.000,00");
    expect(within(fila).getByTestId("marca-marketplace-5")).toHaveAttribute(
      "href",
      "/compras/marketplace/pedidos/5",
    );
    // La compra cargada a mano no tiene marca
    expect(within(screen.getByTestId("fila-902")).queryByText("Marketplace")).toBeNull();
  });

  it("la nota de crédito se ve como 'Nota de crédito' en el haber, con el número del proveedor", () => {
    movimientos.valor = [compra, notaCredito];
    render(<CuentasCorrientesProveedorCRUD />);

    const fila = screen.getByTestId("fila-901");
    expect(within(fila).getByTestId("celda-901-tipo")).toHaveTextContent("Nota de crédito");
    expect(within(fila).getByTestId("celda-901-haber")).toHaveTextContent("12.000,00");
    expect(within(fila).getByTestId("celda-901-debe")).toHaveTextContent("-");
    expect(within(fila).getByText(/NC 0003-00000890 de Distribuidora Norte/)).toBeInTheDocument();
    expect(within(fila).queryByText(/\[nc:/)).toBeNull();
    expect(within(fila).getByTestId("marca-marketplace-5")).toBeInTheDocument();
    // La columna del haber dice que también entran las notas de crédito
    expect(screen.getByTestId("encabezados")).toHaveTextContent("PAGOS Y NC");
  });
});
