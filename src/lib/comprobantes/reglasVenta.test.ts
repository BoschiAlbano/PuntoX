import { describe, it, expect } from "vitest";
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import { comprobanteDescuentaStock, errorClienteFacturaA } from "./reglasVenta";

const { FACTURA_A, FACTURA_B, FACTURA_C, PRESUPUESTO, REMITO, NOTA_DEBITO } =
  TIPO_COMPROBANTE_VENTA;

describe("comprobanteDescuentaStock", () => {
  const soloPresupuestoYRemito = {
    FacturaDescuentaStock: false,
    PresupuestoDescuentaStock: true,
    RemitoDescuentaStock: true,
  };

  it("las tres facturas siguen la opción de facturas", () => {
    for (const tipo of [FACTURA_A, FACTURA_B, FACTURA_C]) {
      expect(comprobanteDescuentaStock(tipo, { FacturaDescuentaStock: true })).toBe(true);
      // Antes la B seguía la opción de presupuestos y la C la de remitos
      expect(comprobanteDescuentaStock(tipo, soloPresupuestoYRemito)).toBe(false);
    }
  });

  it("presupuestos y remitos siguen su propia opción", () => {
    const soloFacturas = {
      FacturaDescuentaStock: true,
      PresupuestoDescuentaStock: false,
      RemitoDescuentaStock: false,
    };
    expect(comprobanteDescuentaStock(PRESUPUESTO, soloFacturas)).toBe(false);
    expect(comprobanteDescuentaStock(REMITO, soloFacturas)).toBe(false);
    expect(comprobanteDescuentaStock(PRESUPUESTO, soloPresupuestoYRemito)).toBe(true);
    expect(comprobanteDescuentaStock(REMITO, soloPresupuestoYRemito)).toBe(true);
  });

  it("otros comprobantes o sin configuración: no descuenta", () => {
    expect(comprobanteDescuentaStock(NOTA_DEBITO, { FacturaDescuentaStock: true })).toBe(false);
    expect(comprobanteDescuentaStock(FACTURA_A, null)).toBe(false);
  });
});

describe("errorClienteFacturaA", () => {
  it("monotributista o Responsable Inscripto con CUIT válido: puede", () => {
    expect(
      errorClienteFacturaA({ documento: "20-12345678-6", condicionIva: "Monotributista" }),
    ).toBeNull();
    expect(
      errorClienteFacturaA({ documento: "20123456786", condicionIva: "IVA Responsable Inscripto" }),
    ).toBeNull();
  });

  it("sin CUIT, con DNI o con CUIT inválido: pide el CUIT", () => {
    for (const documento of [null, "", "12345678", "20123456780"]) {
      expect(
        errorClienteFacturaA({ documento, condicionIva: "Monotributista" }),
      ).toMatch(/necesita un CUIT válido/);
    }
  });

  it("Consumidor Final o exento: la Factura A no corresponde", () => {
    expect(errorClienteFacturaA(null)).toMatch(/solo para clientes Responsables Inscriptos o monotributistas/);
    expect(
      errorClienteFacturaA({ documento: "20123456786", condicionIva: "Consumidor Final" }),
    ).toMatch(/solo para clientes/);
    expect(
      errorClienteFacturaA({ documento: "20123456786", condicionIva: "IVA Sujeto Exento" }),
    ).toMatch(/solo para clientes/);
  });
});
