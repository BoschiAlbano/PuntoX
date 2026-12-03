/**
 * Regla con la que las Facturas A (y sus notas) discriminan el IVA cuando no
 * hay un CAE del que sacarlo. Función pura: la usan el ticket (navegador) y la
 * representación del comprobante (servidor).
 */

/** Renglón con su importe con IVA incluido y su alícuota (%). */
export interface RenglonConIva {
  /** Subtotal del renglón con IVA incluido. */
  subtotal: number;
  /** Alícuota en porcentaje (21, 10.5, 0...). */
  porcentaje: number;
}

export interface DiscriminacionIva {
  /** Subtotal de cada renglón sin IVA, en el mismo orden que la entrada. */
  subtotalesNetos: number[];
  /** Suma de los subtotales netos, antes del descuento. */
  subtotalNeto: number;
  /** Descuento global llevado a neto. */
  descuentoNeto: number;
  /** IVA por alícuota, ya con el descuento aplicado. */
  ivaPorAlicuota: Record<number, number>;
  /** Base gravada por alícuota, ya con el descuento aplicado. */
  basePorAlicuota: Record<number, number>;
}

/**
 * Pasa los renglones (con IVA incluido) a neto y reparte el descuento global
 * en proporción. `subtotal` y `descuento` son los del comprobante, con IVA.
 */
export function discriminarIvaFacturaA(
  renglones: RenglonConIva[],
  subtotal: number,
  descuento: number,
): DiscriminacionIva {
  let subtotalNeto = 0;
  const ivaMap: Record<number, number> = {};
  const baseMap: Record<number, number> = {};

  const subtotalesNetos = renglones.map((renglon) => {
    const div = 1 + renglon.porcentaje / 100;
    const neto = renglon.subtotal / div;
    subtotalNeto += neto;
    const iva = renglon.subtotal - neto;
    ivaMap[renglon.porcentaje] = (ivaMap[renglon.porcentaje] || 0) + iva;
    baseMap[renglon.porcentaje] = (baseMap[renglon.porcentaje] || 0) + neto;
    return neto;
  });

  const tasaDescuento = subtotal > 0 ? descuento / subtotal : 0;
  const descuentoNeto = subtotalNeto * tasaDescuento;

  const ivaPorAlicuota: Record<number, number> = {};
  Object.entries(ivaMap).forEach(([alicuota, importe]) => {
    ivaPorAlicuota[Number(alicuota)] = importe * (1 - tasaDescuento);
  });
  const basePorAlicuota: Record<number, number> = {};
  Object.entries(baseMap).forEach(([alicuota, base]) => {
    basePorAlicuota[Number(alicuota)] = base * (1 - tasaDescuento);
  });

  return {
    subtotalesNetos,
    subtotalNeto,
    descuentoNeto,
    ivaPorAlicuota,
    basePorAlicuota,
  };
}
