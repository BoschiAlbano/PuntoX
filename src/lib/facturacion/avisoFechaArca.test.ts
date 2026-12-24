/** Fechas que ARCA ya no acepta y última fecha de la serie (SPEC-FISC-005 PD10). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/DB/prisma";
import { avisoFechaArca, motivoFechaNoAceptada } from "./avisoFechaArca";
import { ultimasFechasDeSerie } from "./avisoFechaArca.db";

vi.mock("@/DB/prisma", () => ({
  default: {
    configuracion: { findFirst: vi.fn() },
    sucursal: { findMany: vi.fn() },
    comprobante: { findMany: vi.fn() },
    serieFiscal: { findMany: vi.fn() },
  },
}));
const db = prisma as any;
const hoy = "2026-12-24";

describe("motivoFechaNoAceptada", () => {
  it.each([
    ["2026-12-19", null, null],
    ["2026-12-18", null, /más de 5 días/],
    ["2026-12-23", "2026-12-24", /24\/12/],
    ["2026-12-24", "2026-12-24", null],
    ["2026-12-23", "2026-12-20", null],
  ])("%s con última %s", (dia, ultimaFechaSerie, esperado) => {
    const motivo = motivoFechaNoAceptada({ dia, hoy, ultimaFechaSerie });
    if (esperado) expect(motivo).toMatch(esperado);
    else expect(motivo).toBeNull();
  });
});

it("avisoFechaArca: nada con margen, aviso el último día y el anterior", () => {
  expect(avisoFechaArca({ dia: "2026-12-21", hoy })).toBeNull();
  expect(avisoFechaArca({ dia: "2026-12-20", hoy })).toMatch(/hasta el 25\/12/);
  expect(avisoFechaArca({ dia: "2026-12-19", hoy })).toMatch(/hasta el 24\/12/);
  expect(avisoFechaArca({ dia: "2026-12-10", hoy })).toMatch(/fecha nueva/);
});

describe("ultimasFechasDeSerie", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.configuracion.findFirst.mockResolvedValue({ Cuit: "30-71234567-8", AfipEntornoProduccion: false });
    db.sucursal.findMany.mockResolvedValue([{ Id: 5n, PuntoVentaAfip: 3 }, { Id: 6n, PuntoVentaAfip: null }]);
    db.comprobante.findMany.mockResolvedValue([
      {
        Id: 1n,
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: {
          Comprobante_Comprobante_NotaCredito_ComprobanteIdToComprobante: { TipoComprobante: 2 },
        },
        Comprobante_NotaDebito: null,
      },
      {
        Id: 2n,
        Comprobante_NotaCredito_Comprobante_NotaCredito_IdToComprobante: null,
        Comprobante_NotaDebito: { FacturaAsociada: { TipoComprobante: 1 } },
      },
    ]);
    db.serieFiscal.findMany.mockResolvedValue([
      { PuntoVenta: 3, CbteTipo: 8, UltimaFechaCbte: new Date("2026-12-22T00:00:00Z") },
      { PuntoVenta: 3, CbteTipo: 6, UltimaFechaCbte: null },
    ]);
  });

  it("cada comprobante mira su serie: la letra de la nota sale de su factura", async () => {
    const r = await ultimasFechasDeSerie(1n, [
      { Id: 1n, SucursalId: 5n, TipoComprobante: 6 }, // NC B = 8
      { Id: 2n, SucursalId: 5n, TipoComprobante: 10 }, // ND A = 2
      { Id: 3n, SucursalId: 5n, TipoComprobante: 2 }, // Factura B = 6
      { Id: 4n, SucursalId: 6n, TipoComprobante: 2 }, // sin punto de venta
      { Id: 5n, SucursalId: null, TipoComprobante: 2 },
    ]);
    expect([...r]).toEqual([["1", "2026-12-22"]]);
    const { where, select } = db.serieFiscal.findMany.mock.calls[0][0];
    expect(where).toEqual({
      CuitEmisor: "30712345678",
      EntornoProduccion: false,
      OR: [{ PuntoVenta: 3, CbteTipo: 8 }, { PuntoVenta: 3, CbteTipo: 2 }, { PuntoVenta: 3, CbteTipo: 6 }],
    });
    // De la serie sale solo la fecha: nada de otro comercio con el mismo CUIT
    expect(Object.keys(select).sort()).toEqual(["CbteTipo", "PuntoVenta", "UltimaFechaCbte"]);
    expect(db.comprobante.findMany.mock.calls[0][0].where).toEqual({ Id: { in: [1n, 2n] }, TenantId: 1n });
  });

  it("sin CUIT válido o sin comprobantes no consulta series", async () => {
    expect((await ultimasFechasDeSerie(1n, [])).size).toBe(0);
    db.configuracion.findFirst.mockResolvedValue({ Cuit: "", AfipEntornoProduccion: false });
    expect((await ultimasFechasDeSerie(1n, [{ Id: 3n, SucursalId: 5n, TipoComprobante: 2 }])).size).toBe(0);
    expect(db.serieFiscal.findMany).not.toHaveBeenCalled();
  });
});
