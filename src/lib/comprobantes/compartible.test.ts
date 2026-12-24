/**
 * Regla R4 de SPEC-COMP-002 (v1.3.0): qué comprobantes se pueden compartir.
 *
 * - Facturas A, B y C, notas de crédito y de débito, presupuestos, remitos y
 *   devoluciones (SPEC-COMP-003, no fiscales).
 * - Si la factura o nota pasó por ARCA (tiene registro de facturación
 *   electrónica), solo se comparte con CAE: pendiente o rechazada, no.
 * - Si no pasó por ARCA (comercio sin ARCA o emitida antes de activarla), se
 *   comparte igual (con la leyenda "no válido como factura").
 * - Cuenta corriente y compras no se comparten.
 */
import { describe, it, expect } from "vitest";
import {
  TIPO_COMPROBANTE_COMPRA,
  TIPO_COMPROBANTE_VENTA,
} from "@/lib/constants/comprobantes";
import { esCompartible, evaluarCompartible } from "./compartible";

const {
  FACTURA_A,
  FACTURA_B,
  FACTURA_C,
  NOTA_CREDITO,
  NOTA_DEBITO,
  PRESUPUESTO,
  REMITO,
  DEVOLUCION,
} = TIPO_COMPROBANTE_VENTA;

const FACTURAS = [FACTURA_A, FACTURA_B, FACTURA_C];
const NOTAS = [NOTA_CREDITO, NOTA_DEBITO];
const FISCALES = [...FACTURAS, ...NOTAS];
// La devolución (SPEC-COMP-003) es no fiscal, como el presupuesto
const SIN_VALOR_FISCAL = [PRESUPUESTO, REMITO, DEVOLUCION];
const NO_COMPARTIBLES = [
  TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE,
  TIPO_COMPROBANTE_COMPRA.COMPRA,
  TIPO_COMPROBANTE_COMPRA.CTA_CORRIENTE_PROVEEDOR,
  0,
  99,
  -1,
];

const PENDIENTE = { Estado: "PENDIENTE", CAE: null };
const RECHAZADO = { Estado: "RECHAZADO", CAE: null };
const AUTORIZADO = { Estado: "AUTORIZADO", CAE: "74123456789012" };
const AUTORIZADO_SIN_CAE = { Estado: "AUTORIZADO", CAE: null };
const AUTORIZADO_CAE_VACIO = { Estado: "AUTORIZADO", CAE: "" };

const MSG_FACTURA = "Esta factura todavía no tiene CAE: compartila cuando ARCA la autorice.";
const MSG_NOTA = "Esta nota todavía no tiene CAE: compartila cuando ARCA la autorice.";

describe("R4: facturas y notas (A, B, C, NC, ND)", () => {
  describe.each(FISCALES)("tipo %i", (tipo) => {
    it("sin registro de ARCA (ausente o null) se comparte", () => {
      expect(evaluarCompartible({ tipoComprobante: tipo })).toEqual({ compartible: true });
      expect(
        evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: null }),
      ).toEqual({ compartible: true });
    });

    it("con registro pendiente no se comparte", () => {
      const r = evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: PENDIENTE });
      expect(r.compartible).toBe(false);
      expect(r.motivo).toBeTruthy();
    });

    it("con registro rechazado no se comparte", () => {
      const r = evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: RECHAZADO });
      expect(r.compartible).toBe(false);
      expect(r.motivo).toBeTruthy();
    });

    it("autorizado con CAE se comparte", () => {
      expect(
        evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: AUTORIZADO }),
      ).toEqual({ compartible: true });
    });

    it("autorizado pero sin CAE (null o vacío) no se comparte", () => {
      for (const fe of [AUTORIZADO_SIN_CAE, AUTORIZADO_CAE_VACIO]) {
        expect(
          evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: fe }).compartible,
        ).toBe(false);
      }
    });
  });
});

describe("R4: presupuestos y remitos", () => {
  it.each(SIN_VALOR_FISCAL)("tipo %i se comparte en cualquier estado de ARCA", (tipo) => {
    for (const fe of [
      undefined,
      null,
      PENDIENTE,
      RECHAZADO,
      AUTORIZADO,
      AUTORIZADO_SIN_CAE,
    ]) {
      expect(
        evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: fe }),
      ).toEqual({ compartible: true });
    }
  });
});

describe("R4: tipos que no se comparten", () => {
  it.each(NO_COMPARTIBLES)("tipo %i no se comparte, ni con CAE", (tipo) => {
    for (const fe of [undefined, null, PENDIENTE, AUTORIZADO]) {
      const r = evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: fe });
      expect(r.compartible).toBe(false);
      expect(r.motivo).toBe("Este tipo de comprobante no se puede compartir.");
    }
  });

  it("cuenta corriente de cliente y compras en particular", () => {
    expect(esCompartible({ tipoComprobante: TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE })).toBe(false);
    expect(esCompartible({ tipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA })).toBe(false);
  });
});

describe("R4: mensajes", () => {
  it.each(FACTURAS)("la factura (tipo %i) sin CAE dice 'Esta factura'", (tipo) => {
    for (const fe of [PENDIENTE, RECHAZADO]) {
      expect(evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: fe }).motivo).toBe(
        MSG_FACTURA,
      );
    }
  });

  it.each(NOTAS)("la nota (tipo %i) sin CAE dice 'Esta nota'", (tipo) => {
    for (const fe of [PENDIENTE, RECHAZADO]) {
      expect(evaluarCompartible({ tipoComprobante: tipo, facturaElectronica: fe }).motivo).toBe(
        MSG_NOTA,
      );
    }
  });

  it("lo que se puede compartir no trae motivo", () => {
    expect(
      evaluarCompartible({ tipoComprobante: FACTURA_B, facturaElectronica: AUTORIZADO }).motivo,
    ).toBeUndefined();
    expect(evaluarCompartible({ tipoComprobante: PRESUPUESTO }).motivo).toBeUndefined();
  });

  it("el motivo de un tipo no compartible no habla del CAE", () => {
    const r = evaluarCompartible({ tipoComprobante: TIPO_COMPROBANTE_COMPRA.COMPRA });
    expect(r.motivo).not.toMatch(/CAE/);
  });
});

describe("esCompartible", () => {
  it("coincide con evaluarCompartible en toda la tabla", () => {
    const tipos = [...FISCALES, ...SIN_VALOR_FISCAL, ...NO_COMPARTIBLES];
    const registros = [
      undefined,
      null,
      PENDIENTE,
      RECHAZADO,
      AUTORIZADO,
      AUTORIZADO_SIN_CAE,
    ];
    for (const tipo of tipos) {
      for (const fe of registros) {
        const entrada = { tipoComprobante: tipo, facturaElectronica: fe };
        expect(esCompartible(entrada)).toBe(evaluarCompartible(entrada).compartible);
      }
    }
  });
});

describe("con el estado fiscal visible (SPEC-FISC-004 PD7)", () => {
  it("una factura sin registro se comparte en No aplica y no en No", () => {
    for (const tipoComprobante of FISCALES) {
      expect(esCompartible({ tipoComprobante, estadoVisible: "No aplica" })).toBe(true);
      expect(esCompartible({ tipoComprobante, estadoVisible: "No" })).toBe(false);
    }
  });

  it("un documento sin valor fiscal se comparte siempre", () => {
    expect(esCompartible({ tipoComprobante: PRESUPUESTO, estadoVisible: "No aplica" })).toBe(true);
  });
});
