/**
 * Formulario de una parada con lo que ya confirmó la tienda (SPEC-PROV-009, D17, D22): "La tienda
 * confirmó 4 de 5", las cantidades precargadas (que el proveedor puede cambiar) y "No entregado"
 * deshabilitado con su motivo.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FormularioEntregaModal, type DestinoEntrega } from "./FormularioEntrega";
import type { RecepcionTiendaParada, RenglonParada, ResultadoEntrega } from "./tipos";

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return {
    ...actual,
    Modal: ({ children, isOpen }: any) => (isOpen ? <div data-testid="modal">{children}</div> : null),
    ModalContent: ({ children }: any) => <div>{children}</div>,
    ModalHeader: ({ children }: any) => <div>{children}</div>,
    ModalBody: ({ children }: any) => <div>{children}</div>,
    ModalFooter: ({ children }: any) => <div>{children}</div>,
  };
});

const fetchMock = vi.fn();
const respuesta = (cuerpo: unknown, status = 200) =>
  Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });

const COCA: RenglonParada = { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 5 };
const SPRITE: RenglonParada = { detalleId: 12, articuloId: 2, descripcion: "Sprite", unidad: "Caja", cantidadFacturada: 3 };

const parada: DestinoEntrega = {
  tipo: "PARADA",
  paradaId: 77,
  pedidoId: 9,
  numero: "PED-000009",
  cliente: "Almacén Don Pepe",
  condicionPago: "CTA_CTE",
  montoACobrar: 0,
};

/** La tienda contó 4 de 5 Coca-Cola (rotura) y los 3 Sprite completos. */
const contoMenos: RecepcionTiendaParada = {
  fecha: "2026-12-05T15:00:00.000Z",
  renglones: [
    { detalleId: 11, cantidadRecibida: 4, motivo: "ROTURA" },
    { detalleId: 12, cantidadRecibida: 3, motivo: null },
  ],
};

/** La tienda contó todo lo facturado. */
const contoTodo: RecepcionTiendaParada = {
  fecha: "2026-12-05T15:00:00.000Z",
  renglones: [
    { detalleId: 11, cantidadRecibida: 5, motivo: null },
    { detalleId: 12, cantidadRecibida: 3, motivo: null },
  ],
};

const resultadoBase: ResultadoEntrega = {
  paradaId: 77,
  pedidoId: 9,
  estadoPedido: "ENTREGADO_PARCIAL",
  notaCredito: null,
  cobro: null,
  pendientes: [],
  bajas: 0,
  cargaCerrada: false,
};

function renderForm(props: Partial<React.ComponentProps<typeof FormularioEntregaModal>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <FormularioEntregaModal
        destino={parada}
        renglones={[COCA, SPRITE]}
        resultadoInicial="ENTREGADO"
        recepcionTienda={contoMenos}
        onClose={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  );
}

const llamadas = () => fetchMock.mock.calls.filter(([, init]) => init?.method);
const cuerpo = () => JSON.parse(llamadas()[0][1].body as string);

