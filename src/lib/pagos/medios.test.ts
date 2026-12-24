import { describe, expect, it } from "vitest";
import { TIPO_PAGO } from "@/lib/constants/comprobantes";
import {
  MEDIOS_PAGO,
  contieneNumeroDeTarjeta,
  leerMedioPorDefecto,
  medioInicial,
  mediosElegibles,
  mediosHabilitados,
  problemasDeLinea,
  textoLineaPago,
  type LineaPago,
  type OperacionPago,
} from "./medios";

const { EFECTIVO, TARJETA, CHEQUE, CUENTA_CORRIENTE, TRANSFERENCIA } = TIPO_PAGO;
const mensajes = (l: Partial<LineaPago>, op: OperacionPago = "VENTA", o = {}) =>
  problemasDeLinea({ tipoPago: EFECTIVO, monto: 100, ...l }, op, o).map((p) => p.mensaje);

describe("disponibilidad", () => {
  it("conserva los cinco medios canónicos", () => {
    expect([...MEDIOS_PAGO].sort()).toEqual([1, 2, 3, 4, 5]);
  });
  it("sin configuración están los cinco; un código desconocido no se suma", () => {
    expect(mediosHabilitados(null)).toHaveLength(5);
    expect(mediosHabilitados([1, 5, 9])).toEqual([EFECTIVO, TRANSFERENCIA]);
  });
  it("cada operación ofrece lo suyo entre lo habilitado", () => {
    expect(mediosElegibles("GASTO", [1, 4])).toEqual([EFECTIVO]);
    expect(mediosElegibles("NOTA_DEBITO", [1, 2, 3])).toEqual([EFECTIVO]);
    expect(mediosElegibles("ENTREGA", [2, 4])).toEqual([]);
  });
  it("la nota de crédito ofrece también los deshabilitados", () => {
    expect(mediosElegibles("NOTA_CREDITO", [EFECTIVO])).toEqual([1, 2, 5, 4]);
  });
});

describe("medio por defecto", () => {
  it("0 y sin valor son Efectivo; 1 a 5 quedan igual; lo desconocido no se convierte", () => {
    expect([0, null, undefined, 1, 2, 3, 4, 5].map(leerMedioPorDefecto)).toEqual([1, 1, 1, 1, 2, 3, 4, 5]);
    expect([6, 99, -1, 1.5].map(leerMedioPorDefecto)).toEqual([null, null, null, null]);
  });
  it("deshabilitado no se preselecciona ni se reemplaza", () => {
    expect(medioInicial(CHEQUE, [EFECTIVO, CHEQUE])).toBe(CHEQUE);
    expect(medioInicial(CHEQUE, [EFECTIVO])).toBeNull();
    expect(medioInicial(0, [TRANSFERENCIA])).toBeNull();
  });
});

