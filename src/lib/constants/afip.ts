// Tipos de comprobante AFIP (códigos oficiales WSFEv1)
export const CBTE_TIPO_AFIP = {
  FACTURA_A: 1,
  NOTA_DEBITO_A: 2,
  NOTA_CREDITO_A: 3,
  FACTURA_B: 6,
  NOTA_DEBITO_B: 7,
  NOTA_CREDITO_B: 8,
  FACTURA_C: 11,
  NOTA_DEBITO_C: 12,
  NOTA_CREDITO_C: 13,
} as const;

export type CbteTipoAfip = (typeof CBTE_TIPO_AFIP)[keyof typeof CBTE_TIPO_AFIP];

// Mapeo: tipo comprobante local (de comprobantes.ts) → tipo AFIP
// Local types: FACTURA_A=1, FACTURA_B=2, FACTURA_C=3, NOTA_CREDITO=6
export const TIPO_COMPROBANTE_LOCAL_A_AFIP: Record<number, number> = {
  1: CBTE_TIPO_AFIP.FACTURA_A,      // FACTURA_A local → 1 AFIP
  2: CBTE_TIPO_AFIP.FACTURA_B,      // FACTURA_B local → 6 AFIP
  3: CBTE_TIPO_AFIP.FACTURA_C,      // FACTURA_C local → 11 AFIP
};

// Tipos de comprobante local que requieren autorización AFIP
export const TIPOS_COMPROBANTE_FISCAL = [1, 2, 3, 6, 10] as const; // FACTURA_A, FACTURA_B, FACTURA_C, NOTA_CREDITO, NOTA_DEBITO

// Tipos de documento receptor (códigos AFIP)
export const DOC_TIPO_AFIP = {
  CUIT: 80,
  CUIL: 86,
  CDI: 87,
  LE: 89,
  LC: 90,
  CI_EXTRANJERA: 91,
  PASAPORTE: 94,
  DNI: 96,
  SIN_IDENTIFICAR: 99, // Consumidor Final
} as const;

export type DocTipoAfip = (typeof DOC_TIPO_AFIP)[keyof typeof DOC_TIPO_AFIP];

// Alícuotas IVA (códigos AFIP WSFEv1)
export const IVA_AFIP = {
  NO_GRAVADO: 1,
  EXENTO: 2,
  CERO: 3,
  DIEZ_CINCO: 4,   // 10.5%
  VEINTIUNO: 5,     // 21%
  VEINTISIETE: 6,   // 27%
  CINCO: 8,         // 5%
  DOS_CINCO: 9,     // 2.5%
} as const;

export type IvaAfipId = (typeof IVA_AFIP)[keyof typeof IVA_AFIP];

// Mapeo: porcentaje IVA → código AFIP
export const PORCENTAJE_IVA_A_AFIP: Record<string, number> = {
  '0': IVA_AFIP.CERO,
  '0.00': IVA_AFIP.CERO,
  '2.5': IVA_AFIP.DOS_CINCO,
  '2.50': IVA_AFIP.DOS_CINCO,
  '5': IVA_AFIP.CINCO,
  '5.00': IVA_AFIP.CINCO,
  '10.5': IVA_AFIP.DIEZ_CINCO,
  '10.50': IVA_AFIP.DIEZ_CINCO,
  '21': IVA_AFIP.VEINTIUNO,
  '21.00': IVA_AFIP.VEINTIUNO,
  '27': IVA_AFIP.VEINTISIETE,
  '27.00': IVA_AFIP.VEINTISIETE,
};

// IVA AFIP → porcentaje decimal
export const IVA_AFIP_A_PORCENTAJE: Record<number, number> = {
  [IVA_AFIP.CERO]: 0,
  [IVA_AFIP.DOS_CINCO]: 2.5,
  [IVA_AFIP.CINCO]: 5,
  [IVA_AFIP.DIEZ_CINCO]: 10.5,
  [IVA_AFIP.VEINTIUNO]: 21,
  [IVA_AFIP.VEINTISIETE]: 27,
};

