/**
 * Tests para los helpers de mapeo AFIP en lib/constants/afip.
 */
import { describe, it, expect } from "vitest";
import {
  requiereAutorizacionAfip,
  getCbteTipoNotaCredito,
  getCbteTipoNotaDebito,
  CBTE_TIPO_AFIP,
  condicionIvaAfipDesdeDescripcion,
  letraFacturaLocal,
  letraValidaParaReceptor,
  leyendaFiscalComprobante,
  LEYENDA_FACTURA_A_MONOTRIBUTO,
} from "./afip";

describe("requiereAutorizacionAfip", () => {
  it("retorna true para Factura A/B/C", () => {
    expect(requiereAutorizacionAfip(1)).toBe(true);
    expect(requiereAutorizacionAfip(2)).toBe(true);
    expect(requiereAutorizacionAfip(3)).toBe(true);
  });

  it("retorna true para Nota de Crédito", () => {
    expect(requiereAutorizacionAfip(6)).toBe(true);
  });

  it("retorna true para Nota de Débito", () => {
    expect(requiereAutorizacionAfip(10)).toBe(true);
  });

  it("retorna false para Presupuesto y Remito", () => {
    expect(requiereAutorizacionAfip(4)).toBe(false);
    expect(requiereAutorizacionAfip(5)).toBe(false);
  });
});

describe("getCbteTipoNotaCredito", () => {
  it("mapea Factura A (1) a Nota de Crédito A (3)", () => {
    expect(getCbteTipoNotaCredito(1)).toBe(CBTE_TIPO_AFIP.NOTA_CREDITO_A);
  });

  it("mapea Factura B (2) a Nota de Crédito B (8)", () => {
    expect(getCbteTipoNotaCredito(2)).toBe(CBTE_TIPO_AFIP.NOTA_CREDITO_B);
  });

  it("mapea Factura C (3) a Nota de Crédito C (13)", () => {
    expect(getCbteTipoNotaCredito(3)).toBe(CBTE_TIPO_AFIP.NOTA_CREDITO_C);
  });

  it("retorna null para tipos que no son Factura A/B/C", () => {
    expect(getCbteTipoNotaCredito(4)).toBeNull(); // Presupuesto
    expect(getCbteTipoNotaCredito(5)).toBeNull(); // Remito
    expect(getCbteTipoNotaCredito(6)).toBeNull(); // Nota de Crédito (no puede acreditar otra NC)
  });
});

describe("getCbteTipoNotaDebito", () => {
  it("toma la letra de la factura: A → 2, B → 7, C → 12", () => {
    expect(getCbteTipoNotaDebito(1)).toBe(CBTE_TIPO_AFIP.NOTA_DEBITO_A);
    expect(getCbteTipoNotaDebito(2)).toBe(CBTE_TIPO_AFIP.NOTA_DEBITO_B);
    expect(getCbteTipoNotaDebito(3)).toBe(CBTE_TIPO_AFIP.NOTA_DEBITO_C);
  });

  it("retorna null si el comprobante asociado no es una factura", () => {
    expect(getCbteTipoNotaDebito(4)).toBeNull(); // Presupuesto
    expect(getCbteTipoNotaDebito(6)).toBeNull(); // Nota de Crédito
    expect(getCbteTipoNotaDebito(10)).toBeNull(); // Nota de Débito
  });
});

describe("condicionIvaAfipDesdeDescripcion (tabla de ARCA, RG 5616)", () => {
  it("usa los códigos de la tabla oficial", () => {
    expect(condicionIvaAfipDesdeDescripcion("Responsable Inscripto")).toBe(1);
    expect(condicionIvaAfipDesdeDescripcion("Exento")).toBe(4);
    expect(condicionIvaAfipDesdeDescripcion("Consumidor Final")).toBe(5);
    expect(condicionIvaAfipDesdeDescripcion("Monotributista")).toBe(6);
  });

  it("reconoce variantes de monotributo y no distingue mayúsculas ni acentos", () => {
    expect(condicionIvaAfipDesdeDescripcion("RESPONSABLE MONOTRIBUTO")).toBe(6);
    expect(condicionIvaAfipDesdeDescripcion("Monotributista Social")).toBe(13);
    expect(condicionIvaAfipDesdeDescripcion("Monotributo Trabajador Independiente Promovido")).toBe(16);
    expect(condicionIvaAfipDesdeDescripcion("IVA Sujeto Exento")).toBe(4);
  });

  it("'No Responsable' (no existe en ARCA) se informa como IVA No Alcanzado", () => {
    expect(condicionIvaAfipDesdeDescripcion("No Responsable")).toBe(15);
  });

  it("sin descripción o desconocida, consumidor final", () => {
    expect(condicionIvaAfipDesdeDescripcion(null)).toBe(5);
    expect(condicionIvaAfipDesdeDescripcion("")).toBe(5);
    expect(condicionIvaAfipDesdeDescripcion("otra cosa")).toBe(5);
  });
});

describe("letraFacturaLocal", () => {
  const RI = 1, EXENTO = 4, CF = 5, MONO = 6;

  it("RI a RI o a monotributista: Factura A (RG 5003)", () => {
    expect(letraFacturaLocal(RI, RI)).toBe(1);
    expect(letraFacturaLocal(RI, MONO)).toBe(1);
    expect(letraFacturaLocal(RI, 13)).toBe(1);
  });

  it("RI a consumidor final o exento: Factura B", () => {
    expect(letraFacturaLocal(RI, CF)).toBe(2);
    expect(letraFacturaLocal(RI, EXENTO)).toBe(2);
  });

  it("emisor monotributista o exento: siempre Factura C", () => {
    expect(letraFacturaLocal(MONO, RI)).toBe(3);
    expect(letraFacturaLocal(EXENTO, CF)).toBe(3);
  });
});

describe("letraValidaParaReceptor", () => {
  it("A solo para RI y monotributo; B para el resto; C para todos", () => {
    expect(letraValidaParaReceptor(CBTE_TIPO_AFIP.FACTURA_A, 6)).toBe(true);
    expect(letraValidaParaReceptor(CBTE_TIPO_AFIP.FACTURA_A, 5)).toBe(false);
    expect(letraValidaParaReceptor(CBTE_TIPO_AFIP.NOTA_CREDITO_B, 6)).toBe(false);
    expect(letraValidaParaReceptor(CBTE_TIPO_AFIP.FACTURA_B, 5)).toBe(true);
    expect(letraValidaParaReceptor(CBTE_TIPO_AFIP.FACTURA_C, 1)).toBe(true);
  });
});

describe("leyendaFiscalComprobante", () => {
  it("Factura A a monotributista lleva la leyenda de la Ley 27.618", () => {
    expect(leyendaFiscalComprobante(1, 6)).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
    expect(LEYENDA_FACTURA_A_MONOTRIBUTO).toContain("Ley Nº 27.618");
  });

  it("Factura A a RI o Factura B no llevan leyenda", () => {
    expect(leyendaFiscalComprobante(1, 1)).toBeNull();
    expect(leyendaFiscalComprobante(2, 5)).toBeNull();
  });
});