describe("FormularioEntregaModal con lo que confirmó la tienda", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockImplementation(() => respuesta(resultadoBase));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("dice 'La tienda confirmó 4 de 5' en la parada y por renglón", () => {
    renderForm();

    // Un renglón con menos (4 de 5) y otro completo (3 de 3): el total es 7 de 8
    expect(screen.getByTestId("recepcion-tienda")).toHaveTextContent("La tienda confirmó 7 de 8");
    expect(screen.getByTestId("recepcion-tienda")).toHaveTextContent("Confirmó la recepción el 05/12");
    expect(screen.getByTestId("tienda-confirmo-11")).toHaveTextContent("La tienda confirmó 4 de 5");
    expect(screen.getByTestId("tienda-confirmo-12")).toHaveTextContent("La tienda confirmó 3 de 3");
  });

  it("si contó menos, abre en 'Entregado parcial' con sus cantidades y motivo precargados", () => {
    renderForm();

    expect(screen.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
    expect(screen.getByLabelText("Entregó de Coca-Cola")).toHaveValue("4");
    expect(screen.getByLabelText("Entregó de Sprite")).toHaveValue("3");
    expect(screen.getByRole("button", { name: /motivo de la diferencia de coca-cola/i })).toHaveTextContent("Rotura");
  });

  it("confirma el parcial con lo que contó la tienda, sin que el proveedor tipee nada", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadas()).toHaveLength(1));
    expect(cuerpo()).toEqual({
      accion: "MARCAR",
      paradaId: 77,
      resultado: "ENTREGADO_PARCIAL",
      renglones: [{ detalleId: 11, cantidadEntregada: 4, motivo: "ROTURA" }],
    });
  });

  it("el proveedor puede cambiar las cantidades precargadas", async () => {
    const user = userEvent.setup();
    renderForm();

    const cantidad = screen.getByLabelText("Entregó de Coca-Cola");
    await user.clear(cantidad);
    await user.type(cantidad, "3");
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadas()).toHaveLength(1));
    expect(cuerpo().renglones).toEqual([{ detalleId: 11, cantidadEntregada: 3, motivo: "ROTURA" }]);
  });

  it("si la tienda no dijo el motivo, queda para elegir y no se confirma sin él", async () => {
    const user = userEvent.setup();
    renderForm({
      recepcionTienda: { ...contoMenos, renglones: [{ detalleId: 11, cantidadRecibida: 4, motivo: null }] },
    });

    expect(screen.getByLabelText("Entregó de Coca-Cola")).toHaveValue("4");
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    expect(await screen.findByRole("alert")).toHaveTextContent('Falta el motivo de la diferencia de "Coca-Cola"');
    expect(llamadas()).toHaveLength(0);
  });

  it("'No entregado' está deshabilitado y dice por qué", () => {
    renderForm();

    expect(screen.getByRole("radio", { name: "No entregado" })).toBeDisabled();
    expect(screen.getByTestId("no-entregado-bloqueado")).toHaveTextContent(
      "La tienda ya confirmó la recepción: no se puede marcar como no entregado.",
    );
  });

  it("si marca entregado completo, avisa que lo que contó la tienda queda como diferencia informada", async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.getByTestId("recepcion-tienda")).toHaveTextContent(/queda como diferencia informada/);
    await user.click(screen.getByRole("radio", { name: "Entregado" }));
    await user.click(screen.getByRole("button", { name: "Confirmar la parada" }));

    await waitFor(() => expect(llamadas()).toHaveLength(1));
    expect(cuerpo()).toEqual({ accion: "MARCAR", paradaId: 77, resultado: "ENTREGADO" });
  });

  it("si la tienda contó todo, abre en 'Entregado', sin precarga, y sigue sin ofrecer 'No entregado'", () => {
    renderForm({ recepcionTienda: contoTodo });

    expect(screen.getByRole("radio", { name: "Entregado" })).toBeChecked();
    expect(screen.getByTestId("recepcion-tienda")).toHaveTextContent("La tienda confirmó 8 de 8");
    expect(screen.getByTestId("recepcion-tienda")).toHaveTextContent("Contó todo lo facturado");
    expect(screen.getByRole("radio", { name: "No entregado" })).toBeDisabled();
  });

  it("si la abrieron con 'No entregado' y la tienda ya confirmó, pasa a un resultado con entrega", () => {
    renderForm({ resultadoInicial: "NO_ENTREGADO" });
    expect(screen.getByRole("radio", { name: "Entregado parcial" })).toBeChecked();
  });

  it("en contra entrega, un parcial precargado arranca en 'No cobrado' (el saldo cambia con la NC)", () => {
    renderForm({ destino: { ...parada, condicionPago: "CONTRA_ENTREGA", montoACobrar: 50000 } });

    expect(screen.getByRole("checkbox", { name: "Registrar cobro" })).not.toBeChecked();
  });

  it("sin recepción de la tienda el formulario es el de siempre", () => {
    renderForm({ recepcionTienda: undefined });

    expect(screen.queryByTestId("recepcion-tienda")).not.toBeInTheDocument();
    expect(screen.queryByTestId("no-entregado-bloqueado")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Entregado" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "No entregado" })).toBeEnabled();
  });

  it("'Entregar en el local' nunca usa la recepción de la tienda", () => {
    renderForm({ destino: { ...parada, tipo: "LOCAL", paradaId: undefined } });

    expect(screen.queryByTestId("recepcion-tienda")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Entregado" })).toBeChecked();
  });
});