// Conceptos AFIP
export const CONCEPTO_AFIP = {
  PRODUCTOS: 1,
  SERVICIOS: 2,
  PRODUCTOS_Y_SERVICIOS: 3,
} as const;

// Monedas AFIP
export const MONEDA_AFIP = {
  PESO_ARGENTINO: 'PES',
  DOLAR_ESTADOUNIDENSE: 'DOL',
  EURO: '060',
  REAL: '012',
} as const;

// Mapeo: moneda del sistema → código AFIP
export const MONEDA_LOCAL_A_AFIP: Record<string, string> = {
  'ARS': MONEDA_AFIP.PESO_ARGENTINO,
  'USD': MONEDA_AFIP.DOLAR_ESTADOUNIDENSE,
  'EUR': MONEDA_AFIP.EURO,
};

/**
 * Condición frente al IVA del receptor (`CondicionIVAReceptorId` de WSFEv1,
 * obligatorio por la RG 5616/2024). Códigos de la tabla oficial de ARCA
 * "Tipos de responsables" (TABLA-TIPO-RESPONSABLES-V.0-06022025.xls, en
 * https://www.arca.gob.ar/fe/ayuda/tablas.asp).
 *
 * Antes estaban corridos (monotributista = 4, exento = 5, consumidor final =
 * 6): ARCA recibía a un consumidor final como monotributista, lo que no
 * corresponde a una Factura B.
 */
export const CONDICION_IVA_AFIP = {
  RESPONSABLE_INSCRIPTO: 1,
  EXENTO: 4,
  CONSUMIDOR_FINAL: 5,
  MONOTRIBUTO: 6,
  NO_CATEGORIZADO: 7,
  PROVEEDOR_EXTERIOR: 8,
  CLIENTE_EXTERIOR: 9,
  IVA_LIBERADO: 10,
  MONOTRIBUTISTA_SOCIAL: 13,
  IVA_NO_ALCANZADO: 15,
  MONOTRIBUTO_TRABAJADOR_PROMOVIDO: 16,
} as const;

/** Condiciones de monotributo (RG 5003: reciben Factura A de un Responsable Inscripto). */
const CONDICIONES_MONOTRIBUTO: number[] = [
  CONDICION_IVA_AFIP.MONOTRIBUTO,
  CONDICION_IVA_AFIP.MONOTRIBUTISTA_SOCIAL,
  CONDICION_IVA_AFIP.MONOTRIBUTO_TRABAJADOR_PROMOVIDO,
];

/** Condiciones del receptor que reciben Factura A de un Responsable Inscripto. */
const CONDICIONES_FACTURA_A: number[] = [
  CONDICION_IVA_AFIP.RESPONSABLE_INSCRIPTO,
  ...CONDICIONES_MONOTRIBUTO,
];

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/**
 * Código de ARCA a partir de la descripción de `CondicionIva` (catálogo local,
 * texto libre). Sin coincidencia, se trata como consumidor final.
 */
export function condicionIvaAfipDesdeDescripcion(
  descripcion: string | null | undefined,
): number {
  const d = normalizar(descripcion ?? "");
  if (!d) return CONDICION_IVA_AFIP.CONSUMIDOR_FINAL;
  if (d.includes("monotribut")) {
    if (d.includes("social")) return CONDICION_IVA_AFIP.MONOTRIBUTISTA_SOCIAL;
    if (d.includes("promovido")) return CONDICION_IVA_AFIP.MONOTRIBUTO_TRABAJADOR_PROMOVIDO;
    return CONDICION_IVA_AFIP.MONOTRIBUTO;
  }
  if (d.includes("responsable inscripto")) return CONDICION_IVA_AFIP.RESPONSABLE_INSCRIPTO;
  if (d.includes("exento")) return CONDICION_IVA_AFIP.EXENTO;
  if (d.includes("consumidor final")) return CONDICION_IVA_AFIP.CONSUMIDOR_FINAL;
  // "No Responsable" no existe en la tabla de ARCA: el equivalente vigente es
  // "IVA No Alcanzado" (recibe Factura B).
  if (d.includes("no alcanzado") || d.includes("no responsable")) {
    return CONDICION_IVA_AFIP.IVA_NO_ALCANZADO;
  }
  if (d.includes("no categorizado")) return CONDICION_IVA_AFIP.NO_CATEGORIZADO;
  if (d.includes("liberado")) return CONDICION_IVA_AFIP.IVA_LIBERADO;
  if (d.includes("exterior")) {
    return d.includes("proveedor")
      ? CONDICION_IVA_AFIP.PROVEEDOR_EXTERIOR
      : CONDICION_IVA_AFIP.CLIENTE_EXTERIOR;
  }
  return CONDICION_IVA_AFIP.CONSUMIDOR_FINAL;
}

