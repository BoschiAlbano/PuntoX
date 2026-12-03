// @vitest-environment node
import { describe, it, expect } from "vitest";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import {
  FacturaA4,
  formatearCantidad,
  formatearFecha,
  formatearImporte,
  limpiarTexto,
} from "./FacturaA4";
import { ARCA_DE_PRUEBA, renglonDePrueba, representacionDePrueba } from "./representacionDePrueba";

async function dibujar(props: Parameters<typeof FacturaA4>[0]): Promise<Buffer> {
  return renderToBuffer(createElement(FacturaA4, props) as unknown as ReactElement<DocumentProps>);
}

/** Cantidad de páginas: cada una es un objeto "/Type /Page" sin comprimir. */
function paginas(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type \/Page(?![a-z])/g) ?? []).length;
}

describe("FacturaA4", () => {
  it("dibuja una Factura A con CAE, descuento e IVA por alícuota", async () => {
    const pdf = await dibujar({
      representacion: representacionDePrueba({
        letra: "A",
        codigoArca: 1,
        puntoVenta: 1,
        numero: 123,
        numeroCompleto: "0001-00000123",
        totales: {
          subtotal: 1000,
          descuento: 100,
          total: 1089,
          netoGravado: 900,
          iva: [{ alicuota: 21, base: 900, importe: 189 }],
        },
        arca: ARCA_DE_PRUEBA,
        leyendaFiscal: "Ley Nº 27.618",
      }),
    });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(paginas(pdf)).toBe(1);
  });

  it("dibuja un presupuesto con la leyenda de no válido", async () => {
    const pdf = await dibujar({
      representacion: representacionDePrueba({
        tipo: "PRESUPUESTO",
        letra: null,
        codigoArca: null,
        leyendaNoValida: "Documento no válido como factura",
      }),
    });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("pasa a una segunda página cuando hay muchos renglones", async () => {
    const renglones = Array.from({ length: 80 }, (_, i) => renglonDePrueba(i + 1));
    const pdf = await dibujar({ representacion: representacionDePrueba({ renglones }) });
    expect(paginas(pdf)).toBeGreaterThanOrEqual(2);
  });

  it("no rompe con caracteres que la fuente no dibuja", async () => {
    const pdf = await dibujar({
      representacion: representacionDePrueba({
        renglones: [{ ...renglonDePrueba(1), descripcion: "Café ☕ 日本" }],
      }),
    });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("formato es-AR", () => {
  it("importes con miles y coma decimal", () => {
    expect(formatearImporte(1234.56)).toBe("$ 1.234,56");
    expect(formatearImporte(0)).toBe("$ 0,00");
    expect(formatearImporte(-1500.5)).toBe("$ -1.500,50");
    expect(formatearImporte(1234567.891)).toBe("$ 1.234.567,89");
  });

  it("cantidades sin ceros de más", () => {
    expect(formatearCantidad(1)).toBe("1");
    expect(formatearCantidad(0.5)).toBe("0,5");
    expect(formatearCantidad(1.25)).toBe("1,25");
    expect(formatearCantidad(1500)).toBe("1.500");
  });

  it("fechas AAAA-MM-DD a DD/MM/AAAA", () => {
    expect(formatearFecha("2026-12-03")).toBe("03/12/2026");
    expect(formatearFecha(null)).toBe("");
  });

  it("limpia lo que Helvetica no dibuja y deja tildes y ñ", () => {
    expect(limpiarTexto("Pérez Muñoz — Nº 1 “ok”")).toBe("Pérez Muñoz — Nº 1 “ok”");
    expect(limpiarTexto("Té ☕ 日")).toBe("Té ? ?");
  });
});
