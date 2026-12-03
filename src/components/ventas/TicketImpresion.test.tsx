/**
 * Tests de TicketImpresion con la foto de datos de impresión (SPEC-COMP-001,
 * §5.5 y criterios de §6): la foto manda sobre la configuración actual.
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { LEYENDA_FACTURA_A_MONOTRIBUTO } from "@/lib/constants/afip";
import type { DatosImpresionRespuesta } from "@/lib/comprobantes/datosImpresion";

vi.mock("@/hooks/useConfiguracion", () => ({
  useConfiguracion: vi.fn(),
}));
// El QR se reemplaza por un nodo que expone el valor, para poder inspeccionarlo
vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => (
    <svg data-testid="qr" data-value={value} />
  ),
}));

import { useConfiguracion } from "@/hooks/useConfiguracion";
import { TicketImpresion } from "./TicketImpresion";

type DatosVenta = NonNullable<
  React.ComponentProps<typeof TicketImpresion>["datosVenta"]
>;

const configuracionActual = {
  nombreFantasia: "Kiosco Nuevo SRL",
  razonSocial: "Razón Social Nueva",
  direccion: "Calle Nueva 999",
  cuit: "30-99999999-9",
  telefono: "11-0000-0000",
  ShowFoto: false,
  foto: null,
};

/** Foto tal como la devuelve la API. */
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
      condicionIva: "IVA Responsable Inscripto",
      ingresosBrutos: null,
      inicioActividades: null,
      domicilio: "Calle 1",
      telefono: "11-1111-1111",
    },
    sucursal: null,
    receptor: null,
    leyendaFiscal: null,
    pie: null,
    ...cambios,
  };
}

function datosVenta(cambios: Partial<DatosVenta> = {}): DatosVenta {
  return {
    items: [
      { descripcion: "Coca Cola", cantidad: 1, precio: 100, subtotal: 100 },
    ],
    cliente: null,
    subtotal: 100,
    descuento: 0,
    total: 100,
    fecha: "2026-12-01T12:00:00.000Z",
    numeroComprobante: "12",
    tipoComprobante: "Factura B",
    formasPago: [{ tipoPago: 1, monto: 100 }],
    pie: "",
    ...cambios,
  };
}

function renderTicket(venta: DatosVenta) {
  const view = render(<TicketImpresion datosVenta={venta} />);
  const texto = view.container.querySelector("pre")?.textContent ?? "";
  return { ...view, texto };
}

/** Texto sin saltos de línea ni espacios repetidos (las leyendas se parten por palabras). */
const plano = (t: string) => t.replace(/\s+/g, " ").trim();

/** Línea que sigue a "Cliente: ..." (el documento, o el separador si no hay). */
function lineaTrasCliente(texto: string): string {
  const lineas = texto.split("\n");
  const i = lineas.findIndex((l) => l.startsWith("Cliente:"));
  return lineas[i + 1];
}

function cuitDelQr(container: HTMLElement): number {
  const url = container.querySelector("[data-testid='qr']")!.getAttribute("data-value")!;
  const p = new URL(url).searchParams.get("p")!;
  return JSON.parse(atob(p)).cuit;
}

