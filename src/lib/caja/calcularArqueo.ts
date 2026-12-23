import { Prisma } from "../../../prisma/generated/prisma";
import { createError } from "@/lib/errors/types";

/**
 * Arqueo del cierre de caja (SPEC-CAJA-001 T12). Función pura, con Decimal.
 *
 * `diferencia = contado - esperado`. El efectivo esperado sale del agregado
 * financiero (`calcularEfectivoEsperado`): saldo inicial + entradas en efectivo -
 * salidas en efectivo. La ganancia comercial no entra al arqueo.
 *
 * Si la diferencia no es cero el motivo es obligatorio (no vacío, hasta 500
 * caracteres). Con diferencia cero el motivo no se guarda.
 */

type DecimalValue = string | number | Prisma.Decimal;

/** Largo máximo del motivo (coincide con `Caja.MotivoDiferencia` VarChar(500)). */
export const MOTIVO_MAX = 500;

export interface ArqueoCaja {
  /** Efectivo que debería haber, con 2 decimales. */
  efectivoEsperado: string;
  /** Efectivo contado (redondeado a 2 decimales, como se guarda en `MontoCierre`). */
  montoContado: string;
  /** `montoContado - efectivoEsperado`, con 2 decimales. */
  diferencia: string;
  /** Motivo ya recortado; null si la diferencia es cero. */
  motivoDiferencia: string | null;
}

/** Importe con 2 decimales y sin "-0.00". */
function formatear(valor: Prisma.Decimal): string {
  return valor.isZero() ? "0.00" : valor.toFixed(2);
}

/** Redondea a centavos (mitad hacia arriba), igual que la columna Decimal(18,2). */
function aCentavos(valor: DecimalValue): Prisma.Decimal {
  return new Prisma.Decimal(valor).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function calcularArqueo(params: {
  efectivoEsperado: DecimalValue;
  montoContado: DecimalValue;
  motivoDiferencia?: string | null;
}): ArqueoCaja {
  const esperado = aCentavos(params.efectivoEsperado);
  const contado = aCentavos(params.montoContado);
  const diferencia = contado.minus(esperado);

  let motivoDiferencia: string | null = null;
  if (!diferencia.isZero()) {
    const motivo = (params.motivoDiferencia ?? "").trim();
    if (!motivo) {
      throw createError.validation(
        `El efectivo contado difiere del esperado en ${formatear(diferencia)}: indicá el motivo de la diferencia`,
        { campo: "motivoDiferencia", diferencia: formatear(diferencia) },
      );
    }
    if (motivo.length > MOTIVO_MAX) {
      throw createError.validation(
        `El motivo de la diferencia no puede superar los ${MOTIVO_MAX} caracteres`,
        { campo: "motivoDiferencia" },
      );
    }
    motivoDiferencia = motivo;
  }

  return {
    efectivoEsperado: formatear(esperado),
    montoContado: formatear(contado),
    diferencia: formatear(diferencia),
    motivoDiferencia,
  };
}
