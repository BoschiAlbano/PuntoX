/**
 * Fechas que ARCA ya no acepta (SPEC-FISC-005, PD10). Puras: sin Prisma ni red.
 *
 * PuntoX nunca cambia la fecha de un comprobante por su cuenta: avisa, y quien opera elige
 * una fecha nueva. Todos los días son `AAAA-MM-DD` en hora Argentina.
 */
import { DIAS_PLAZO_ARCA } from "@/lib/constants/afip";
import { sumarDias } from "@/lib/utils/rangoFechas";

export interface FechaParaArca {
  /** Día del comprobante (`CbteFch`). */
  dia: string;
  hoy: string;
  /** Fecha del último comprobante autorizado de su serie, si se conoce. */
  ultimaFechaSerie?: string | null;
}

const corta = (dia: string) => dia.split("-").reverse().slice(0, 2).join("/");

/** Por qué ARCA rechazaría esa fecha, o `null` si todavía la acepta. */
export function motivoFechaNoAceptada({ dia, hoy, ultimaFechaSerie }: FechaParaArca): string | null {
  if (dia < sumarDias(hoy, -DIAS_PLAZO_ARCA)) {
    return `La fecha tiene más de ${DIAS_PLAZO_ARCA} días y ARCA no la acepta: elegí una fecha nueva`;
  }
  if (ultimaFechaSerie && dia < ultimaFechaSerie) {
    return `ARCA ya autorizó otro comprobante del mismo tipo y punto de venta con fecha ${corta(ultimaFechaSerie)}: elegí una fecha nueva, de ese día o posterior`;
  }
  return null;
}

/**
 * Aviso para el detalle de un comprobante en `No`: el motivo si ya no se acepta su fecha, o
 * cuánto falta si vence hoy o mañana. `null` si no hay nada que decir.
 */
export function avisoFechaArca(f: FechaParaArca): string | null {
  const motivo = motivoFechaNoAceptada(f);
  if (motivo) return `${motivo}.`;
  const limite = sumarDias(f.dia, DIAS_PLAZO_ARCA);
  if (limite <= sumarDias(f.hoy, 1)) {
    return `ARCA acepta esta fecha hasta el ${corta(limite)}. Después hay que elegir una nueva.`;
  }
  return null;
}
