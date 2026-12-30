/**
 * Regla R4 de SPEC-COMP-002: qué comprobantes se pueden compartir.
 * Módulo sin Prisma ni servidor: lo usan tanto `enlaces.ts` como el botón
 * "Compartir" del navegador.
 */
import { TIPO_COMPROBANTE_VENTA } from "@/lib/constants/comprobantes";
import type { EstadoVisibleFiscal } from "@/lib/facturacion/estadoVisible";
import {
  ESTADO_FACTURA_ELECTRONICA,
  TIPOS_COMPROBANTE_FISCAL,
} from "@/lib/constants/afip";

/** Tipos que se pueden compartir (R4): facturas, notas, presupuestos, remitos y devoluciones. */
const TIPOS_COMPARTIBLES: readonly number[] = [
  TIPO_COMPROBANTE_VENTA.FACTURA_A,
  TIPO_COMPROBANTE_VENTA.FACTURA_B,
  TIPO_COMPROBANTE_VENTA.FACTURA_C,
  TIPO_COMPROBANTE_VENTA.NOTA_CREDITO,
  TIPO_COMPROBANTE_VENTA.NOTA_DEBITO,
  TIPO_COMPROBANTE_VENTA.PRESUPUESTO,
  TIPO_COMPROBANTE_VENTA.REMITO,
  // No fiscal, como el presupuesto (SPEC-COMP-003 PD8)
  TIPO_COMPROBANTE_VENTA.DEVOLUCION,
  // El cliente se lo lleva por WhatsApp (SPEC-CALLE-002 D14)
  TIPO_COMPROBANTE_VENTA.REMITO_ENTREGA,
];

/** Registro de ARCA del comprobante, tal como lo trae el detalle. */
export interface FacturaElectronicaCompartible {
  Estado?: string | null;
  CAE?: string | null;
}

/** Datos mínimos para decidir si un comprobante se puede compartir. */
export interface EntradaCompartible {
  tipoComprobante: number;
  /**
   * Registro de `FacturaElectronica` del comprobante; `null` o ausente si no
   * pasó por ARCA (comercio sin ARCA o emitido antes de activarla).
   */
  facturaElectronica?: FacturaElectronicaCompartible | null;
  /**
   * Estado fiscal visible (SPEC-FISC-004 PD7). Si viene, manda: sin CAE solo se comparte
   * lo que es "No aplica" (el comercio no usa ARCA). Sin él, decide si hay registro de ARCA.
   */
  estadoVisible?: EstadoVisibleFiscal | null;
  /** Un recibo cobrado en la calle: el cliente se lo lleva por WhatsApp (SPEC-CALLE-003 D8). */
  esReciboDeLaCalle?: boolean;
}

export interface ResultadoCompartible {
  compartible: boolean;
  /** Por qué no se puede, en castellano, listo para mostrar. */
  motivo?: string;
}

/**
 * Regla R4: qué comprobantes se pueden compartir.
 * Facturas A/B/C, NC, ND, presupuestos, remitos y devoluciones. Si la factura o nota pasó
 * por ARCA, o el comercio la usa, solo con CAE autorizado; en un comercio sin ARCA se
 * comparte igual.
 * Función pura: también la usa el botón "Compartir".
 */
export function evaluarCompartible({
  tipoComprobante,
  facturaElectronica,
  estadoVisible,
  esReciboDeLaCalle,
}: EntradaCompartible): ResultadoCompartible {
  if (esReciboDeLaCalle) return { compartible: true };
  if (!TIPOS_COMPARTIBLES.includes(tipoComprobante)) {
    return {
      compartible: false,
      motivo: "Este tipo de comprobante no se puede compartir.",
    };
  }

  const esFiscal = (TIPOS_COMPROBANTE_FISCAL as readonly number[]).includes(
    tipoComprobante,
  );
  const tieneCae =
    !!facturaElectronica?.CAE &&
    facturaElectronica.Estado === ESTADO_FACTURA_ELECTRONICA.AUTORIZADO;
  const pasaPorArca = estadoVisible ? estadoVisible !== "No aplica" : !!facturaElectronica;
  if (esFiscal && pasaPorArca && !tieneCae) {
    const esNota =
      tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_CREDITO ||
      tipoComprobante === TIPO_COMPROBANTE_VENTA.NOTA_DEBITO;
    return {
      compartible: false,
      motivo: `${esNota ? "Esta nota" : "Esta factura"} todavía no tiene CAE: compartila cuando ARCA la autorice.`,
    };
  }

  return { compartible: true };
}

/** Versión booleana de `evaluarCompartible`. */
export function esCompartible(entrada: EntradaCompartible): boolean {
  return evaluarCompartible(entrada).compartible;
}