export function esCondicionMonotributo(condicionIva: number): boolean {
  return CONDICIONES_MONOTRIBUTO.includes(condicionIva);
}

/**
 * Letra de la factura (tipo local 1 = A, 2 = B, 3 = C) según la condición del
 * emisor y del receptor:
 * - Emisor Responsable Inscripto + receptor Responsable Inscripto o
 *   monotributista → Factura A (los monotributistas, por la RG 5003/2021).
 * - Emisor Responsable Inscripto + cualquier otro receptor → Factura B.
 * - Emisor monotributista o exento → Factura C.
 */
export function letraFacturaLocal(
  condicionEmisor: number,
  condicionReceptor: number,
): 1 | 2 | 3 {
  if (condicionEmisor !== CONDICION_IVA_AFIP.RESPONSABLE_INSCRIPTO) return 3;
  return CONDICIONES_FACTURA_A.includes(condicionReceptor) ? 1 : 2;
}

/**
 * ¿La letra del comprobante AFIP corresponde a la condición del receptor?
 * ARCA rechaza la combinación incorrecta (RG 5616). Los comprobantes C
 * admiten cualquier condición.
 */
export function letraValidaParaReceptor(
  cbteTipoAfip: number,
  condicionReceptor: number,
): boolean {
  const esA = ([
    CBTE_TIPO_AFIP.FACTURA_A,
    CBTE_TIPO_AFIP.NOTA_DEBITO_A,
    CBTE_TIPO_AFIP.NOTA_CREDITO_A,
  ] as number[]).includes(cbteTipoAfip);
  const esB = ([
    CBTE_TIPO_AFIP.FACTURA_B,
    CBTE_TIPO_AFIP.NOTA_DEBITO_B,
    CBTE_TIPO_AFIP.NOTA_CREDITO_B,
  ] as number[]).includes(cbteTipoAfip);
  if (esA) return CONDICIONES_FACTURA_A.includes(condicionReceptor);
  if (esB) return !CONDICIONES_FACTURA_A.includes(condicionReceptor);
  return true;
}

/**
 * Leyenda obligatoria en los comprobantes A emitidos a monotributistas
 * (RG 5003/2021, Ley 27.618).
 */
export const LEYENDA_FACTURA_A_MONOTRIBUTO =
  "El crédito fiscal discriminado en el presente comprobante, sólo podrá ser computado a efectos del Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley Nº 27.618";

/** Leyenda fiscal que va impresa en el comprobante, o null si no lleva. */
export function leyendaFiscalComprobante(
  tipoLocal: number,
  condicionReceptor: number,
): string | null {
  // Factura A (1); Notas de Crédito (6) y Débito (10) se imprimen con la letra
  // de su factura, así que quien llama pasa el tipo de esa factura.
  if (tipoLocal === 1 && esCondicionMonotributo(condicionReceptor)) {
    return LEYENDA_FACTURA_A_MONOTRIBUTO;
  }
  return null;
}

// Estados de factura electrónica
export const ESTADO_FACTURA_ELECTRONICA = {
  PENDIENTE: 'PENDIENTE',
  AUTORIZADO: 'AUTORIZADO',
  RECHAZADO: 'RECHAZADO',
} as const;

// Resultado AFIP
export const RESULTADO_AFIP = {
  APROBADO: 'A',
  RECHAZADO: 'R',
  PARCIAL: 'P',
} as const;

