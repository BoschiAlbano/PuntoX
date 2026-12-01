import { describe, it, expect } from "vitest";
import { combinarResumen, signoVenta, type TotalesPorTipo } from "./ventas";

const grupo = (
  tipo: number,
  total: number,
  extra: { descuento?: number; iva21?: number; iva105?: number; cantidad?: number } = {},
): TotalesPorTipo => ({
  TipoComprobante: tipo,
  _sum: {
    Total: total,
    Descuento: extra.descuento ?? 0,
    Iva21: extra.iva21 ?? 0,
    Iva105: extra.iva105 ?? 0,
  },
  _count: { Id: extra.cantidad ?? 1 },
});

describe("combinarResumen (ventas netas)", () => {
  // Factura B $2700 (con $300 de descuento), Presupuesto $1000,
  // Nota de Crédito $500, Nota de Débito $121, Compra $5000, cobro CtaCte $800
  const grupos = [
    grupo(2, 2700, { descuento: 300, iva21: 468.6, cantidad: 2 }),
    grupo(4, 1000),
    grupo(6, 500, { iva21: 86.78 }),
    grupo(10, 121, { iva21: 21 }),
    grupo(8, 5000, { iva21: 867.77 }),
    grupo(7, 800),
  ];

  it("ingresos = ventas + ND − NC, sin volver a restar el descuento", () => {
    expect(combinarResumen(grupos, 0, 0).ingresos).toBe(2700 + 1000 + 121 - 500);
  });

  it("no cuenta compras ni cobros de cuenta corriente", () => {
    const r = combinarResumen(grupos, 0, 0);
    expect(r.tickets).toBe(3);
    expect(r.notasCredito).toBe(1);
    expect(r.notasDebito).toBe(1);
  });

  it("IVA = ventas + ND − NC; descuentos solo de ventas", () => {
    const r = combinarResumen(grupos, 0, 0);
    expect(r.iva).toBe(402.82);
    expect(r.descuentos).toBe(300);
  });

  it("margen = ingresos − (costo vendido − costo devuelto)", () => {
    expect(combinarResumen(grupos, 2000, 300).margen).toBe(3321 - 1700);
  });

  it("signo: solo la Nota de Crédito resta", () => {
    expect([1, 2, 3, 4, 5, 10].map(signoVenta)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(signoVenta(6)).toBe(-1);
  });
});
