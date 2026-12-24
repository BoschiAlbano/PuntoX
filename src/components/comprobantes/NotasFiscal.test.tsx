/**
 * NotaCreditoModal y NotaDebitoModal: el aviso sale del estado fiscal REAL
 * (`comprobante.fiscal`, SPEC-FISC-003 T12). Éxito solo en `Sí` y `No aplica`;
 * advertencia en por verificar, no, inconsistente, pendiente y procesando; error en
 * rechazada.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }));

vi.mock("@heroui/react", async () => {
  const actual = await vi.importActual<typeof import("@heroui/react")>("@heroui/react");
  return { ...actual, addToast };
});

// La política tiene su propio test (NotasPolitica.test.tsx): acá, un comercio automático
vi.mock("@/hooks/usePoliticaAutorizacion", () => ({
  usePoliticaAutorizacion: () => ({
    cargando: false, ofrecer: false, solicitarArca: undefined, plazoReferencia: null,
    elegir: vi.fn(), actualizar: vi.fn(), limpiar: vi.fn(),
  }),
}));

import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import NotaCreditoModal from "./NotaCreditoModal";
import NotaDebitoModal from "./NotaDebitoModal";

const factura = { id: 10, numero: 25, letra: "B" as const };
const facturaNc = {
  ...factura,
  subtotal: 100,
  descuento: 0,
  lineas: [
    {
      detalleId: 1,
      articuloId: 1,
      codigo: "A1",
      descripcion: "Coca Cola",
      cantidad: 1,
      precio: 100,
      subtotal: 100,
      iva: 21,
      costo: 50,
    },
  ],
};

function responder(comprobante: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ comprobante: { id: 500, numero: 7, ...comprobante } }),
    }),
  );
}

const cliente = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

async function emitirNotaCredito(comprobante: Record<string, unknown>) {
  responder(comprobante);
  render(
    <QueryClientProvider client={cliente()}>
      <NotaCreditoModal
        isOpen
        onClose={vi.fn()}
        factura={facturaNc}
        disponibles={{ 1: 1 }}
        clienteNombre="Kiosco"
        clienteEsConsumidorFinal={false}
        cobradaEnCtaCte={false}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /^Emitir/ }));
  await waitFor(() => expect(addToast).toHaveBeenCalled());
}

async function emitirNotaDebito(comprobante: Record<string, unknown>) {
  responder(comprobante);
  render(
    <QueryClientProvider client={cliente()}>
      <NotaDebitoModal
        isOpen
        onClose={vi.fn()}
        factura={factura}
        clienteNombre="Kiosco"
        clienteCtaCteHabilitada={false}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("Concepto"), { target: { value: "Intereses por mora" } });
  fireEvent.change(screen.getByLabelText(/^Importe/), { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: /^Emitir/ }));
  await waitFor(() => expect(addToast).toHaveBeenCalled());
}

const ultimoToast = () => addToast.mock.calls.at(-1)?.[0];

const modales = [
  { nombre: "Nota de Crédito", emitir: emitirNotaCredito },
  { nombre: "Nota de Débito", emitir: emitirNotaDebito },
];

describe.each(modales)("$nombre: aviso según el estado fiscal real", ({ nombre, emitir }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Sí: toast de éxito con el CAE", async () => {
    await emitir({
      arcaStatus: "AUTORIZADO",
      cae: "4444",
      fiscal: { estadoVisible: "Sí", mensaje: "autorizada" },
    });
    expect(ultimoToast().color).toBe("success");
    expect(ultimoToast().title).toContain(`${nombre} B #00000007 emitida`);
    expect(ultimoToast().description).toContain("CAE: 4444");
  });

  it("No aplica: toast de éxito", async () => {
    await emitir({ arcaStatus: null, fiscal: { estadoVisible: "No aplica", mensaje: "no requiere ARCA" } });
    expect(ultimoToast().color).toBe("success");
  });

  const advertencias: EstadoVisibleFiscal[] = ["Por verificar", "No", "Inconsistente", "Pendiente", "Procesando"];
  for (const estado of advertencias) {
    it(`${estado}: advertencia con el mensaje del servidor (nunca éxito)`, async () => {
      await emitir({
        arcaStatus: "PENDIENTE",
        fiscal: { estadoVisible: estado, mensaje: `Mensaje del servidor para ${estado}.` },
      });
      expect(ultimoToast().color).toBe("warning");
      expect(ultimoToast().description).toBe(`Mensaje del servidor para ${estado}.`);
      expect(ultimoToast().title).toContain(`${nombre} registrada`);
    });
  }

  it("Rechazada: error (rojo)", async () => {
    await emitir({
      arcaStatus: "RECHAZADO",
      arcaErrores: "10016",
      fiscal: { estadoVisible: "Rechazada", mensaje: "ARCA rechazó la nota: 10016." },
    });
    expect(ultimoToast().color).toBe("danger");
    expect(ultimoToast().description).toBe("ARCA rechazó la nota: 10016.");
  });

  it("sin bloque fiscal (servidor viejo): RECHAZADO avisa en amarillo con el error de siempre", async () => {
    await emitir({ arcaStatus: "RECHAZADO", arcaErrores: "Error viejo" });
    expect(ultimoToast().color).toBe("warning");
    expect(ultimoToast().description).toContain("Error viejo");
  });
});