// Labels para mostrar en UI
export const CBTE_TIPO_AFIP_LABELS: Record<number, string> = {
  [CBTE_TIPO_AFIP.FACTURA_A]: 'Factura A',
  [CBTE_TIPO_AFIP.NOTA_DEBITO_A]: 'Nota de Débito A',
  [CBTE_TIPO_AFIP.NOTA_CREDITO_A]: 'Nota de Crédito A',
  [CBTE_TIPO_AFIP.FACTURA_B]: 'Factura B',
  [CBTE_TIPO_AFIP.NOTA_DEBITO_B]: 'Nota de Débito B',
  [CBTE_TIPO_AFIP.NOTA_CREDITO_B]: 'Nota de Crédito B',
  [CBTE_TIPO_AFIP.FACTURA_C]: 'Factura C',
  [CBTE_TIPO_AFIP.NOTA_DEBITO_C]: 'Nota de Débito C',
  [CBTE_TIPO_AFIP.NOTA_CREDITO_C]: 'Nota de Crédito C',
};

export const ESTADO_FE_LABELS: Record<string, string> = {
  [ESTADO_FACTURA_ELECTRONICA.PENDIENTE]: 'Pendiente',
  [ESTADO_FACTURA_ELECTRONICA.AUTORIZADO]: 'Autorizado',
  [ESTADO_FACTURA_ELECTRONICA.RECHAZADO]: 'Rechazado',
};

/**
 * Mapea el tipo local de factura (1/2/3) al código AFIP. La letra se elige
 * antes, con `letraFacturaLocal` (los parámetros de condición se conservan
 * por compatibilidad y no se usan).
 */
export function determinarTipoCbteAfip(
  condicionIvaEmisor: number,
  condicionIvaReceptor: number,
  tipoComprobanteLocal: number, // 1=FA, 2=FB, 3=FC from local system
): number | null {
  // Si el tipo local ya determina A/B/C, mapeamos directamente
  const afipTipo = TIPO_COMPROBANTE_LOCAL_A_AFIP[tipoComprobanteLocal];
  return afipTipo ?? null;
}

/**
 * Verifica si un tipo de comprobante local requiere autorización AFIP
 */
export function requiereAutorizacionAfip(tipoComprobanteLocal: number): boolean {
  return TIPOS_COMPROBANTE_FISCAL.includes(tipoComprobanteLocal as any);
}

/**
 * Determina el código AFIP de Nota de Crédito (A/B/C) a partir del tipo LOCAL
 * de la FACTURA que se está acreditando (no de la nota de crédito en sí).
 * AFIP no tiene un único código de "Nota de Crédito": la letra tiene que
 * coincidir con la de la factura asociada (Factura A → NC-A, etc.).
 * Retorna null si el tipo local no corresponde a ninguna Factura A/B/C.
 */
export function getCbteTipoNotaCredito(
  tipoFacturaOriginalLocal: number,
): number | null {
  switch (tipoFacturaOriginalLocal) {
    case 1: // FACTURA_A
      return CBTE_TIPO_AFIP.NOTA_CREDITO_A;
    case 2: // FACTURA_B
      return CBTE_TIPO_AFIP.NOTA_CREDITO_B;
    case 3: // FACTURA_C
      return CBTE_TIPO_AFIP.NOTA_CREDITO_C;
    default:
      return null;
  }
}

/**
 * Igual que getCbteTipoNotaCredito, para la Nota de Débito: la letra sale de
 * la factura que se corrige (Factura A → ND-A, etc.).
 */
export function getCbteTipoNotaDebito(
  tipoFacturaOriginalLocal: number,
): number | null {
  switch (tipoFacturaOriginalLocal) {
    case 1: // FACTURA_A
      return CBTE_TIPO_AFIP.NOTA_DEBITO_A;
    case 2: // FACTURA_B
      return CBTE_TIPO_AFIP.NOTA_DEBITO_B;
    case 3: // FACTURA_C
      return CBTE_TIPO_AFIP.NOTA_DEBITO_C;
    default:
      return null;
  }
}

/** Días hacia atrás que ARCA acepta como fecha de un comprobante. */
export const DIAS_PLAZO_ARCA = 5;
