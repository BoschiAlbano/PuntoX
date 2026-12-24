/**
 * NotaCreditoModal en modo devolución (SPEC-COMP-003, D12, Q3) y regla CTA-2 de
 * cuenta corriente: se ofrece a cualquier cliente identificado, nunca al
 * Consumidor Final.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast, push } = vi.hoisted(() => ({ addToast: vi.fn(), push: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
}));

// La política tiene su propio test (NotasPolitica.test.tsx): acá, un comercio automático
vi.mock("@/hooks/usePoliticaAutorizacion", () => ({
  usePoliticaAutorizacion: () => ({
    cargando: false, ofrecer: false, solicitarArca: undefined, plazoReferencia: null,
    elegir: vi.fn(), actualizar: vi.fn(), limpiar: vi.fn(),
  }),
}));

import NotaCreditoModal from "./NotaCreditoModal";

const linea = {
  detalleId: 7,
  articuloId: 3,
  codigo: "A1",
  descripcion: "Coca Cola",
  cantidad: 5,
  precio: 100,
  subtotal: 500,
  iva: 21,
  costo: 250,
};

const origen = {
  id: 120,
  numero: 120,
  tipoComprobante: 4,
  subtotal: 500,
  descuento: 0,
  lineas: [linea],
};

const cliente = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

type Props = Partial<React.ComponentProps<typeof NotaCreditoModal>>;

function abrir(props: Props = {}) {
  return render(
    <QueryClientProvider client={cliente()}>
      <NotaCreditoModal
        isOpen
        onClose={vi.fn()}
        factura={origen}
        disponibles={{ 7: 3 }}
        clienteNombre="Kiosco López"
        clienteEsConsumidorFinal={false}
        cobradaEnCtaCte={false}
        {...props}
      />
    </QueryClientProvider>,
  );
}

function responder(ok: boolean, cuerpo: Record<string, unknown>) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, json: async () => cuerpo });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("NotaCreditoModal en modo devolución", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("título sin letra y subtítulo con el origen", async () => {
    abrir({ modo: "devolucion" });
    expect(await screen.findByRole("heading", { name: "Devolución" })).toBeInTheDocument();
    expect(screen.getByText(/Sobre el Presupuesto #00000120/)).toBeInTheDocument();
  });

  it("emite contra /devolucion con comprobanteId, items y tipoPago", async () => {
    const fetchMock = responder(true, {
      comprobante: { id: 500, numero: 7, total: 200, fecha: "2026-12-17T12:00:00.000Z" },
    });
    abrir({ modo: "devolucion" });

    // Se devuelven 2 de las 3 disponibles
    fireEvent.change(await screen.findByLabelText("Cantidad a devolver de Coca Cola"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Emitir/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/comprobantes/devolucion");
    expect(JSON.parse(init.body)).toEqual({
      comprobanteId: 120,
      items: [{ detalleId: 7, cantidad: 2 }],
      tipoPago: 1,
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Devolución N.º 00000007 emitida", color: "success" }),
      ),
    );
    expect(push).toHaveBeenCalledWith("/comprobantes/500?print=1");
  });

  it("muestra el error de la API si no se puede emitir", async () => {
    responder(false, { error: "Ya se devolvió todo" });
    abrir({ modo: "devolucion" });
    fireEvent.click(await screen.findByRole("button", { name: /^Emitir/ }));

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Ya se devolvió todo", color: "danger" }),
      ),
    );
  });

  it("al Consumidor Final no se le ofrece cuenta corriente", async () => {
    abrir({ modo: "devolucion", clienteEsConsumidorFinal: true });
    await screen.findByText("Efectivo");
    expect(screen.queryByText("Cuenta corriente")).not.toBeInTheDocument();
  });

  it("a un cliente identificado se le ofrece cuenta corriente (CTA-2), tenga o no cuenta activa", async () => {
    abrir({ modo: "devolucion", clienteEsConsumidorFinal: false });
    expect(await screen.findByText("Cuenta corriente")).toBeInTheDocument();
  });

  it("forma inicial: cuenta corriente si el origen se cobró así; si no, efectivo", async () => {
    const fetchMock = responder(true, { comprobante: { id: 1, numero: 1 } });
    abrir({ modo: "devolucion", cobradaEnCtaCte: true });
    fireEvent.click(await screen.findByRole("button", { name: /^Emitir/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // TIPO_PAGO.CUENTA_CORRIENTE
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).tipoPago).toBe(4);
  });
});

describe("NotaCreditoModal en modo nota de crédito (sin cambios, salvo CTA-2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const factura = { ...origen, letra: "B" as const, tipoComprobante: undefined };

  it("título con letra y emite contra /nota-credito con facturaId", async () => {
    const fetchMock = responder(true, {
      comprobante: { id: 501, numero: 9, arcaStatus: null },
    });
    abrir({ factura });
    expect(await screen.findByRole("heading", { name: "Nota de Crédito B" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Emitir/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/comprobantes/nota-credito");
    expect(JSON.parse(init.body)).toEqual({
      facturaId: 120,
      items: [{ detalleId: 7, cantidad: 3 }],
      tipoPago: 1,
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Nota de Crédito B #00000009 emitida" }),
      ),
    );
  });

  it("CTA-2: ofrece cuenta corriente a un cliente sin cuenta activa, y no al Consumidor Final", async () => {
    const { unmount } = abrir({ factura, clienteEsConsumidorFinal: false });
    expect(await screen.findByText("Cuenta corriente")).toBeInTheDocument();
    unmount();

    abrir({ factura, clienteEsConsumidorFinal: true });
    await screen.findByText("Efectivo");
    expect(screen.queryByText("Cuenta corriente")).not.toBeInTheDocument();
  });
});
