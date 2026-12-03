/**
 * leyendaFiscalDeComprobante: la leyenda de la RG 5003 sale de la letra y del
 * cliente de la factura (la propia o la que corrige una nota).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "@/DB/prisma";
import { leyendaFiscalDeComprobante } from "./leyendaFiscal";
import { LEYENDA_FACTURA_A_MONOTRIBUTO } from "@/lib/constants/afip";

vi.mock("@/DB/prisma", () => ({
  default: { comprobante: { findFirst: vi.fn() } },
}));

const conCliente = (tipo: number, condicion: string | null) => ({
  TipoComprobante: tipo,
  Comprobante_Factura: condicion
    ? { Persona_Cliente: { CondicionIva: { Descripcion: condicion } } }
    : null,
});

describe("leyendaFiscalDeComprobante", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Factura A a un monotributista lleva la leyenda", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...conCliente(1, "Monotributista"),
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
      Comprobante_NotaDebito: null,
    } as any);
    expect(await leyendaFiscalDeComprobante(1n, 1n)).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
  });

  it("Factura A a un Responsable Inscripto no lleva leyenda", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      ...conCliente(1, "Responsable Inscripto"),
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
      Comprobante_NotaDebito: null,
    } as any);
    expect(await leyendaFiscalDeComprobante(1n, 1n)).toBeNull();
  });

  it("una Nota de Débito toma la letra y el cliente de su factura", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockResolvedValue({
      TipoComprobante: 10,
      Comprobante_Factura: null,
      Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
      Comprobante_NotaDebito: { FacturaAsociada: conCliente(1, "Monotributista") },
    } as any);
    expect(await leyendaFiscalDeComprobante(8n, 1n)).toBe(LEYENDA_FACTURA_A_MONOTRIBUTO);
  });

  it("si la consulta falla devuelve null (no corta la venta)", async () => {
    vi.mocked(prisma.comprobante.findFirst).mockRejectedValue(new Error("db"));
    expect(await leyendaFiscalDeComprobante(1n, 1n)).toBeNull();
  });
});