describe("TicketImpresion con datosImpresion (SPEC-COMP-001)", () => {
  beforeEach(() => {
    vi.mocked(useConfiguracion).mockReturnValue({
      configuracion: configuracionActual,
    } as any);
  });

  describe("comercio (escenario: cambiar los datos del comercio)", () => {
    it("imprime el comercio de la foto aunque la configuración actual sea otra", () => {
      const { texto } = renderTicket(datosVenta({ datosImpresion: foto() }));

      expect(texto).toContain("ALMACÉN DON PEPE SA");
      expect(texto).toContain("Dire: Calle 1");
      expect(texto).toContain("CUIT: 30-11111111-1");
      expect(texto).toContain("Tel: 11-1111-1111");
      // Nada de la configuración actual
      expect(texto).not.toContain("KIOSCO NUEVO");
      expect(texto).not.toContain("Calle Nueva 999");
      expect(texto).not.toContain("30-99999999-9");
      expect(texto).not.toContain("11-0000-0000");
    });

    it("usa el nombre de fantasía de la foto antes que la razón social", () => {
      const base = foto();
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({
            emisor: { ...base.emisor, nombreFantasia: "Don Pepe" },
          }),
        }),
      );

      expect(texto).toContain("DON PEPE");
      expect(texto).not.toContain("ALMACÉN DON PEPE SA");
    });

    it("no imprime Tel: si la foto no tiene teléfono", () => {
      const base = foto();
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({ emisor: { ...base.emisor, telefono: null } }),
        }),
      );

      expect(texto).not.toContain("Tel:");
      // La configuración actual tiene teléfono y no se cuela
      expect(texto).not.toContain("11-0000-0000");
    });

    it("no imprime Dire: si la foto no tiene domicilio", () => {
      const base = foto();
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({ emisor: { ...base.emisor, domicilio: "" } }),
        }),
      );

      expect(texto).not.toContain("Dire:");
      expect(texto).not.toContain("Calle Nueva 999");
    });
  });

  describe("cliente (escenarios: cambiar el cliente después de facturar y presupuesto con cliente)", () => {
    it("imprime el receptor de la foto y no el datosVenta.cliente actual, con etiqueta CUIT", () => {
      const { texto } = renderTicket(
        datosVenta({
          tipoComprobante: "Factura A",
          // Cliente "actual" ya modificado
          cliente: { Id: 5, Nombre: "Kiosco", Apellido: "Nuevo", Dni: "30711111110" },
          datosImpresion: foto({
            receptor: {
              nombre: "Kiosco",
              apellido: "Monotributista",
              documento: "20123456786",
              tipoDocumento: "CUIT",
              condicionIva: "Responsable Monotributo",
              domicilio: null,
            },
          }),
        }),
      );

      expect(texto).toContain("Cliente: Kiosco Monotributista");
      expect(texto).toContain("CUIT: 20123456786");
      expect(texto).not.toContain("Kiosco Nuevo");
      expect(texto).not.toContain("30711111110");
    });

    it("usa la etiqueta DNI cuando la foto lo indica", () => {
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({
            receptor: {
              nombre: "Juan",
              apellido: "Pérez",
              documento: "30123456",
              tipoDocumento: "DNI",
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(texto).toContain("Cliente: Juan Pérez");
      expect(texto).toContain("DNI: 30123456");
    });

    it("usa 'Doc' si el receptor tiene documento sin tipo", () => {
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({
            receptor: {
              nombre: "Ana",
              apellido: "Gómez",
              documento: "12345",
              tipoDocumento: null,
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(texto).toContain("Doc: 12345");
    });

    it("receptor sin documento: imprime el nombre y ninguna línea de documento", () => {
      const { texto } = renderTicket(
        datosVenta({
          datosImpresion: foto({
            receptor: {
              nombre: "Juan",
              apellido: "Pérez",
              documento: null,
              tipoDocumento: null,
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(texto).toContain("Cliente: Juan Pérez");
      expect(lineaTrasCliente(texto)).toMatch(/^\*+$/);
    });

    it("presupuesto con cliente: sale el cliente de la foto y no 'Consumidor Final' (P5)", () => {
      const { texto } = renderTicket(
        datosVenta({
          tipoComprobante: "Presupuesto",
          // El detalle no trae cliente, pero la foto sí
          cliente: null,
          datosImpresion: foto({
            origen: "ACTUAL",
            receptor: {
              nombre: "Juan",
              apellido: "Pérez",
              documento: null,
              tipoDocumento: null,
              condicionIva: null,
              domicilio: null,
            },
          }),
        }),
      );

      expect(texto).toContain("Cliente: Juan Pérez");
      expect(texto).not.toContain("Consumidor Final");
    });

    it("receptor null: 'Consumidor Final' y sin línea de documento, aunque datosVenta.cliente tenga uno", () => {
      const { texto } = renderTicket(
        datosVenta({
          cliente: { Id: 5, Nombre: "Otro", Apellido: "Cliente", Dni: "20123456786" },
          datosImpresion: foto({ receptor: null }),
        }),
      );

      expect(texto).toContain("Cliente: Consumidor Final");
      expect(texto).not.toContain("Otro Cliente");
      expect(lineaTrasCliente(texto)).toMatch(/^\*+$/);
      expect(texto).not.toContain("20123456786");
    });
  });

  describe("leyenda fiscal", () => {
    const LEYENDA = "[data-testid='ticket-leyenda-fiscal']";

    it("imprime la leyenda de la Ley 27.618 de la foto en un bloque propio, fuera del <pre>", () => {
      const { texto, container } = renderTicket(
        datosVenta({
          tipoComprobante: "Factura A",
          datosImpresion: foto({ leyendaFiscal: LEYENDA_FACTURA_A_MONOTRIBUTO }),
        }),
      );

      const bloque = container.querySelector(LEYENDA) as HTMLElement;
      expect(bloque).not.toBeNull();
      expect(plano(bloque.textContent ?? "")).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
      expect(bloque.textContent).toContain("27.618");
      // No está en el <pre>
      expect(texto).not.toContain("27.618");
      expect(bloque.closest("pre")).toBeNull();
    });

    it("el bloque va con letra chica y es el último elemento del ticket", () => {
      const { container } = renderTicket(
        datosVenta({
          tipoComprobante: "Factura A",
          datosImpresion: foto({ leyendaFiscal: LEYENDA_FACTURA_A_MONOTRIBUTO }),
        }),
      );

      const bloque = container.querySelector(LEYENDA) as HTMLElement;
      expect(bloque.style.fontSize).toBe("8px");
      expect(bloque.style.textAlign).toBe("center");
      expect(bloque.parentElement?.lastElementChild).toBe(bloque);
    });

    it("con CAE la leyenda va después del QR", () => {
      const { container } = renderTicket(
        datosVenta({
          tipoComprobante: "Factura A",
          cae: "75123456789012",
          caeFchVto: "20261211",
          puntoVentaNum: 3,
          cbteNro: 77,
          datosImpresion: foto({ leyendaFiscal: LEYENDA_FACTURA_A_MONOTRIBUTO }),
        }),
      );

      const qr = container.querySelector("[data-testid='qr']") as Element;
      const bloque = container.querySelector(LEYENDA) as Element;
      expect(qr).not.toBeNull();
      expect(
        qr.compareDocumentPosition(bloque) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(bloque.parentElement?.lastElementChild).toBe(bloque);
    });

    it("la foto sin leyenda no renderiza el bloque", () => {
      const { texto, container } = renderTicket(
        datosVenta({
          datosImpresion: foto({ leyendaFiscal: null }),
        }),
      );

      expect(container.querySelector(LEYENDA)).toBeNull();
      expect(texto).not.toContain("27.618");
    });

    it("sin foto no hay leyenda", () => {
      const { texto, container } = renderTicket(
        datosVenta({
          tipoComprobante: "Factura A",
          datosImpresion: null,
        }),
      );

      expect(container.querySelector(LEYENDA)).toBeNull();
      expect(texto).not.toContain("27.618");
    });
  });

  describe("pie (escenario: pie de la reimpresión)", () => {
    it("imprime el pie de la foto", () => {
      const { texto } = renderTicket(
        datosVenta({
          pie: "Pie del payload",
          datosImpresion: foto({ pie: "¡Gracias por elegirnos!" }),
        }),
      );

      expect(plano(texto)).toContain("¡Gracias por elegirnos!");
      expect(texto).not.toContain("Pie del payload");
    });

    it("pie null en la foto: no se imprime pie, aunque datosVenta.pie tenga uno", () => {
      const { texto } = renderTicket(
        datosVenta({
          pie: "Gracias por su compra!",
          datosImpresion: foto({ pie: null }),
        }),
      );

      expect(texto).not.toContain("Gracias");
      // El cierre fijo del ticket sigue
      expect(texto).toContain("PuntoX Software");
    });
  });

  describe("QR de ARCA (R8)", () => {
    const conCae = {
      cae: "75123456789012",
      caeFchVto: "20261211",
      puntoVentaNum: 3,
      cbteNro: 77,
    };

    it("el CUIT del QR es el de emisor.cuit de la foto, no el cuitEmisor del payload", () => {
      const { container } = renderTicket(
        datosVenta({
          ...conCae,
          cuitEmisor: "30-99999999-9",
          datosImpresion: foto(),
        }),
      );

      expect(cuitDelQr(container)).toBe(30111111111);
    });

    it("sin cuitEmisor en el payload igual hay QR, con el CUIT de la foto", () => {
      const { container } = renderTicket(
        datosVenta({ ...conCae, cuitEmisor: "", datosImpresion: foto() }),
      );

      expect(cuitDelQr(container)).toBe(30111111111);
    });

    it("sin CAE no hay QR", () => {
      const { container } = renderTicket(
        datosVenta({ datosImpresion: foto() }),
      );

      expect(container.querySelector("[data-testid='qr']")).toBeNull();
    });
  });

  describe("sin datosImpresion (fallback, como antes)", () => {
    const clienteActual = {
      Id: 7,
      Nombre: "María",
      Apellido: "López",
      Dni: "20123456786",
    };

    for (const [caso, datosImpresion] of [
      ["undefined", undefined],
      ["null", null],
    ] as const) {
      it(`con datosImpresion ${caso} usa configuración, cliente, pie y cuitEmisor del payload, sin leyenda`, () => {
        const { texto, container } = renderTicket(
          datosVenta({
            tipoComprobante: "Factura A",
            cliente: clienteActual,
            pie: "Pie del payload",
            cuitEmisor: "30-99999999-9",
            cae: "75123456789012",
            caeFchVto: "20261211",
            puntoVentaNum: 3,
            cbteNro: 77,
            datosImpresion,
          }),
        );

        expect(texto).toContain("KIOSCO NUEVO SRL");
        expect(texto).toContain("Dire: Calle Nueva 999");
        expect(texto).toContain("CUIT: 30-99999999-9");
        expect(texto).toContain("Tel: 11-0000-0000");
        expect(texto).toContain("Cliente: María López");
        // 11 dígitos: CUIT
        expect(texto).toContain("CUIT: 20123456786");
        expect(texto).not.toContain("27.618");
        expect(
          container.querySelector("[data-testid='ticket-leyenda-fiscal']"),
        ).toBeNull();
        expect(plano(texto)).toContain("Pie del payload");
        expect(cuitDelQr(container)).toBe(30999999999);
      });
    }

    it("usa la etiqueta DNI si el documento del cliente no tiene 11 dígitos", () => {
      const { texto } = renderTicket(
        datosVenta({ cliente: { ...clienteActual, Dni: "30123456" } }),
      );

      expect(texto).toContain("DNI: 30123456");
    });

    it("sin cliente: 'Consumidor Final' y sin documento", () => {
      const { texto } = renderTicket(datosVenta({ cliente: null }));

      expect(texto).toContain("Cliente: Consumidor Final");
      expect(lineaTrasCliente(texto)).toMatch(/^\*+$/);
    });

    it("nombre de fantasía vacío: cae a la razón social de la configuración", () => {
      vi.mocked(useConfiguracion).mockReturnValue({
        configuracion: { ...configuracionActual, nombreFantasia: "" },
      } as any);

      const { texto } = renderTicket(datosVenta());

      expect(texto).toContain("RAZÓN SOCIAL NUEVA");
    });
  });
});
