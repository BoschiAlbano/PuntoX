export const handleNumberInput = (
  val: string,
  onChange: (value: string) => void,
) => {
  const value = val.replace(".", ",");
  if (/^\d*,?\d*$/.test(value)) {
    onChange(value);
  }
};

/**
 * Importe con formato argentino: el punto es separador de miles y la coma, decimal
 * ("6.000" = seis mil; "6.000,50" = seis mil con cincuenta). Acepta hasta 2 decimales.
 * Se usa en el contado del cierre de caja, donde confundir "6.000" con 6 pesa.
 */
export const handleMontoConMiles = (
  val: string,
  onChange: (value: string) => void,
) => {
  if (/^[\d.]*(,\d{0,2})?$/.test(val)) {
    onChange(val);
  }
};

/** Convierte un importe escrito con `handleMontoConMiles` a número; vacío o inválido → null. */
export const parseMontoConMiles = (texto: string): number | null => {
  const limpio = texto.trim().replace(/\./g, "").replace(",", ".");
  if (limpio === "" || limpio === ".") return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
