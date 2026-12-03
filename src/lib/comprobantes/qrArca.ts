import { diaComprobante } from "./fechaComprobante";

/** Datos de un comprobante para armar el QR de ARCA. */
export interface ParamsQrArca {
  /** CUIT del comercio emisor (con o sin guiones). */
  cuit: string;
  puntoVenta: number;
  cbteNro: number;
  /** Código de tipo de comprobante de ARCA (1, 6, 11, 3, 8, ...). */
  tipoCbte: number;
  importe: number;
  moneda: string;
  cae: string;
  /**
   * Fecha de emisión del comprobante (no la de hoy). Acepta un `Date` o un
   * string ISO tal como llega de la API; se pasa a hora Argentina.
   */
  fechaEmision: Date | string;
}

/**
 * Arma la URL del QR de ARCA según la RG 4291/2018 (https://www.afip.gob.ar/fe/qr/).
 * Función pura: sirve en el navegador (ticket) y en el servidor (PDF). La fecha
 * es la de emisión en hora Argentina, así una reimpresión lleva siempre la misma.
 */
export function armarUrlQrArca(params: ParamsQrArca): string {
  const {
    cuit,
    puntoVenta,
    cbteNro,
    tipoCbte,
    importe,
    moneda,
    cae,
    fechaEmision,
  } = params;

  const qrData = {
    ver: 1,
    fecha: diaComprobante(fechaEmision),
    cuit: Number(cuit.replace(/[-\s]/g, "")),
    ptoVta: puntoVenta,
    tipoCmp: tipoCbte,
    nroCmp: cbteNro,
    importe,
    moneda,
    ctz: 1,
    tipoDocRec: 99,
    nroDocRec: 0,
    tipoCodAut: "E",
    codAut: Number(cae),
  };

  // El JSON es ASCII puro: btoa (navegador y Node 16+) o Buffer como respaldo
  const json = JSON.stringify(qrData);
  const encoded =
    typeof btoa === "function"
      ? btoa(json)
      : Buffer.from(json).toString("base64");

  return `https://www.afip.gob.ar/fe/qr/?p=${encoded}`;
}