describe("problemasDeLinea", () => {
  it("acepta lo simple", () => {
    for (const tipoPago of MEDIOS_PAGO.filter((m) => m !== TARJETA)) expect(mensajes({ tipoPago })).toEqual([]);
  });
  it("tarjeta: subtipo obligatorio; etiqueta y cuotas opcionales", () => {
    expect(mensajes({ tipoPago: TARJETA })).toEqual(["Indicá si la tarjeta es de crédito o de débito"]);
    expect(mensajes({ tipoPago: TARJETA, tipoTarjeta: "CREDITO" })).toEqual([]);
    expect(mensajes({ tipoPago: TARJETA, tipoTarjeta: "DEBITO", tarjetaId: null })).toEqual([]);
    expect(mensajes({ tipoPago: TARJETA, tipoTarjeta: "CREDITO", tarjetaId: 3, cantidadCuotas: 3, cuponPago: "0042" })).toEqual([]);
  });
  it("un gasto anterior se edita sin subtipo, pero sin cuotas", () => {
    expect(mensajes({ tipoPago: TARJETA }, "GASTO", { exigirSubtipo: false })).toEqual([]);
    expect(mensajes({ tipoPago: TARJETA, cantidadCuotas: 2 }, "GASTO", { exigirSubtipo: false })).toHaveLength(1);
  });
  it("débito con cuotas se rechaza", () => {
    expect(mensajes({ tipoPago: TARJETA, tipoTarjeta: "DEBITO", cantidadCuotas: 1 })).toEqual(["Las cuotas son solo para crédito"]);
  });
  it("subtipo, cuotas, cupón o etiqueta fuera de tarjeta se rechazan", () => {
    for (const extra of [{ tipoTarjeta: "CREDITO" }, { cantidadCuotas: 3 }, { cuponPago: "1" }, { tarjetaId: 1 }] as Partial<LineaPago>[]) {
      expect(mensajes({ tipoPago: TRANSFERENCIA, ...extra })).toHaveLength(1);
    }
  });
  it("la plataforma va solo con tarjeta o transferencia", () => {
    for (const tipoPago of [EFECTIVO, CHEQUE, CUENTA_CORRIENTE]) {
      expect(mensajes({ tipoPago, plataformaPagoId: 1 })).toEqual(["La plataforma va con tarjeta o transferencia"]);
    }
    expect(mensajes({ tipoPago: TRANSFERENCIA, plataformaPagoId: 1 })).toEqual([]);
  });
  it("cada operación rechaza lo que no guarda", () => {
    const conCheque = { tipoPago: CHEQUE, chequeId: 1 };
    for (const op of ["VENTA", "COBRO_CTA_CTE", "ENTREGA"] as const) expect(mensajes(conCheque, op)).toEqual([]);
    for (const op of ["COMPRA", "GASTO", "PAGO_PROVEEDOR", "RECEPCION", "COBRO_DIFERIDO"] as const) {
      expect(mensajes(conCheque, op)).toHaveLength(1);
    }
    expect(mensajes({ tipoPago: TRANSFERENCIA, plataformaPagoId: 1 }, "RECEPCION")).toHaveLength(1);
    expect(mensajes({ tipoPago: TARJETA, tipoTarjeta: "CREDITO", cantidadCuotas: 3 }, "NOTA_CREDITO")).toHaveLength(1);
  });
  it("cuenta corriente no paga deudas ni gastos", () => {
    for (const op of ["COBRO_CTA_CTE", "PAGO_PROVEEDOR", "GASTO", "PAGO_RECEPCION"] as const) {
      expect(mensajes({ tipoPago: CUENTA_CORRIENTE }, op)).toEqual(["Cuenta Corriente no se puede usar en esta operación"]);
    }
  });
  it("un medio desconocido se rechaza", () => {
    for (const tipoPago of [0, 6, 99, 1.5]) expect(mensajes({ tipoPago })).toEqual(["Medio de pago inválido"]);
  });
});

describe("contieneNumeroDeTarjeta", () => {
  // Números de prueba públicos, no son tarjetas reales
  it.each(["4111111111111111", "4111 1111 1111 1111", "4111-1111-1111-1111", "op 5555555555554444 ok", "4111.1111.1111.1111 123"])(
    "detecta %s",
    (t) => expect(contieneNumeroDeTarjeta(t)).toBe(true),
  );
  it.each(["", "0042", "Lote 12 cupón 003456", "123456789012", "4111111111111112", "0000000000000000"])(
    "deja pasar %s",
    (t) => expect(contieneNumeroDeTarjeta(t)).toBe(false),
  );
});

describe("textos", () => {
  it("arma el renglón y distingue los pagos anteriores", () => {
    expect(textoLineaPago({ tipoPago: TARJETA, tipoTarjeta: "CREDITO", tarjeta: "Visa", cantidadCuotas: 3, plataforma: "Payway" })).toBe(
      "Tarjeta de crédito · Visa · 3 cuotas · Payway",
    );
    expect(textoLineaPago({ tipoPago: TARJETA })).toBe("Tarjeta (sin especificar)");
    expect(textoLineaPago({ tipoPago: 99 })).toBe("Medio desconocido");
  });
});
