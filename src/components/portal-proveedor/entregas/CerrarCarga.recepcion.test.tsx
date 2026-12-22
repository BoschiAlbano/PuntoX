/**
 * "Cerrar carga" con lo que ya confirmó la tienda (SPEC-PROV-009, D17, D22): la fila dice "La tienda
 * confirmó 4 de 5", propone un parcial cuando contó menos y no ofrece "No entregado".
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CerrarCarga } from "./CerrarCarga";
import type { DatosHoja, ParadaHoja } from "./tipos";

const fetchMock = vi.fn();

const RENGLONES = [
  { detalleId: 11, articuloId: 1, descripcion: "Coca-Cola", unidad: "Caja", cantidadFacturada: 5 },
];

const parada = (id: number, extra: Partial<ParadaHoja> = {}): ParadaHoja => ({
  paradaId: id,
  orden: id,
  pedido: { id: 30 + id, numero: `PED-0000${30 + id}`, numeroPedido: 30 + id },
  cliente: { id: 40 + id, nombre: `Cliente ${id}` },
  direccion: null,
  localidad: null,
  telefono: null,
  comprobante: null,
  bultos: 5,
  renglones: RENGLONES,
  condicionPago: "CTA_CTE",
  montoACobrar: 0,
  notas: null,
  resultado: "PENDIENTE",
  ...extra,
});

const datos = (paradas: ParadaHoja[]): DatosHoja => ({
  carga: {
    id: 15,
    numero: 15,
    fecha: "2026-12-15",
    estado: "EN_CURSO",
    deposito: { id: 1, nombre: "Casa Central" },
    zona: null,
    vehiculo: null,
    chofer: null,
    observaciones: null,
    fechaSalida: null,
    fechaCierre: null,
  },
  totalPorArticulo: [],
  paradas,
});

const recepcion = (recibida: number) => ({
  fecha: "2026-12-05T15:00:00.000Z",
  renglones: [{ detalleId: 11, cantidadRecibida: recibida, motivo: null }],
});

function renderCierre(paradas: ParadaHoja[]) {
  const onCargarDetalle = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CerrarCarga
        datos={datos(paradas)}
        puedeEscribir
        cobros={[]}
        onCargarDetalle={onCargarDetalle}
        onCobro={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return { onCargarDetalle };
}

describe("CerrarCarga con lo que confirmó la tienda", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("la fila dice 'La tienda confirmó 4 de 5' y que no se puede marcar no entregado", () => {
    renderCierre([parada(1, { recepcionTienda: recepcion(4) })]);

    const aviso = screen.getByTestId("cierre-tienda-confirmo-1");
    expect(aviso).toHaveTextContent("La tienda confirmó 4 de 5");
    expect(aviso).toHaveTextContent("no se puede marcar como no entregado");
  });

  it("si la tienda contó menos, propone 'Entregado parcial' y lleva al formulario con 'Cargar detalle'", async () => {
    const user = userEvent.setup();
    const { onCargarDetalle } = renderCierre([parada(1, { recepcionTienda: recepcion(4) })]);

    expect(screen.getByRole("button", { name: /resultado de la parada 1/i })).toHaveTextContent("Entregado parcial");
    expect(screen.queryByRole("button", { name: "Confirmar la parada 1" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cargar el detalle de la parada 1" }));

    expect(onCargarDetalle).toHaveBeenCalledWith(expect.objectContaining({ paradaId: 1 }), "ENTREGADO_PARCIAL");
  });

  it("si la tienda contó todo, propone 'Entregado' como siempre", () => {
    renderCierre([parada(1, { recepcionTienda: recepcion(5) })]);

    expect(screen.getByRole("button", { name: /resultado de la parada 1/i })).toHaveTextContent("Entregado");
    expect(screen.getByRole("button", { name: "Confirmar la parada 1" })).toBeInTheDocument();
  });

  it("'No entregado' está deshabilitado en la lista de resultados", async () => {
    const user = userEvent.setup();
    renderCierre([parada(1, { recepcionTienda: recepcion(4) })]);

    await user.click(screen.getByRole("button", { name: /resultado de la parada 1/i }));

    const opciones = within(screen.getByRole("listbox"));
    expect(opciones.getByRole("option", { name: "No entregado" })).toHaveAttribute("aria-disabled", "true");
    expect(opciones.getByRole("option", { name: "Entregado parcial" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("una parada que la tienda no confirmó ofrece 'No entregado' y no muestra el aviso", async () => {
    const user = userEvent.setup();
    renderCierre([parada(1)]);

    expect(screen.queryByTestId("cierre-tienda-confirmo-1")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /resultado de la parada 1/i }));
    expect(within(screen.getByRole("listbox")).getByRole("option", { name: "No entregado" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
