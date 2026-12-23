/**
 * Detalle de comprobante con Devolución (SPEC-COMP-003, D12, §5.4): botón en
 * presupuesto y remito, lista de devoluciones, "Devuelto: 2 de 5" por renglón,
 * la factura sigue con Nota de Crédito y la devolución muestra su origen.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useConfiguracion", () => ({ useConfiguracion: vi.fn() }));
vi.mock("@/store/useUserStore", () => ({ useUserStore: vi.fn() }));
vi.mock("react-to-print", () => ({ useReactToPrint: () => vi.fn() }));
vi.mock("@/components/comprobantes/NotaDebitoModal", () => ({ default: () => null }));
// El modal se espía: interesa el modo y lo que recibe, no su interior
const { modalProps } = vi.hoisted(() => ({
  modalProps: vi.fn(),
}));
vi.mock("@/components/comprobantes/NotaCreditoModal", () => ({
  default: (props: Record<string, unknown>) => {
    modalProps(props);
    return null;
  },
}));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useUserStore } from "@/store/useUserStore";
import ComprobanteDetalleScreen from "./ComprobanteDetalleScreen";

const PRESUPUESTO = 4;
const REMITO = 5;
const FACTURA_B = 2;
const DEVOLUCION = 11;

function detalle(cambios: Record<string, unknown> = {}) {
  return {
    Id: 10,
    Numero: 25,
    TipoComprobante: PRESUPUESTO,
    Fecha: "2026-12-01T12:00:00.000Z",
    SubTotal: "500",
    Descuento: "0",
    Total: "500",
    DetalleComprobante: [
      {
        Id: 71,
        ArticuloId: 3,
        Cantidad: 5,
        Descripcion: "Coca Cola",
        Precio: "100",
        SubTotal: "500",
        Costo: "250",
        Iva: 21,
      },
    ],
    FormaPago: [{ TipoPago: 1, Monto: "500" }],
    cliente: { Nombre: "María", Apellido: "López", Dni: null },
    FacturaElectronica: null,
    devoluciones: [],
    disponibleDevolucion: { "71": 5 },
    origenDevolucion: null,
    ...cambios,
  };
}

function renderPantalla(respuesta: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => respuesta }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ComprobanteDetalleScreen id={10} />
    </QueryClientProvider>,
  );
}

const conPermisos = (permissions: string[], admin = false) =>
  vi.mocked(useUserStore).mockReturnValue({
    isAdministrador: admin,
    isSuperAdmin: false,
    permissions,
    hasPermission: () => false,
  } as any);

describe("ComprobanteDetalleScreen: devolución", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: { nombreFantasia: "Comercio", razonSocial: "Comercio SA", ShowFoto: false },
    } as any);
    conPermisos(["ventas:set"]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("presupuesto con ventas:set y algo por devolver: botón 'Devolución' y modal en modo devolución", async () => {
    renderPantalla(detalle());

    expect(await screen.findByRole("button", { name: "Devolución" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nota de Crédito" })).not.toBeInTheDocument();
    const props = modalProps.mock.calls.at(-1)?.[0];
    expect(props.modo).toBe("devolucion");
    expect(props.factura).toMatchObject({ id: 10, numero: 25, tipoComprobante: PRESUPUESTO });
    expect(props.disponibles).toEqual({ "71": 5 });
    expect(props.clienteEsConsumidorFinal).toBe(false);
  });

  it("remito: también muestra 'Devolución'", async () => {
    renderPantalla(detalle({ TipoComprobante: REMITO }));
    expect(await screen.findByRole("button", { name: "Devolución" })).toBeInTheDocument();
  });

  it("sin ventas:set no hay botón; un administrador sí lo ve", async () => {
    conPermisos(["ventas:get"]);
    const { unmount } = renderPantalla(detalle());
    await screen.findByText("Total Facturado");
    expect(screen.queryByRole("button", { name: "Devolución" })).not.toBeInTheDocument();
    unmount();

    conPermisos([], true);
    renderPantalla(detalle());
    expect(await screen.findByRole("button", { name: "Devolución" })).toBeInTheDocument();
  });

  it("sin nada por devolver no hay botón", async () => {
    renderPantalla(detalle({ disponibleDevolucion: { "71": 0 } }));
    await screen.findByText("Total Facturado");
    expect(screen.queryByRole("button", { name: "Devolución" })).not.toBeInTheDocument();
  });

  it("con devoluciones: la lista con link y 'Devuelto: 2 de 5' por renglón", async () => {
    renderPantalla(
      detalle({
        devoluciones: [{ id: 33, numero: 8, total: 200, fecha: "2026-12-05T12:00:00.000Z" }],
        disponibleDevolucion: { "71": 3 },
      }),
    );

    const link = await screen.findByRole("link", { name: /Devolución #00000008/ });
    expect(link).toHaveAttribute("href", "/comprobantes/33");
    expect(screen.getByText("Devoluciones")).toBeInTheDocument();
    // Una vez por vista (celular y escritorio)
    expect(screen.getAllByText("Devuelto: 2 de 5").length).toBeGreaterThan(0);
  });

  it("sin devoluciones no aparece 'Devuelto'", async () => {
    renderPantalla(detalle());
    await screen.findByText("Total Facturado");
    expect(screen.queryByText(/Devuelto:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Devoluciones")).not.toBeInTheDocument();
  });

  it("al Consumidor Final no se le ofrece cuenta corriente (lo recibe el modal)", async () => {
    renderPantalla(detalle({ cliente: { Nombre: "Consumidor", Apellido: "Final" } }));
    await screen.findByRole("button", { name: "Devolución" });
    expect(modalProps.mock.calls.at(-1)?.[0].clienteEsConsumidorFinal).toBe(true);
  });

  it("factura: sigue con 'Nota de Crédito' y sin 'Devolución'", async () => {
    // La Nota de Crédito se habilita, como siempre, con el acceso a /ventas
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      permissions: ["ventas:set"],
      hasPermission: (ruta: string) => ruta === "/ventas",
    } as any);
    renderPantalla(
      detalle({
        TipoComprobante: FACTURA_B,
        disponibleDevolucion: {},
        disponibleNotaCredito: { "71": 5 },
        Comprobante_Factura: { Estado: 2 },
      }),
    );

    expect(await screen.findByRole("button", { name: "Nota de Crédito" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Devolución" })).not.toBeInTheDocument();
    expect(modalProps.mock.calls.at(-1)?.[0].modo).toBeUndefined();
  });

  it("una devolución se titula 'Devolución' y muestra su origen con link", async () => {
    renderPantalla(
      detalle({
        TipoComprobante: DEVOLUCION,
        Numero: 8,
        disponibleDevolucion: {},
        origenDevolucion: { id: 99, tipoComprobante: PRESUPUESTO, numero: 120 },
      }),
    );

    expect(await screen.findByText("Devolución")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Presupuesto N.º 00000120" });
    expect(link).toHaveAttribute("href", "/comprobantes/99");
    expect(within(link.parentElement as HTMLElement).getByText(/Devolución del/)).toBeInTheDocument();
    // No es origen de devoluciones
    expect(screen.queryByRole("button", { name: "Devolución" })).not.toBeInTheDocument();
  });
});
