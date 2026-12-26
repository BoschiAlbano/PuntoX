/**
 * Códigos de barras de la base común de artículos (SPEC-ART-001 D7; plan PD1 y PD2).
 *
 * Funciones puras. Un mismo producto puede venir con 12 dígitos (UPC), con un 0 adelante (EAN-13)
 * o con dos (GTIN-14): la base guarda siempre la forma de 13.
 */

/** 8, 12, 13 o 14 dígitos con el dígito verificador correcto (módulo 10 de GS1). */
export function tieneVerificadorCorrecto(codigo: string): boolean {
  if (!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(codigo)) return false;
  // Desde la derecha, el verificador pesa 1 y los demás alternan 3 y 1
  const suma = [...codigo]
    .reverse()
    .reduce((total, digito, i) => total + Number(digito) * (i % 2 === 0 ? 1 : 3), 0);
  return suma % 10 === 0;
}

/** Lleva 12 dígitos, y 14 que empiezan con 0, a la forma de 13. El resto queda igual. */
function formaUnica(codigo: string): string {
  if (/^[0-9]{12}$/.test(codigo)) return `0${codigo}`;
  if (/^0[0-9]{13}$/.test(codigo)) return codigo.slice(1);
  return codigo;
}

/** Códigos que cada comercio asigna por su cuenta: el mismo número puede ser otro producto. */
function esDeUsoInterno(unico: string): boolean {
  if (unico.length === 8) return /^[02]/.test(unico);
  // En uno de 14, el primer dígito es el del bulto y el prefijo viene después
  const cuerpo = unico.length === 14 ? unico.slice(1) : unico;
  // 20 a 29: balanza. 02 y 04: uso interno de UPC. 0100: "100" + 9 dígitos, el que genera PuntoX
  return /^(?:2|02|04|0100)/.test(cuerpo);
}

/**
 * La forma única del código si puede entrar a la base común, o `null` si no.
 * `generado`: `Articulo.CodigoBarraGenerado`.
 */
export function codigoCompartible(codigo: string, generado = false): string | null {
  const limpio = codigo.trim();
  if (generado || !tieneVerificadorCorrecto(limpio)) return null;
  const unico = formaUnica(limpio);
  return esDeUsoInterno(unico) ? null : unico;
}

/**
 * Todas las formas en que puede estar guardado un código, con la única primero. Sirve para
 * encontrar entradas viejas y artículos del comercio sin modificarlos. No valida.
 */
export function variantesCodigo(codigo: string): string[] {
  const limpio = codigo.trim();
  if (!limpio) return [];
  const unico = formaUnica(limpio);
  if (!/^[0-9]{13}$/.test(unico)) return [unico];
  return [unico, ...(unico.startsWith("0") ? [unico.slice(1)] : []), `0${unico}`];
}
