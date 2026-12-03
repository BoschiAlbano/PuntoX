/**
 * Tests de ComprobanteDetalleScreen con la foto de datos de impresión
 * (SPEC-COMP-001, §5.5): el cliente en pantalla sale de `datosImpresion.receptor`
 * y el ticket recibe `datosImpresion`; sin foto, el pie es el configurado (P4).
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DatosImpresionRespuesta } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: vi.fn(),
}));
vi.mock("@/store/useUserStore", () => ({
  useUserStore: vi.fn(),
}));
vi.mock("react-to-print", () => ({
  useReactToPrint: () => vi.fn(),
}));
// Los modales de notas no son parte de lo que se prueba
vi.mock("@/components/comprobantes/NotaDebitoModal", () => ({
  default: () => null,
}));
vi.mock("@/components/comprobantes/NotaCreditoModal", () => ({
  default: () => null,
}));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { useUserStore } from "@/store/useUserStore";
import ComprobanteDetalleScreen from "./ComprobanteDetalleScreen";

const TIPO_PRESUPUESTO = 4;
const TIPO_FACTURA_B = 2;

function foto(
  cambios: Partial<DatosImpresionRespuesta> = {},
): DatosImpresionRespuesta {
  return {
    version: 1,
    tomadaEn: "2026-12-01T12:00:00.000Z",
    origen: "EMISION",
    emisor: {
      razonSocial: "Almacén Don Pepe SA",
      nombreFantasia: null,
      cuit: "30-11111111-1",
      condicionIva: null,
      ingresosBrutos: null,
      inicioActividades: null,
      domicilio: "Calle 1",
      telefono: null,
    },
    sucursal: null,
    receptor: null,
    leyendaFiscal: null,
    pie: null,
    ...cambios,
  };
}

/** Detalle tal como lo devuelve GET /api/comprobantes?id=&detalle=true. */
function detalle(cambios: Record<string, unknown> = {}) {
  return {
    Id: 10,
    Numero: 25,
    TipoComprobante: TIPO_PRESUPUESTO,
    Fecha: "2026-12-01T12:00:00.000Z",
    SubTotal: "100",
    Descuento: "0",
    Total: "100",
    DetalleComprobante: [
      {
        Cantidad: 1,
        Descripcion: "Coca Cola",
        Precio: "100",
        SubTotal: "100",
        Costo: "50",
        Iva: 21,
      },
    ],
    FormaPago: [{ TipoPago: 1, Monto: "100" }],
    cliente: null,
    FacturaElectronica: null,
    ...cambios,
  };
}

function renderPantalla(respuesta: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => respuesta }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ComprobanteDetalleScreen id={10} />
    </QueryClientProvider>,
  );
}

/** Texto del ticket (el <pre> que arma TicketImpresion). */
const textoTicket = (container: HTMLElement) =>
  container.querySelector("pre")?.textContent ?? "";

