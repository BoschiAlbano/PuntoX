/** Estado de pago de la factura de un pedido (SPEC-PROV-008, D10). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { leerMovimientosCtaCte } from "@/lib/cuentaCorriente/movimientos";
import type { MovimientoCtaCte } from "@/lib/cuentaCorriente/estado";
import { colorEstadoPagoFactura, estadoPagoDeFactura, textoEstadoPagoFactura } from "./estadoPago";

vi.mock("@/lib/cuentaCorriente/movimientos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cuentaCorriente/movimientos")>()),
  leerMovimientosCtaCte: vi.fn(),
}));

describe("estado de pago de la factura", () => {
  it("dice Pagada, Pago parcial con lo que falta, o Pendiente", () => {
    expect(textoEstadoPagoFactura({ estado: "PAGADA", pendiente: 0 })).toBe("Pagada");
    expect(textoEstadoPagoFactura({ estado: "PARCIAL", pendiente: 24630 })).toBe("Pago parcial: faltan $24.630");
    expect(textoEstadoPagoFactura({ estado: "PENDIENTE", pendiente: 124630 })).toBe("Pendiente");
  });

  it("colorea cada estado", () => {
    expect(colorEstadoPagoFactura("PAGADA")).toBe("success");
    expect(colorEstadoPagoFactura("PARCIAL")).toBe("warning");
    expect(colorEstadoPagoFactura("PENDIENTE")).toBe("default");
  });
});

describe("estadoPagoDeFactura", () => {
  const DB = {} as never;
  const FACTURA = 55;
  const debe = (comprobanteId: number, monto: number, dia = 16): MovimientoCtaCte => ({
    comprobanteId,
    fecha: new Date(`2026-12-${dia}T15:00:00Z`),
    tipo: "DEBE",
    monto,
    vencimiento: null,
  });
  const cobro = (monto: number, facturaImputadaId: number | null = FACTURA): MovimientoCtaCte => ({
    comprobanteId: 900,
    fecha: new Date("2026-12-17T15:00:00Z"),
    tipo: "HABER",
    monto,
    vencimiento: null,
    facturaImputadaId,
  });
  const con = (movimientos: MovimientoCtaCte[]) =>
    vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map([["11", movimientos]]));

  beforeEach(() => {
    vi.mocked(leerMovimientosCtaCte).mockReset();
    vi.mocked(leerMovimientosCtaCte).mockResolvedValue(new Map());
  });

  it("pagada, parcial y pendiente según lo imputado a la factura", async () => {
    con([debe(FACTURA, 1000), cobro(1000)]);
    expect(await estadoPagoDeFactura(DB, 9, 11, FACTURA)).toEqual({ estado: "PAGADA", pendiente: 0 });
    con([debe(FACTURA, 1000), cobro(400)]);
    expect(await estadoPagoDeFactura(DB, 9, 11, FACTURA)).toEqual({ estado: "PARCIAL", pendiente: 600 });
    con([debe(FACTURA, 1000)]);
    expect(await estadoPagoDeFactura(DB, 9, 11, FACTURA)).toEqual({ estado: "PENDIENTE", pendiente: 1000 });
  });

  it("un cobro aplicado a otra factura no mueve esta", async () => {
    con([debe(FACTURA, 1000, 16), debe(60, 500, 17), cobro(500, 60)]);
    expect(await estadoPagoDeFactura(DB, 9, 11, FACTURA)).toEqual({ estado: "PENDIENTE", pendiente: 1000 });
    expect(await estadoPagoDeFactura(DB, 9, 11, 60)).toEqual({ estado: "PAGADA", pendiente: 0 });
  });

  it("sin parte en cuenta corriente (cobrada al facturar o anticipada) no queda nada pendiente", async () => {
    expect(await estadoPagoDeFactura(DB, 9, 11, FACTURA)).toEqual({ estado: "PAGADA", pendiente: 0 });
  });

  it("lee solo los movimientos del comercio y del cliente indicados", async () => {
    await estadoPagoDeFactura(DB, 9, 11, FACTURA);
    expect(leerMovimientosCtaCte).toHaveBeenCalledWith(DB, 9n, [11n]);
  });
});