describe("ComprobanteDetalleScreen y datosImpresion", () => {
  beforeEach(() => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: {
        nombreFantasia: "Comercio Actual",
        razonSocial: "Comercio Actual SA",
        direccion: "Calle Actual 1",
        cuit: "30-99999999-9",
        telefono: null,
        observacionPieFactura: "¡Gracias por elegirnos!",
        ShowFoto: false,
      },
    } as any);
    vi.mocked(useUserStore).mockReturnValue({
      isAdministrador: false,
      isSuperAdmin: false,
      hasPermission: () => false,
    } as any);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("cliente en pantalla", () => {
    it("presupuesto con cliente (P5): muestra el receptor de la foto con su documento y domicilio, y el ticket coincide", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_PRESUPUESTO,
          // El detalle no resuelve el cliente, pero la foto sí
          cliente: null,
          datosImpresion: foto({
            origen: "ACTUAL",
            receptor: {
              nombre: "Juan",
              apellido: "Pérez",
              documento: "30123456",
              tipoDocumento: "DNI",
              condicionIva: null,
              domicilio: "Av. Siempreviva 742",
            },
          }),
        }),
      );

      expect(await screen.findByText("Juan Pérez")).toBeInTheDocument();
      expect(screen.getByText("30123456")).toBeInTheDocument();
      expect(screen.getByText("Av. Siempreviva 742")).toBeInTheDocument();
      expect(screen.queryByText("Consumidor Final")).not.toBeInTheDocument();
      expect(textoTicket(container)).toContain("Cliente: Juan Pérez");
    });

    it("la foto manda sobre el cliente actual del detalle", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "Kiosco",
            Apellido: "Nuevo",
            Dni: "30711111110",
            Direccion: "Calle Nueva 5",
          },
          datosImpresion: foto({
            receptor: {
              nombre: "Kiosco",
              apellido: "Monotributista",
              documento: "20123456786",
              tipoDocumento: "CUIT",
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(await screen.findByText("Kiosco Monotributista")).toBeInTheDocument();
      expect(screen.getByText("20123456786")).toBeInTheDocument();
      expect(screen.queryByText("Kiosco Nuevo")).not.toBeInTheDocument();
      expect(screen.queryByText("30711111110")).not.toBeInTheDocument();
      // El domicilio actual no se cuela: la foto no tiene domicilio
      expect(screen.queryByText("Calle Nueva 5")).not.toBeInTheDocument();
      expect(textoTicket(container)).toContain("Cliente: Kiosco Monotributista");
    });

    it("receptor null: 'Consumidor Final' sin documento, aunque el detalle traiga un cliente", async () => {
      renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "Otro",
            Apellido: "Cliente",
            Dni: "20123456786",
            Direccion: "Calle X",
          },
          datosImpresion: foto({ receptor: null }),
        }),
      );

      expect(await screen.findByText("Consumidor Final")).toBeInTheDocument();
      expect(screen.queryByText("Otro Cliente")).not.toBeInTheDocument();
      expect(screen.queryByText("20123456786")).not.toBeInTheDocument();
      expect(screen.queryByText("Calle X")).not.toBeInTheDocument();
    });

    it("sin datosImpresion: muestra el cliente del detalle, como antes", async () => {
      renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          cliente: {
            Nombre: "María",
            Apellido: "López",
            Dni: "20123456786",
            Direccion: "Calle 3",
          },
        }),
      );

      expect(await screen.findByText("María López")).toBeInTheDocument();
      expect(screen.getByText("20123456786")).toBeInTheDocument();
      expect(screen.getByText("Calle 3")).toBeInTheDocument();
    });

    it("sin datosImpresion y sin cliente: 'Consumidor Final'", async () => {
      renderPantalla(detalle({ cliente: null }));

      expect(await screen.findByText("Consumidor Final")).toBeInTheDocument();
    });

    it("con datosImpresion null (falló al armarlo): usa el cliente del detalle", async () => {
      renderPantalla(
        detalle({
          cliente: { Nombre: "María", Apellido: "López", Dni: null },
          datosImpresion: null,
        }),
      );

      expect(await screen.findByText("María López")).toBeInTheDocument();
    });
  });

  describe("ticket de la reimpresión", () => {
    it("con datosImpresion: el ticket sale con el comercio y el pie de la foto, no con la configuración actual", async () => {
      const { container } = renderPantalla(
        detalle({
          TipoComprobante: TIPO_FACTURA_B,
          datosImpresion: foto({ pie: "Pie de la emisión" }),
        }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container);
      expect(ticket).toContain("ALMACÉN DON PEPE SA");
      expect(ticket).toContain("Pie de la emisión");
      expect(ticket).not.toContain("COMERCIO ACTUAL");
      expect(ticket).not.toContain("Gracias por elegirnos");
    });

    it("sin datosImpresion: el pie del fallback es el configurado (P4), no el fijo", async () => {
      const { container } = renderPantalla(
        detalle({ TipoComprobante: TIPO_FACTURA_B }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container).replace(/\s+/g, " ");
      expect(ticket).toContain("¡Gracias por elegirnos!");
      expect(ticket).not.toContain("Gracias por su compra!");
      // Y el comercio sale de la configuración actual
      expect(ticket).toContain("COMERCIO ACTUAL");
    });

    it("sin datosImpresion y sin pie configurado: el ticket no imprime ningún pie", async () => {
      vi.mocked(useConfiguracion).mockReturnValue({
        configuracion: {
          nombreFantasia: "Comercio Actual",
          direccion: "Calle Actual 1",
          cuit: "30-99999999-9",
          observacionPieFactura: null,
        },
      } as any);
      const { container } = renderPantalla(
        detalle({ TipoComprobante: TIPO_FACTURA_B }),
      );

      await screen.findByText("Total Facturado");
      const ticket = textoTicket(container);
      expect(ticket).not.toContain("Gracias");
      expect(ticket).toContain("PuntoX Software");
    });
  });
});
